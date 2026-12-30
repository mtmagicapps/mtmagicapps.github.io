#!/usr/bin/env node
// Site build: no dependencies, run with `node tools/build.mjs` (`--check` fails if anything is out of date).
//
// The English pages listed in site.config.json are the sources. The build
//   - fills the marked regions of each English page in place (<!-- build:NAME --> … <!-- /build:NAME -->):
//     head (canonical, hreflang, Open Graph, JSON-LD), lang (EN/FR/DE links) and md (markdown rendered to HTML);
//   - turns store badges (<a … data-store="play|appstore" data-utm="…">) into live links once the store is live;
//   - writes the French and German copies under fr/ and de/, translated with i18n/{fr,de}.json (data-i18n,
//     data-i18n-alt, data-i18n-content keys; a missing key fails the build);
//   - renders guides (vagscope_growth/content/guides/), models (vag-scope/models.json), public .vsp procedures and
//     dashboard presets (vagscope_growth/content/procedures/procedures.json), and open-source fault-code pages
//     (vagscope_growth/content/faults/faults.json);
//   - writes sitemap.xml, robots.txt and llms.txt;
//   - fails if any published file contains a denied brand name (hashed, so this public repo does not name it) or an
//     e-mail address.
// It prints every file it changed, one per line (the pre-commit hook stages them).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
// --audit (public CI): audit the committed site without the private guide/fault sources, generating nothing.
const AUDIT = process.argv.includes('--audit');
const GROWTH_CONTENT = path.resolve(process.env.VAGSCOPE_CONTENT_ROOT || path.join(ROOT, '..', 'vagscope_growth', 'content'));
const CONTENT = path.resolve(process.env.VAGSCOPE_CONTENT || path.join(GROWTH_CONTENT, 'guides'));
const FAULTS_FILE = path.join(GROWTH_CONTENT, 'faults', 'faults.json');
const PROCS_FILE = path.join(GROWTH_CONTENT, 'procedures', 'procedures.json');
if (!AUDIT && !fs.existsSync(CONTENT)) {
  console.error(`build: guide sources not found at ${CONTENT}. Check out vagscope_growth next to this repository ` +
    '(or set VAGSCOPE_CONTENT), or run --audit.');
  process.exit(1);
}
const cfg = readJson('site.config.json');
const DICTS = { fr: readJson('i18n/fr.json'), de: readJson('i18n/de.json') };
const BASE = cfg.url.replace(/\/$/, '');
const SITE_LANGS = ['en', 'fr', 'de'];
const changed = [];
const errors = [];

function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function readJson(p) { return JSON.parse(read(p)); }
const OUT = new Map(); // every file the build writes, for the audit
function write(p, content) {
  OUT.set(p, content);
  const abs = path.join(ROOT, p);
  const old = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
  if (old === content) return;
  changed.push(p);
  if (CHECK) return;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}
function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function text(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}

// ---- Content collections ----------------------------------------------------------------------------------------

function frontMatter(file) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(fs.readFileSync(path.join(CONTENT, file), 'utf8'));
  if (!m) { errors.push(`${file}: no front matter`); return { meta: {}, body: '' }; }
  const meta = {};
  for (const line of m[1].split('\n')) { const k = /^(\w+):\s*(.*)$/.exec(line); if (k) meta[k[1]] = k[2].trim(); }
  return { meta, body: m[2] };
}
const GUIDES = AUDIT ? [] : [...new Set(fs.readdirSync(CONTENT)
  .map((f) => (/^([a-z0-9-]+)\.(en|fr|de)\.md$/.exec(f) || [])[1]).filter(Boolean))].sort().map((slug) => {
  const langs = ['en', 'fr', ...(fs.existsSync(path.join(CONTENT, `${slug}.de.md`)) ? ['de'] : [])];
  const g = { slug, path: `vag-scope/guides/${slug}/index.html`, generated: 'guide', langs,
    jsonld: ['TechArticle', 'BreadcrumbList', 'FAQPage'], lang: {} };
  for (const l of langs) {
    const file = `${slug}.${l}.md`;
    if (!fs.existsSync(path.join(CONTENT, file))) { g.missing = true; continue; }
    g.lang[l] = frontMatter(file);
  }
  return g;
}).filter((g) => !g.missing && ['en', 'fr'].every((l) => g.lang[l]?.meta.status === 'published')).map((g) => {
  if (g.lang.de && g.lang.de.meta.status !== 'published') g.langs = ['en', 'fr'];
  for (const l of g.langs) for (const k of ['title', 'description', 'answer', 'published', 'updated']) {
    if (!g.lang[l].meta[k]) errors.push(`content/guides/${g.slug}.${l}.md: no "${k}" in the front matter`);
  }
  return g;
});

const modelName = (m) => (m.model.startsWith(m.brand + ' ') ? m.model : `${m.brand} ${m.model}`);
const unParen = (n, m) => (m.brand === 'Audi' ? n.replace(/ \(([^)]*)\)$/, ' $1') : n.replace(/ \([^)]*\)$/, ''));
const shortName = (m) => unParen(modelName(m), m);
const yearsText = (m, lang) => (/-$/.test(m.years)
  ? (lang === 'fr' ? `depuis ${m.years.slice(0, -1)}` : lang === 'de' ? `ab ${m.years.slice(0, -1)}` : `${m.years.slice(0, -1)} on`)
  : m.years);
const frThe = (m) => unParen(m.frName || modelName(m), m);
const frOf = (m) => (frThe(m).startsWith('le ') ? 'du ' + frThe(m).slice(3) : frThe(m).startsWith("l'") || frThe(m).startsWith('l’') ? "de " + frThe(m) : 'de ' + frThe(m));

function modelGuides(m) {
  const want = [/^vw-golf/.test(m.slug) && 'used-vw-golf-buying-checklist-obd',
    /^audi-a[346]/.test(m.slug) && 'used-audi-a3-a4-a6-buying-checklist-obd',
    /octavia|leon/.test(m.slug) && 'used-skoda-octavia-seat-leon-buying-checklist',
    (m.protocol === 'tp20' || m.protocol === 'mixed') && 'tp20-vw-audi-diagnostics-phone',
    m.sfd && 'sfd-protection-vw-audi-2020-plus',
    'used-car-mileage-check', 'vin-check', 'read-vag-fault-codes-freeze-frames', 'reset-service-interval-vw-audi-phone',
    'best-elm327-adapter-vw-audi'];
  return want.filter(Boolean).map((slug) => GUIDES.find((g) => g.slug === slug)).filter(Boolean);
}

const MODELS = AUDIT || !fs.existsSync(path.join(ROOT, 'vag-scope/models.json')) ? [] : readJson('vag-scope/models.json').map((m) => ({
  ...m,
  path: `vag-scope/models/${m.slug}/index.html`,
  generated: 'model',
  langs: m.seoTitle?.de ? ['en', 'fr', 'de'] : ['en', 'fr'],
  jsonld: ['TechArticle', 'BreadcrumbList', 'FAQPage'],
}));
const MODEL_PAGES = MODELS.filter((m) => m.page);

const PROCS_RAW = !AUDIT && fs.existsSync(PROCS_FILE) ? JSON.parse(fs.readFileSync(PROCS_FILE, 'utf8')) : { procedures: [], presets: [] };
const PROCEDURES = (PROCS_RAW.procedures || []).map((p) => ({
  ...p,
  path: `vag-scope/procedures/${p.slug}/index.html`,
  generated: 'procedure',
  langs: p.seoTitle?.de ? ['en', 'fr', 'de'] : ['en', 'fr'],
  jsonld: ['TechArticle', 'BreadcrumbList', 'FAQPage'],
}));
const PRESETS = PROCS_RAW.presets || [];

const FAULTS = !AUDIT && fs.existsSync(FAULTS_FILE) ? JSON.parse(fs.readFileSync(FAULTS_FILE, 'utf8')).map((f) => ({
  ...f,
  path: `vag-scope/faults/${f.slug}/index.html`,
  generated: 'fault',
  langs: f.seoTitle?.de ? ['en', 'fr', 'de'] : ['en', 'fr'],
  jsonld: ['TechArticle', 'BreadcrumbList', 'FAQPage'],
})) : [];

// In --audit mode, reconstruct ALL metadata from committed files on disk so canonical & hreflang checks run on every HTML file.
function discoverAuditPages() {
  const list = [...cfg.pages.map((p) => ({ ...p, langs: SITE_LANGS }))];
  const walkHtml = (dir) => {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) return [];
    const found = [];
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const rel = path.posix.join(dir, e.name);
      if (e.isDirectory()) found.push(...walkHtml(rel));
      else if (e.name === 'index.html') found.push(rel);
    }
    return found;
  };
  for (const rel of walkHtml('vag-scope')) {
    if (list.some((x) => x.path === rel)) continue;
    const langs = SITE_LANGS.filter((l) => fs.existsSync(path.join(ROOT, l === 'en' ? rel : `${l}/${rel}`)));
    list.push({ path: rel, langs });
  }
  return list;
}

const ALL = AUDIT ? discoverAuditPages() : [
  ...cfg.pages.map((p) => ({ ...p, langs: SITE_LANGS })),
  ...(GUIDES.length ? [{ path: 'vag-scope/guides/index.html', generated: 'guides', langs: ['en', 'fr'], jsonld: ['ItemList', 'BreadcrumbList'] }] : []),
  ...GUIDES,
  ...(MODELS.length ? [{ path: 'vag-scope/models/index.html', generated: 'models', langs: SITE_LANGS, jsonld: ['ItemList', 'BreadcrumbList', 'FAQPage'] }] : []),
  ...MODEL_PAGES,
  ...(PROCEDURES.length ? [{ path: 'vag-scope/procedures/index.html', generated: 'procedures', langs: SITE_LANGS, jsonld: ['ItemList', 'BreadcrumbList', 'FAQPage'] }] : []),
  ...PROCEDURES,
  ...(FAULTS.length ? [{ path: 'vag-scope/faults/index.html', generated: 'faults', langs: SITE_LANGS, jsonld: ['ItemList', 'BreadcrumbList', 'FAQPage'] }] : []),
  ...FAULTS,
];
const PAGE_MAP = new Map(ALL.map((p) => [p.path, p]));
const pageLangs = (page) => page.langs || SITE_LANGS;

function urlPath(file, lang) {
  const prefix = lang === 'en' ? '/' : `/${lang}/`;
  return prefix + file.replace(/(^|\/)index\.html$/, '$1');
}
function absUrl(file, lang) { return BASE + urlPath(file, lang); }
function outFile(file, lang) { return lang === 'en' ? file : `${lang}/${file}`; }

// Rewrites relative href/src of a page copied to fr/ or de/: assets become root-absolute, links to a listed page go to
// its localized copy when that page exists in `lang` (falling back to English when a subpage is EN/FR-only).
function localizeUrls(html, file, lang) {
  const dir = '/' + path.posix.dirname(file).replace(/^\.$/, '');
  html = html.replace(/\ssrcset="([^"]*)"/g, (all, v) => ' srcset="' + v.split(',').map((c) => {
    const [u, w] = c.trim().split(/\s+/);
    return (/^([a-z]+:|\/)/i.test(u) ? u : path.posix.normalize(path.posix.join(dir, u))) + (w ? ' ' + w : '');
  }).join(', ') + '"');
  return html.replace(/\s(href|src)="([^"]*)"/g, (all, attr, v) => {
    if (/^([a-z]+:|\/\/|#)/i.test(v)) return all;
    const m = /^([^#?]*)([?#].*)?$/.exec(v);
    let p = v.startsWith('/') ? m[1] : path.posix.normalize(path.posix.join(dir === '/' ? '/' : dir + '/', m[1] || './'));
    if ((m[1] === '' || m[1].endsWith('/')) && !p.endsWith('/')) p += '/';
    const asFile = (p.endsWith('/') ? p + 'index.html' : p).replace(/^\//, '');
    const targetPage = PAGE_MAP.get(asFile);
    const target = targetPage && pageLangs(targetPage).includes(lang) ? `/${lang}` + p : p;
    return ` ${attr}="${target}${m[2] || ''}"`;
  });
}

// ---- HTML helpers -----------------------------------------------------------------------------------------------

function replaceInner(html, attr, fn) {
  const open = new RegExp(`<([a-zA-Z][\\w-]*)\\b[^>]*\\s${attr}="([^"]+)"[^>]*>`, 'g');
  let out = '', last = 0, m;
  while ((m = open.exec(html))) {
    const tag = m[1].toLowerCase(), start = m.index + m[0].length;
    const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
    re.lastIndex = start;
    let depth = 1, end = -1, close, c;
    while ((c = re.exec(html))) {
      if (c[1]) { if (--depth === 0) { end = c.index; close = re.lastIndex; break; } }
      else if (!c[0].endsWith('/>')) depth++;
    }
    if (end < 0) throw new Error(`unclosed <${tag} ${attr}="${m[2]}">`);
    out += html.slice(last, start) + fn(m[2], html.slice(start, end)) + html.slice(end, close);
    last = close;
    open.lastIndex = close;
  }
  return out + html.slice(last);
}

function region(html, name, content, file) {
  const re = new RegExp(`(<!-- build:${name} -->)[\\s\\S]*?(\\s*<!-- /build:${name} -->)`);
  if (!re.test(html)) { errors.push(`${file}: no build:${name} region`); return html; }
  return html.replace(re, (_, a, b) => a + content + b);
}

function dictKey(lang, file, key) {
  const dict = DICTS[lang];
  if (!dict || !(key in dict)) { errors.push(`i18n/${lang}.json: missing "${key}" (used in ${file})`); return null; }
  return dict[key];
}

function translate(html, file, lang) {
  html = html.replace(/<html lang="en"/, `<html lang="${lang}"`);
  html = replaceInner(html, 'data-i18n', (k, inner) => dictKey(lang, file, k) ?? inner);
  html = html.replace(/(<[^>]*\salt=")([^"]*)("[^>]*\sdata-i18n-alt="([^"]+)")/g, (all, a, en, b, k) => {
    const v = dictKey(lang, file, k); return v == null ? all : a + esc(v) + b;
  });
  html = html.replace(/(<[^>]*\scontent=")([^"]*)("[^>]*\sdata-i18n-content="([^"]+)")/g, (all, a, en, b, k) => {
    const v = dictKey(lang, file, k); return v == null ? all : a + esc(v) + b;
  });
  return html;
}

// ---- markdown ---------------------------------------------------------------------------------------------------

function inlineMd(t) {
  return esc(t)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener">$1</a>')
    .replace(/\[([^\]]+)\]\((\/[^)\s]*)\)/g, '<a href="$2">$1</a>');
}
function renderMd(md) {
  const out = []; let para = [], list = false;
  const flush = () => { if (para.length) { out.push('<p>' + inlineMd(para.join(' ')) + '</p>'); para = []; } };
  const closeList = () => { if (list) { out.push('</ul>'); list = false; } };
  for (const line of md.replace(/\r\n?/g, '\n').split('\n')) {
    let m;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) { flush(); closeList(); out.push(`<h${m[1].length}>${inlineMd(m[2])}</h${m[1].length}>`); }
    else if ((m = /^\s*[-*]\s+(.*)$/.exec(line))) { flush(); if (!list) { out.push('<ul>'); list = true; } out.push('<li>' + inlineMd(m[1]) + '</li>'); }
    else if (!line.trim()) { flush(); closeList(); }
    else { closeList(); para.push(line.trim()); }
  }
  flush(); closeList();
  return out.join('\n');
}

const slugify = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function renderGuideMd(md) {
  const out = []; let para = [], list = null, quote = [], table = [];
  const flush = () => { if (para.length) { out.push('      <p>' + inlineMd(para.join(' ')) + '</p>'); para = []; } };
  const closeList = () => { if (list) { out.push(`      </${list}>`); list = null; } };
  const closeQuote = () => { if (quote.length) { out.push('      <aside class="note"><p>' + inlineMd(quote.join(' ')) + '</p></aside>'); quote = []; } };
  const closeTable = () => {
    if (!table.length) return;
    const rows = table.filter((r) => !/^\|?\s*:?-{3,}/.test(r)).map((r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
    out.push('      <div class="table-wrap"><table>\n        <thead><tr>' + rows[0].map((c) => `<th scope="col">${inlineMd(c)}</th>`).join('') +
      '</tr></thead>\n        <tbody>\n' + rows.slice(1).map((r) => '          <tr>' + r.map((c, i) => `<td data-label="${esc(text(inlineMd(rows[0][i] || '')))}">${inlineMd(c)}</td>`).join('') + '</tr>').join('\n') +
      '\n        </tbody>\n      </table></div>');
    table = [];
  };
  const closeAll = () => { flush(); closeList(); closeQuote(); closeTable(); };
  for (const line of md.replace(/\r\n?/g, '\n').split('\n')) {
    let m;
    if ((m = /^(#{2,3})\s+(.*)$/.exec(line))) { closeAll(); const n = m[1].length; out.push(`      <h${n} id="${slugify(m[2])}">${inlineMd(m[2])}</h${n}>`); }
    else if (/^\|/.test(line)) { flush(); closeList(); closeQuote(); table.push(line.trim()); }
    else if ((m = /^>\s?(.*)$/.exec(line))) { flush(); closeList(); closeTable(); quote.push(m[1]); }
    else if ((m = /^\s*([-*]|\d+\.)\s+(.*)$/.exec(line))) {
      flush(); closeQuote(); closeTable();
      const t = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (list !== t) { closeList(); out.push(`      <${t}>`); list = t; }
      out.push('        <li>' + inlineMd(m[2]) + '</li>');
    }
    else if (!line.trim()) closeAll();
    else { closeList(); closeQuote(); closeTable(); para.push(line.trim()); }
  }
  closeAll();
  return out.join('\n');
}

// ---- UI strings for generated hubs & pages ----------------------------------------------------------------------

const GUIDE_UI = {
  en: { guides: 'Guides', all: '← All guides', updated: 'Updated', h1: 'OBD guides for VW, Audi, Seat and Škoda',
    seo: 'VW, Audi, Seat and Škoda OBD guides',
    intro: 'Practical guides to checking a used VW, Audi, Seat or Škoda, choosing an open Bluetooth ELM327 adapter and diagnosing control units from your phone.',
    related: 'Related guides', cars: 'Cars in this guide',
    compatBannerH: 'Looking for a car model, fault code or guided procedure?',
    compatBannerP: 'Browse 100 compatible VAG models, open-source OBD fault codes, and downloadable .vsp procedures.',
    compatBannerA: 'Compatible models →',
    clusters: {
      buying: { title: 'Used-car mileage & VIN checks', desc: 'How to verify odometer readings and control-unit VINs before you buy.' },
      adapters: { title: 'Open ELM327 adapters & setup', desc: 'Which Bluetooth adapters handle VW-group protocols cleanly and why open hardware beats locked dongles.' },
      diy: { title: 'Diagnostics at home, offline', desc: 'Fault codes, live data, service resets and protocols, without a subscription, credits or a laptop.' },
      performance: { title: '0-100 timing and virtual dyno', desc: 'Acceleration times and wheel power from the OBD socket and the phone sensors.' },
      general: { title: 'More guides', desc: '' },
    } },
  fr: { guides: 'Guides', all: '← Tous les guides', updated: 'Mis à jour le', h1: 'Guides OBD pour VW, Audi, Seat et Škoda',
    seo: 'Guides OBD pour VW, Audi, Seat et Škoda',
    intro: 'Guides pratiques pour vérifier une VW, Audi, Seat ou Škoda d’occasion, choisir un ELM327 Bluetooth ouvert et diagnostiquer vos calculateurs.',
    related: 'Autres guides utiles', cars: 'Les voitures de ce guide',
    compatBannerH: 'Vous cherchez un modèle, un code défaut ou une procédure ?',
    compatBannerP: 'Consultez les 100 générations compatibles, les fiches codes défaut et les procédures .vsp téléchargeables.',
    compatBannerA: 'Voir les modèles compatibles →',
    clusters: {
      buying: { title: 'Achat d’occasion : kilométrage et VIN', desc: 'Comparer le compteur aux calculateurs et vérifier le VIN avant de signer.' },
      adapters: { title: 'Adaptateurs ELM327 ouverts', desc: 'Les boîtiers Bluetooth qui tiennent en TP 2.0 et en UDS, et ceux à éviter.' },
      diy: { title: 'Diagnostic à la maison, hors ligne', desc: 'Codes défaut, mesures en direct, remise à zéro de la vidange et protocoles, sans abonnement, sans crédits et sans PC.' },
      performance: { title: 'Chrono 0-100 et banc virtuel', desc: 'Temps d’accélération et puissance aux roues, avec la prise OBD et les capteurs du téléphone.' },
      general: { title: 'Autres guides', desc: '' },
    } },
  de: { guides: 'Ratgeber', all: '← Alle Ratgeber', updated: 'Aktualisiert am' },
};

const MODEL_UI = {
  en: {
    hub: 'Compatible models', all: '← All compatible models',
    h1: 'VW, Audi, Seat, Škoda and Cupra OBD compatibility',
    seo: 'VW, Audi, Seat, Škoda & Cupra OBD compatibility',
    hubDesc: 'Check VAG Scope compatibility across 114 VW, Audi, Seat, Škoda and Cupra generations: K-line (KWP1281/KWP2000), TP 2.0, 11-bit and 29-bit UDS, SFD and ELM327.',
    intro: 'Check which diagnostic protocol your Volkswagen, Audi, Seat, Škoda or Cupra uses (K-line KWP1281/KWP2000, TP 2.0, 11-bit UDS or 29-bit UDS), whether SFD write protection applies, and which Bluetooth adapter to use.',
    searchLabel: 'Filter 114 generations by model, chassis code, year or platform',
    searchPh: 'e.g. Golf 4, Golf 7, 5G, A4 B6, A4 B8, Octavia, T6, Formentor, MQB, 2018…',
    finderLabel: 'Model, chassis code or year',
    finderPh: 'e.g. Golf 4, Golf 7, 8P, Octavia, T6',
    allBrands: 'All brands',
    empty: 'No matching generation in this list yet. Any 1996-2005 K-line (KWP2000/experimental KWP1281 on vGate), 2004-2010 TP 2.0 or 2012+ UDS VW-group car is supported by protocol.',
    cols: ['Model', 'Years', 'Platform', 'Protocol', 'SFD / Status'],
    proto: { kline: 'K-Line (KWP2000 / KWP1281)', tp20: 'CAN TP 2.0', mixed: 'Mixed TP 2.0 + 11-bit UDS', uds11: '11-bit CAN UDS', uds29: '11-bit & 29-bit CAN UDS' },
    status: { real_car: 'Tested on real car + demo', demo: 'Built-in demo car + protocol support', protocol: 'Protocol supported (testers welcome)' },
    sfdYes: 'SFD on selected 2020+ modules (offline read/scan works; offline SFD1 external-token unlock & Gateway filter deactivation supported; no automatic online token generation or [SFD2] per-write)',
    sfdNo: 'No SFD write lock (offline reading and coding supported)',
    sfdShortYes: 'Read/scan offline · SFD write lock',
    sfdShortNo: 'Full offline read & coding',
    siblingLink: 'See platform guide:',
    eraH: 'Which diagnostic protocol does my car use?',
    eraIntro: 'Volkswagen Group vehicles moved through five main diagnostic eras, from K-line to 29-bit CAN UDS. Knowing your car’s era tells you immediately what VAG Scope can read and write and which Bluetooth adapter you need.',
    eraCols: ['Era', 'Protocol', 'Example platforms', 'What VAG Scope supports'],
    eraRows: [
      ['1996-2005', 'K-Line (KWP2000 & experimental KWP1281)', 'Golf 4 (1J), A3 8L, A4 B5/B6, Passat B5, TT 8N', 'KWP2000 over K-line works with standard ELM327/vGate adapters; experimental KWP1281 requires a vGate MIC3X2X Bluetooth adapter (vLinker FS BT / MS BT). Automatic Airbag 15 protection on 1J/9C.'],
      ['2004-2010', 'CAN TP 2.0', 'PQ35 (Golf 5, A3 8P), C6 (4F)', 'Full offline scan, measuring blocks, coding, adaptations, mileage/VIN checks and Performance Hub.'],
      ['2009-2014', 'Mixed TP 2.0 + 11-bit UDS', 'Golf 6, Passat B7, A1 8X, T5.1', 'Automatic unit-by-unit protocol switching across both old and new modules.'],
      ['2012-2020', '11-bit CAN UDS', 'MQB (Golf 7, A3 8V, Leon 5F), MLB / B9', 'Full offline scan, rich multi-unit mileage/VIN checks, live data, coding and Performance Hub with no SFD lock.'],
      ['2020+', '11-bit & 29-bit CAN UDS (4-hex)', 'MQB-evo (Golf 8, Formentor), MEB (ID.4, Enyaq)', 'Offline scan, 29-bit EV/hybrid modules, live data, health/mileage/VIN checks, Performance Hub, plus offline SFD1 external-token unlock & Gateway filter deactivation (no automatic online tokens or [SFD2] per-write).'],
    ],
    hubFaqH: 'Common compatibility questions',
    hubFaqs: [
      { q: 'My exact VW, Audi, Seat, Škoda or Cupra model is not in the table. Will it still work?', a: 'Yes, if it uses K-line (KWP2000, or experimental KWP1281 with a vGate MIC3X2X adapter), CAN TP 2.0 (roughly 2004-2010) or UDS on 11-bit or 29-bit CAN ids (roughly 2012 onwards). You can also preview the five built-in demo cars (Audi RS6 C6, Audi S3 8V, Audi A1 8X, VW ID.4 GTX, VW Golf 4 1.8T) straight from the home screen before buying an adapter.' },
      { q: 'Does VAG Scope work on pre-2004 K-line cars like a Golf 4 or Audi A4 B6?', a: 'Yes (experimental from 1.0.3). KWP2000 over K-line works with good ELM327/vGate Bluetooth adapters, while legacy KWP1281 modules require a vGate MIC3X2X Bluetooth adapter (vLinker FS BT or MS BT). On 1J (Golf 4/Bora) and 9C (New Beetle), Airbag 15 is automatically skipped during scans to protect sensitive 6Q0-909-605-A controllers.' },
      { q: 'What does SFD protection change on 2020+ MQB-evo and MEB cars?', a: 'SFD/SFD2 requires a manufacturer-signed token to unlock protected writes. VAG Scope has zero network permission by design: reading, scanning, live data, mileage/VIN checks and Performance Hub work 100% offline without a token, and since 1.0.5 you can also request an SFD1 challenge, submit an externally signed Base64/Hex token offline, re-lock units, and deactivate the Gateway diagnostic filter on MY 2024+ cars (hood open). Automatic online token generation and [SFD2] per-write items are not supported.' },
      { q: 'Which adapter works on Android vs iPhone?', a: 'For CAN TP 2.0, UDS and KWP2000 K-line on Android, Classic Bluetooth and BLE ELM327 adapters both work (built and tested with vLinker MC+ and vGate iCar Pro 2S); experimental KWP1281 requires a vGate MIC3X2X Bluetooth adapter (vLinker FS BT / MS BT). The upcoming iPhone version requires a BLE adapter.' },
    ],
    specCols: ['Item', 'Detail'],
    specRows: ['Brand & model', 'Chassis / type codes', 'Model years', 'Platform', 'Protocol', 'Verification status', 'SFD write protection', 'Recommended adapter'],
    adapterVal: 'Open Bluetooth ELM327 (vLinker MC+ or vGate iCar Pro 2S; Classic or BLE on Android, BLE on iPhone)',
    adapterValKline: 'KWP2000 K-line: Bluetooth ELM327/vGate (vLinker MC+ / vGate iCar Pro 2S). KWP1281 (experimental): vGate MIC3X2X Bluetooth adapter only (vLinker FS BT / MS BT)',
    platformPeersH: 'Same-platform siblings',
    peersH: 'Other models from',
    guidesH: 'Helpful guides for this car',
    faultsH: 'Common OBD fault codes on this car',
    updated: '2026-12-30',
  },
  fr: {
    hub: 'Modèles compatibles', all: '← Tous les modèles compatibles',
    h1: 'Compatibilité OBD VW, Audi, Seat, Škoda et Cupra',
    seo: 'Compatibilité OBD VW, Audi, Seat, Škoda & Cupra',
    hubDesc: 'Vérifiez la compatibilité de VAG Scope sur 114 générations VW, Audi, Seat, Škoda et Cupra : K-line (KWP1281/KWP2000), TP 2.0, UDS 11/29 bits, SFD et ELM327.',
    intro: 'Vérifiez le protocole de diagnostic de votre Volkswagen, Audi, Seat, Škoda ou Cupra (K-line KWP1281/KWP2000, TP 2.0, UDS 11 bits ou UDS 29 bits), la présence éventuelle de SFD et l’adaptateur Bluetooth adapté.',
    searchLabel: 'Filtrer les 114 générations par modèle, code châssis, année ou plateforme',
    searchPh: 'ex. Golf 4, Golf 7, 5G, A4 B6, A4 B8, Octavia, T6, Formentor, MQB, 2018…',
    finderLabel: 'Modèle, code châssis ou année',
    finderPh: 'ex. Golf 4, Golf 7, 8P, Octavia, T6',
    allBrands: 'Toutes les marques',
    empty: 'Aucune génération correspondante dans cette liste. Toute voiture du groupe VW en K-line (KWP2000 / KWP1281 expérimental sur vGate), TP 2.0 (2004-2010) ou UDS (2012+) est prise en charge par protocole.',
    cols: ['Modèle', 'Années', 'Plateforme', 'Protocole', 'SFD / Statut'],
    proto: { kline: 'K-line (KWP2000 / KWP1281)', tp20: 'CAN TP 2.0', mixed: 'Mixte TP 2.0 + UDS 11 bits', uds11: 'UDS CAN 11 bits', uds29: 'UDS CAN 11 et 29 bits' },
    status: { real_car: 'Testée sur vraie voiture + démo', demo: 'Voiture de démo intégrée + protocole', protocol: 'Prise en charge par protocole' },
    sfdYes: 'Protection SFD sur certains modules 2020+ (lecture/scan hors ligne OK ; déverrouillage SFD1 par jeton externe et filtre passerelle gérés ; pas de jeton auto en ligne ni écriture [SFD2])',
    sfdNo: 'Pas de verrouillage SFD (lecture et codage hors ligne)',
    sfdShortYes: 'Lecture/scan hors ligne · SFD en écriture',
    sfdShortNo: 'Lecture et codage hors ligne',
    siblingLink: 'Voir le guide plateforme :',
    eraH: 'Quel protocole de diagnostic pour quelle voiture ?',
    eraIntro: 'Le groupe VW a utilisé cinq grandes générations de protocoles, de la K-line à l’UDS 29 bits. L’année et la plateforme suffisent à savoir ce que VAG Scope peut lire et écrire et quel adaptateur utiliser.',
    eraCols: ['Période', 'Protocole', 'Plateformes types', 'Prise en charge VAG Scope'],
    eraRows: [
      ['1996-2005', 'K-line (KWP2000 et KWP1281 expérimental)', 'Golf 4 (1J), A3 8L, A4 B5/B6, Passat B5, TT 8N', 'KWP2000 en K-line fonctionne avec un bon ELM327/vGate ; le KWP1281 (expérimental) demande un adaptateur Bluetooth vGate MIC3X2X (vLinker FS BT / MS BT). Protection Airbag 15 automatique sur 1J/9C.'],
      ['2004-2010', 'CAN TP 2.0', 'PQ35 (Golf 5, A3 8P), C6 (4F)', 'Scan complet hors ligne, blocs de mesures, codage, adaptations, contrôles kilométrage/VIN et Hub performance.'],
      ['2009-2014', 'Mixte TP 2.0 + UDS 11 bits', 'Golf 6, Passat B7, A1 8X, T5.1', 'Bascule automatique calculateur par calculateur entre les deux protocoles.'],
      ['2012-2020', 'UDS CAN 11 bits', 'MQB (Golf 7, A3 8V, Leon 5F), MLB / B9', 'Scan complet hors ligne, nombreux relevés kilométrage/VIN, mesures en direct, codage et Hub performance, sans verrou SFD.'],
      ['2020+', 'UDS CAN 11 et 29 bits (4 hexa)', 'MQB-evo (Golf 8, Formentor), MEB (ID.4, Enyaq)', 'Scan hors ligne, modules électriques/hybrides 29 bits, mesures en direct, bilans santé/kilométrage/VIN, Hub performance, plus déverrouillage SFD1 par jeton externe et filtre passerelle (pas de jeton en ligne ni [SFD2]).'],
    ],
    hubFaqH: 'Questions fréquentes sur la compatibilité',
    hubFaqs: [
      { q: 'Mon modèle VW, Audi, Seat, Škoda ou Cupra n’est pas dans le tableau, est-il compatible ?', a: 'Oui s’il utilise la K-line (KWP2000, ou KWP1281 expérimental avec adaptateur vGate MIC3X2X), CAN TP 2.0 (environ 2004-2010) ou UDS sur CAN 11 ou 29 bits (environ 2012 et après). Vous pouvez aussi tester les cinq voitures de démonstration intégrées (Audi RS6 C6, Audi S3 8V, Audi A1 8X, VW ID.4 GTX, VW Golf 4 1.8T) dès l’écran d’accueil.' },
      { q: 'VAG Scope fonctionne-t-elle sur une voiture d’avant 2004 en K-line (Golf 4, A4 B6) ?', a: 'Oui (support expérimental dès la 1.0.3). Le KWP2000 en K-line fonctionne avec un bon ELM327/vGate Bluetooth ; les calculateurs KWP1281 nécessitent un adaptateur Bluetooth vGate MIC3X2X (vLinker FS BT ou MS BT). Sur 1J (Golf 4/Bora) et 9C (New Beetle), l’airbag 15 est ignoré automatiquement lors du scan pour protéger les boîtiers 6Q0-909-605-A sensibles.' },
      { q: 'Que change la protection SFD sur les modèles 2020+ (MQB-evo et MEB) ?', a: 'SFD/SFD2 exige un jeton signé constructeur pour débloquer certaines écritures. Sans aucune permission réseau, VAG Scope lit, scanne et vérifie kilométrage/VIN 100 % hors ligne sans jeton, et gère dès la 1.0.5 le déverrouillage SFD1 hors ligne par jeton externe (Base64/Hex), le reverrouillage et le filtre passerelle (capot ouvert). La génération auto en ligne et les écritures [SFD2] ne sont pas gérées.' },
      { q: 'Quel adaptateur faut-il sur Android et sur iPhone ?', a: 'Pour CAN TP 2.0, UDS et KWP2000 K-line sur Android, Bluetooth classique et BLE fonctionnent (testée avec vLinker MC+ et vGate iCar Pro 2S) ; le KWP1281 expérimental demande un adaptateur Bluetooth vGate MIC3X2X (vLinker FS BT / MS BT). La future version iPhone demandera impérativement le BLE.' },
    ],
    specCols: ['Élément', 'Détail'],
    specRows: ['Marque et modèle', 'Codes châssis', 'Années', 'Plateforme', 'Protocole', 'Statut de vérification', 'Protection SFD', 'Adaptateur recommandé'],
    adapterVal: 'ELM327 Bluetooth ouvert (vLinker MC+ ou vGate iCar Pro 2S ; Classique ou BLE sur Android, BLE sur iPhone)',
    adapterValKline: 'KWP2000 K-line : bon ELM327/vGate Bluetooth (vLinker MC+ / vGate iCar Pro 2S). KWP1281 (expérimental) : adaptateur Bluetooth vGate MIC3X2X uniquement (vLinker FS BT / MS BT)',
    platformPeersH: 'Modèles sur la même plateforme',
    peersH: 'Autres modèles',
    guidesH: 'Guides utiles pour cette voiture',
    faultsH: 'Codes défaut fréquents sur ce modèle',
    updated: '2026-12-30',
  },
  de: {
    hub: 'Kompatible Modelle', all: '← Alle kompatiblen Modelle',
    h1: 'OBD-Kompatibilität für VW, Audi, Seat, Škoda und Cupra',
    seo: 'OBD-Kompatibilität VW, Audi, Seat, Škoda & Cupra',
    hubDesc: 'VAG-Scope-Kompatibilität für 114 VW-, Audi-, Seat-, Škoda- und Cupra-Generationen: K-Leitung (KWP1281/KWP2000), TP 2.0, 11/29-Bit-UDS und SFD.',
    intro: 'Prüfen Sie, welches Diagnoseprotokoll Ihr Volkswagen, Audi, Seat, Škoda oder Cupra nutzt (K-Leitung KWP1281/KWP2000, TP 2.0, 11-Bit-UDS oder 29-Bit-UDS), ob SFD-Schreibschutz greift und welcher Bluetooth-Adapter passt.',
    searchLabel: '114 Baureihen nach Modell, Typcode, Baujahr oder Plattform filtern',
    searchPh: 'z. B. Golf 4, Golf 7, 5G, A4 B6, A4 B8, Octavia, T6, Formentor, MQB, 2018…',
    finderLabel: 'Modell, Typcode oder Baujahr',
    finderPh: 'z. B. Golf 4, Golf 7, 8P, Octavia, T6',
    allBrands: 'Alle Marken',
    empty: 'Keine passende Baureihe in der Tabelle gefunden. Jedes VW-Konzernfahrzeug mit K-Leitung (KWP2000 / experimentelles KWP1281 mit vGate), CAN TP 2.0 (ca. 2004-2010) oder UDS (ab ca. 2012) wird über das Protokoll unterstützt.',
    cols: ['Modell', 'Baujahre', 'Plattform', 'Protokoll', 'SFD / Umfang'],
    proto: { kline: 'K-Leitung (KWP2000 / KWP1281)', tp20: 'CAN TP 2.0', mixed: 'Mischverbau TP 2.0 + 11-Bit-UDS', uds11: '11-Bit-CAN-UDS', uds29: '11- & 29-Bit-CAN-UDS' },
    status: { real_car: 'Am echten Fahrzeug getestet + Demo', demo: 'Integriertes Demofahrzeug + Protokoll', protocol: 'Protokoll unterstützt' },
    sfdYes: 'SFD auf ausgewählten Modulen ab ca. 2020 (Lesen/Scan offline; Offline-SFD1-Freischaltung per externem Token & Gateway-Filter unterstützt; keine automatische Online-Token-Erzeugung oder [SFD2])',
    sfdNo: 'Kein SFD-Schreibschutz (Lesen und Codieren komplett offline)',
    sfdShortYes: 'Lesen/Scan offline · SFD-Schreibschutz',
    sfdShortNo: 'Lesen & Codieren komplett offline',
    siblingLink: 'Plattform-Details:',
    eraH: 'Welches Diagnoseprotokoll nutzt mein Fahrzeug?',
    eraIntro: 'Fahrzeuge des Volkswagen-Konzerns nutzen je nach Baujahr fünf Diagnosegenerationen, von der K-Leitung bis zu 29-Bit-CAN-UDS. Daran erkennen Sie sofort, was VAG Scope ausliest und welcher Adapter passt.',
    eraCols: ['Zeitraum', 'Protokoll', 'Typische Plattformen', 'Unterstützung in VAG Scope'],
    eraRows: [
      ['1996-2005', 'K-Leitung (KWP2000 & experimentelles KWP1281)', 'Golf 4 (1J), A3 8L, A4 B5/B6, Passat B5, TT 8N', 'KWP2000 über K-Leitung funktioniert mit guten ELM327/vGate-Adaptern; experimentelles KWP1281 erfordert einen vGate-MIC3X2X-Bluetooth-Adapter (vLinker FS BT / MS BT). Automatischer Airbag-15-Schutz bei 1J/9C.'],
      ['2004-2010', 'CAN TP 2.0', 'PQ35 (Golf 5, A3 8P), C6 (4F)', 'Komplettscan offline, Messwertblöcke, Codierung, Anpassung, Kilometerstand-/FIN-Check und Performance-Hub.'],
      ['2009-2014', 'Mischverbau TP 2.0 + 11-Bit-UDS', 'Golf 6, Passat B7, A1 8X, T5.2', 'Automatische Protokollwahl Steuergerät für Steuergerät.'],
      ['2012-2020', '11-Bit-CAN-UDS', 'MQB (Golf 7, A3 8V, Leon 5F), MLB / B9', 'Komplettscan offline, breiter Kilometerstand-/FIN-Abgleich, Live-Daten, Codierung und Performance-Hub ohne SFD-Sperre.'],
      ['ab 2020', '11- & 29-Bit-CAN-UDS (4-Hex)', 'MQB-evo (Golf 8, Formentor), MEB (ID.4, Enyaq)', 'Offline-Scan inkl. 29-Bit-Hochvoltmodule, Live-Daten, Fahrzeugcheck, Performance-Hub sowie Offline-SFD1-Freischaltung per externem Token & Gateway-Filter (keine Online-Tokens / [SFD2]).'],
    ],
    hubFaqH: 'Häufige Fragen zur Fahrzeugkompatibilität',
    hubFaqs: [
      { q: 'Mein genaues Modell steht nicht in der Liste - funktioniert es trotzdem?', a: 'Ja, sofern es K-Leitung (KWP2000 oder experimentelles KWP1281 mit vGate-MIC3X2X-Adapter), CAN TP 2.0 (ca. 2004-2010) oder UDS über 11- bzw. 29-Bit-CAN (ab ca. 2012) nutzt. Auf dem Startbildschirm können Sie fünf komplette Demofahrzeuge (Audi RS6 C6, Audi S3 8V, Audi A1 8X, VW ID.4 GTX, VW Golf 4 1.8T) ohne Adapter ausprobieren.' },
      { q: 'Funktioniert VAG Scope bei Fahrzeugen vor 2004 mit K-Leitung (Golf 4, Audi A4 B6)?', a: 'Ja (experimentell ab 1.0.3). KWP2000 über K-Leitung läuft mit guten ELM327/vGate-Bluetooth-Adaptern; ältere KWP1281-Steuergeräte erfordern einen vGate-MIC3X2X-Bluetooth-Adapter (vLinker FS BT oder MS BT). Bei 1J (Golf 4/Bora) und 9C (New Beetle) wird Airbag 15 beim Scan automatisch übersprungen.' },
      { q: 'Was bedeutet SFD bei Fahrzeugen ab Baujahr 2020 (Golf 8, Octavia NX, ID.3/ID.4)?', a: 'SFD/SFD2 verlangt für geschützte Schreibzugriffe ein signiertes Hersteller-Token. VAG Scope arbeitet ohne Internet-Berechtigung: Scan, Fehlerspeicher, Live-Daten, Kilometerstand-/FIN-Check und Performance-Hub laufen komplett offline ohne Token; ab 1.0.5 unterstützt die App zudem Offline-SFD1-Freischaltung per extern signiertem Base64/Hex-Token, Wiederverriegelung und Deaktivierung des Gateway-Diagnosefilters (Motorhaube offen). Automatische Online-Tokens und [SFD2]-Einzelschreibfreigaben werden nicht unterstützt.' },
      { q: 'Welcher Adapter passt für Android und iPhone?', a: 'Für CAN TP 2.0, UDS und KWP2000 K-Leitung unter Android funktionieren Classic und BLE (getestet mit vLinker MC+ und vGate iCar Pro 2S); experimentelles KWP1281 erfordert einen vGate-MIC3X2X-Adapter (vLinker FS BT / MS BT). Die kommende iPhone-Version benötigt zwingend BLE.' },
    ],
    updated: '2026-12-30',
  },
};

const PROC_UI = {
  en: {
    hub: 'Procedures & presets', all: '← All procedures & presets',
    seo: 'Guided .vsp OBD procedures & dashboard presets',
    h1: 'Guided .vsp procedures and shareable dashboard presets',
    hubDesc: 'Download read-only .vsp diagnostic procedures and ready-made Android Auto gauge dashboard presets for VW, Audi, Seat, Škoda and Cupra.',
    intro: 'VAG Scope runs plain-text, read-only .vsp procedures that read live measuring blocks or UDS DIDs, check limits under load or at idle, and produce a signed PDF report. Import any .vsp file in Procedures or any JSON preset in Dashboards › Import values.',
    procSecH: 'Downloadable .vsp diagnostic procedures',
    presetSecH: 'Importable dashboard & Android Auto presets',
    presetIntro: 'Download a preset JSON file and open Dashboards › More options › Import values in VAG Scope. Each preset configures phone tiles plus up to 4 live values for Android Auto.',
    dlVsp: 'Download .vsp file',
    dlPreset: 'Download preset (.json)',
    openPage: 'Inspect steps & source →',
    authorLbl: 'Author:',
    protoLbl: 'Protocol:',
    whenH: 'When should you run this procedure?',
    readsH: 'Which live values does it read?',
    sourceH: 'Inspectable .vsp source (read-only by construction)',
    sourceNote: 'Every .vsp file is plain UTF-8 text. The interpreter can only read measuring blocks and UDS DIDs: the language contains no write command, no loop, and every wait carries an explicit timeout.',
    carsH: 'Compatible models for this test',
    faqH: 'Frequently asked questions',
    hubFaqH: 'Questions about .vsp procedures and presets',
    hubFaqs: [
      { q: 'Can a downloaded .vsp procedure modify or damage my car?', a: 'No. The .vsp procedure language is read-only by construction: it can only read KWP measuring blocks and UDS data identifiers. It cannot clear faults, write coding or trigger actuator outputs, and you can read every line before tapping Run.' },
      { q: 'How do I import a .vsp procedure or dashboard preset into VAG Scope?', a: 'Save the .vsp file on your phone, open VAG Scope › Procedures › Import, and pick the file (or paste its text from the clipboard). For dashboard presets, download the .json file and tap Dashboards › More options › Import values.' },
      { q: 'What report does a finished procedure produce?', a: 'Each completed run saves an evidence chart marking your limit threshold and measured window, a time-series value table, and an ECDSA-signed PDF report you can keep in your maintenance records or share.' },
    ],
    updated: '2026-12-03',
  },
  fr: {
    hub: 'Procédures et tableaux', all: '← Toutes les procédures',
    seo: 'Procédures guidées .vsp et tableaux de bord OBD',
    h1: 'Procédures guidées .vsp et tableaux de bord à importer',
    hubDesc: 'Téléchargez des procédures de diagnostic .vsp en lecture seule et des tableaux de bord prêts pour Android Auto sur VW, Audi, Seat, Škoda et Cupra.',
    intro: 'VAG Scope exécute des procédures texte .vsp strictement en lecture seule : elles lisent vos blocs de mesures ou DIDs UDS, vérifient un seuil au ralenti ou en charge et génèrent un rapport PDF signé. Importez un fichier .vsp dans Procédures ou un tableau .json dans Tableaux de bord › Importer.',
    procSecH: 'Procédures de diagnostic .vsp téléchargeables',
    presetSecH: 'Tableaux de bord et jauges Android Auto à importer',
    presetIntro: 'Téléchargez un fichier .json puis ouvrez Tableaux de bord › Plus d’options › Importer des valeurs dans VAG Scope. Chaque fichier configure les tuiles téléphone et jusqu’à 4 valeurs Android Auto.',
    dlVsp: 'Télécharger le fichier .vsp',
    dlPreset: 'Télécharger le tableau (.json)',
    openPage: 'Voir le détail et le code →',
    authorLbl: 'Auteur :',
    protoLbl: 'Protocole :',
    whenH: 'Quand lancer cette procédure ?',
    readsH: 'Quelles valeurs en direct sont lues ?',
    sourceH: 'Code source .vsp complet (lecture seule par construction)',
    sourceNote: 'Un fichier .vsp est du simple texte UTF-8 lisible avant exécution. Le langage ne comporte aucune instruction d’écriture ni boucle infinie : il ne fait que lire des mesures avec des délais bornés.',
    carsH: 'Modèles concernés par ce contrôle',
    faqH: 'Questions fréquentes',
    hubFaqH: 'Questions sur les procédures .vsp et les tableaux',
    hubFaqs: [
      { q: 'Une procédure .vsp téléchargée peut-elle modifier un calculateur ?', a: 'Non. Le langage .vsp est en lecture seule par construction : aucune instruction ne permet d’écrire un codage, d’effacer un défaut ou de piloter un actionneur. L’appli affiche toutes les étapes avant de lancer le test.' },
      { q: 'Comment importer un fichier .vsp ou un tableau de bord dans VAG Scope ?', a: 'Téléchargez le fichier .vsp sur le téléphone puis ouvrez VAG Scope › Procédures › Importer (ou collez le texte). Pour un tableau de bord, téléchargez le .json puis ouvrez Tableaux de bord › Plus d’options › Importer des valeurs.' },
      { q: 'Quel rapport obtient-on à la fin du test ?', a: 'Chaque test enregistre la courbe avec la fenêtre de mesure et le seuil, le tableau des valeurs horodatées et un rapport PDF signé numériquement.' },
    ],
    updated: '2026-12-03',
  },
  de: {
    hub: 'Prozeduren & Dashboards', all: '← Alle Prozeduren',
    seo: 'Geführte .vsp-Diagnoseprozeduren & Dashboards',
    h1: 'Geführte .vsp-Prozeduren und importierbare Dashboards',
    hubDesc: 'Laden Sie lesende .vsp-Prüfprozeduren und fertige Android-Auto-Dashboards für VW, Audi, Seat, Škoda und Cupra herunter.',
    intro: 'VAG Scope führt lesende .vsp-Textprozeduren aus, die Messwertblöcke oder UDS-DIDs erfassen, Grenzwerte prüfen und einen signierten PDF-Prüfbericht erzeugen. Import unter Prozeduren bzw. Dashboards › Werte importieren.',
    procSecH: 'Herunterladbare .vsp-Prüfprozeduren',
    presetSecH: 'Importierbare Dashboards für Smartphone & Android Auto',
    presetIntro: 'Laden Sie eine .json-Datei herunter und wählen Sie in VAG Scope unter Dashboards › Weitere Optionen › Werte importieren.',
    dlVsp: '.vsp-Datei herunterladen',
    dlPreset: 'Dashboard laden (.json)',
    openPage: 'Ablauf & Quelltext ansehen →',
    authorLbl: 'Autor:',
    protoLbl: 'Protokoll:',
    hubFaqH: 'Häufige Fragen zu .vsp-Prozeduren',
    hubFaqs: [
      { q: 'Kann eine heruntergeladene .vsp-Prozedur etwas am Fahrzeug verstellen?', a: 'Nein. Die .vsp-Sprache ist bauartbedingt rein lesend: Sie kann ausschließlich Messwertblöcke und UDS-DIDs abfragen, aber keinerlei Schreibbefehle oder Stellgliedtests senden.' },
      { q: 'Wie importiere ich eine .vsp-Datei oder ein Dashboard?', a: 'Speichern Sie die .vsp-Datei auf Ihrem Smartphone und öffnen Sie Prozeduren › Importieren. Für Dashboards wählen Sie Dashboards › Weitere Optionen › Werte importieren.' },
    ],
    updated: '2026-12-03',
  },
};

const FAULT_UI = {
  en: {
    hub: 'Fault codes', all: '← All VAG fault codes',
    seo: 'VW, Audi, Seat & Škoda OBD fault codes',
    h1: 'VW, Audi, Seat and Škoda OBD fault codes: causes and live checks',
    hubDesc: 'Diagnose common Volkswagen, Audi, Seat, Škoda and Cupra fault codes (P0299, P0171, P2015, P2002 and more) with symptoms, causes and live OBD checks.',
    intro: 'Look up frequent VW-group diagnostic trouble codes below to see what triggers them on TDI, TSI/TFSI, DSG and MEB platforms, and which freeze-frame or live values to check before replacing parts.',
    searchLabel: 'Filter by code, symptom or component (e.g. P0299, boost, DPF, camshaft, ABS)',
    searchPh: 'e.g. P0299, underboost, P2015, manifold, DPF, misfire…',
    allSys: 'All systems',
    sys: { engine: 'P · Engine & Gearbox', emissions: 'P · Emissions & DPF', network: 'U · CAN Network', body: 'B · Airbag & Body', chassis: 'C · ABS & Chassis' },
    empty: 'No matching code on this page yet. VAG Scope reads all manufacturer and OBD-II fault codes offline on the car.',
    cols: ['Code', 'System', 'Description & first check'],
    symH: 'What symptoms does this code cause?',
    causesH: 'Most common causes on VW, Audi, Seat and Škoda',
    checksH: 'How to diagnose it with live data before changing parts',
    carsH: 'Models where this code is frequently checked',
    guidesH: 'Related diagnostic guides',
    faqH: 'Frequently asked questions',
    hubFaqH: 'Questions about VW and Audi fault codes',
    hubFaqs: [
      { q: 'Why should you save a signed PDF fault report before clearing codes?', a: 'Clearing faults erases the freeze-frame mileage, engine load, temperature and supply voltage recorded at the exact moment the fault tripped, and resets emissions readiness monitors without fixing the defect.' },
      { q: 'Why do generic OBD-II apps miss faults on VW and Audi cars?', a: 'Generic apps only query standard engine emissions codes. Faults in DSG gearboxes, ABS, Haldex all-wheel drive, airbags, climate control and gateways require native TP 2.0 or UDS module scanning.' },
    ],
    licTitle: 'Open-data attribution:',
    licBody: 'Generic SAE J2012 titles and baseline descriptions draw from OBDex (github.com/foerbsnavi/OBDex, CC0 1.0 public domain). Volkswagen/Audi community code hints draw from Wal33D/dtc-database (github.com/Wal33D/dtc-database, MIT License, Copyright (c) Wal33D and contributors). Diagnostic checks and platform notes are original to mtmagicapps and are indicative hints, never a substitute for workshop documentation.',
    mitFull: 'MIT License (Wal33D/dtc-database): Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, subject to including the above copyright notice and this permission notice. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.',
    updated: '2026-12-03',
  },
  fr: {
    hub: 'Codes défaut', all: '← Tous les codes défaut VAG',
    seo: 'Codes défaut OBD VW, Audi, Seat et Škoda',
    h1: 'Codes défaut OBD VW, Audi, Seat et Škoda : causes et contrôles',
    hubDesc: 'Diagnostiquez les codes défaut fréquents sur Volkswagen, Audi, Seat, Škoda et Cupra (P0299, P0171, P2015, P2002…) : symptômes, pistes et mesures en direct.',
    intro: 'Recherchez un code défaut fréquent du groupe VW pour comprendre ce qui le déclenche sur les moteurs TDI, TSI/TFSI, boîtes DSG et plateformes MEB, et quelles mesures contrôler à la valise avant de remplacer une pièce.',
    searchLabel: 'Filtrer par code, symptôme ou pièce (ex. P0299, turbo, FAP, P2015, ABS)',
    searchPh: 'ex. P0299, turbo, P2015, tubulure, FAP, ratés…',
    allSys: 'Tous les systèmes',
    sys: { engine: 'P · Moteur & Boîte', emissions: 'P · Antipollution & FAP', network: 'U · Réseau CAN', body: 'B · Airbag & Habitacle', chassis: 'C · ABS & Châssis' },
    empty: 'Aucun code correspondant dans cette sélection. VAG Scope lit hors ligne l’ensemble des codes constructeur et OBD-II directement sur la voiture.',
    cols: ['Code', 'Système', 'Intitulé et premier contrôle'],
    symH: 'Quels sont les symptômes au volant ?',
    causesH: 'Causes les plus fréquentes sur VW, Audi, Seat et Škoda',
    checksH: 'Que vérifier dans les mesures en direct avant de changer une pièce ?',
    carsH: 'Modèles souvent concernés par ce contrôle',
    guidesH: 'Guides pratiques associés',
    faqH: 'Questions fréquentes',
    hubFaqH: 'Questions sur les codes défaut du groupe VW',
    hubFaqs: [
      { q: 'Pourquoi exporter un rapport PDF signé avant d’effacer les défauts ?', a: 'L’effacement supprime immédiatement les trames gelées (kilométrage, régime, température, tension au moment précis de la panne) et remet à zéro les moniteurs antipollution sans réparer la cause.' },
      { q: 'Pourquoi un lecteur OBD2 générique ne voit-il aucun défaut alors qu’un voyant est allumé ?', a: 'Les lecteurs génériques n’interrogent que l’antipollution moteur. Un voyant ABS/ESP, airbag, boîte DSG, Haldex ou frein de parking nécessite un scan en protocole constructeur TP 2.0 ou UDS.' },
    ],
    licTitle: 'Sources ouvertes et licences :',
    licBody: 'Les intitulés génériques SAE J2012 proviennent du projet OBDex (github.com/foerbsnavi/OBDex, domaine public CC0 1.0). Certaines pistes communautaires Volkswagen/Audi proviennent de Wal33D/dtc-database (github.com/Wal33D/dtc-database, licence MIT, Copyright (c) Wal33D and contributors). Les contrôles de mesures et notes mécaniques sont rédigés par mtmagicapps à titre purement indicatif.',
    mitFull: 'MIT License (Wal33D/dtc-database): Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, subject to including the above copyright notice and this permission notice. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.',
    updated: '2026-12-03',
  },
  de: {
    hub: 'Fehlercodes', all: '← Alle VAG-Fehlercodes',
    seo: 'OBD-Fehlercodes für VW, Audi, Seat & Škoda',
    h1: 'OBD-Fehlercodes bei VW, Audi, Seat und Škoda: Ursachen und Prüfschritte',
    hubDesc: 'Häufige Fehlercodes bei Volkswagen, Audi, Seat, Škoda und Cupra (P0299, P0171, P2015, P2002 u. a.): Symptome, Ursachen und Live-Messwerte.',
    intro: 'Suchen Sie nach einem typischen Fehlercode im VW-Konzern, um Ursachen an TDI-, TSI/TFSI-, DSG- und MEB-Fahrzeugen sowie sinnvolle Live-Daten-Prüfungen vor einem Teiletausch nachzulesen.',
    searchLabel: 'Nach Fehlercode, Symptom oder Bauteil filtern (z. B. P0299, Turbo, DPF, P2015, ABS)',
    searchPh: 'z. B. P0299, Ladedruck, P2015, Saugrohr, DPF…',
    allSys: 'Alle Systeme',
    sys: { engine: 'P · Motor & Getriebe', emissions: 'P · Abgas & DPF', network: 'U · CAN-Vernetzungen', body: 'B · Airbag & Karosserie', chassis: 'C · ABS & Fahrwerk' },
    empty: 'Kein passender Eintrag auf dieser Übersichtsseite. VAG Scope liest sämtliche herstellerspezifischen und generischen Fehlercodes komplett offline im Fahrzeug aus.',
    cols: ['Code', 'System', 'Bezeichnung & Prüfansatz'],
    hubFaqH: 'Häufige Fragen zum Fehlerspeicher',
    hubFaqs: [
      { q: 'Warum sollte man vor dem Fehlerlöschen immer einen PDF-Bericht speichern?', a: 'Beim Löschen gehen sämtliche Umgebungsbedingungen (Kilometerstand, Drehzahl, Last, Temperatur und Bordspannung zum Zeitpunkt des Fehlereintrags) unwiderruflich verloren, ohne dass die Ursache behoben ist.' },
      { q: 'Warum zeigen einfache OBD2-Apps trotz Warnlampe oft „0 Fehler“ an?', a: 'Standard-OBD2 fragt nur abgasrelevante Motorfehler ab. Einträge in DSG, ABS/ESP, Allrad (Haldex), Airbag, Klima oder Gateway erfordern einen echten TP-2.0- bzw. UDS-Steuergerätescan.' },
    ],
    licTitle: 'Offene Datenquellen & Lizenzen:',
    licBody: 'Generische SAE-J2012-Bezeichnungen basieren auf OBDex (github.com/foerbsnavi/OBDex, CC0 1.0 Public Domain). Community-Hinweise zu VW/Audi basieren auf Wal33D/dtc-database (github.com/Wal33D/dtc-database, MIT-Lizenz, Copyright (c) Wal33D and contributors). Unverbindliche Diagnosehinweise, kein Ersatz für Herstellerleitfäden.',
    mitFull: 'MIT License (Wal33D/dtc-database): Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, subject to including the above copyright notice and this permission notice. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.',
    updated: '2026-12-03',
  },
};

const CLUSTER_ORDER = ['buying', 'adapters', 'diy', 'performance', 'general'];
const fmtDate = (d, lang) => new Date(d + 'T00:00:00Z').toLocaleDateString(
  lang === 'fr' ? 'fr-FR' : lang === 'de' ? 'de-DE' : 'en-GB',
  { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// ---- Render generated pages -------------------------------------------------------------------------------------

function ctaBlock(badges, utm) {
  return `      <aside class="guide-cta" aria-labelledby="guide-cta-h">
        <h2 id="guide-cta-h" data-i18n="gcta_h">Run the check on your own car</h2>
        <p data-i18n="gcta_p">VAG Scope does it from your phone and a Bluetooth ELM327 adapter: no account, no network, and every result shows its evidence.</p>
        <div class="actions">
${badges}        </div>
      </aside>`;
}

function renderGenerated(page, lang) {
  const ui = GUIDE_UI[lang] || GUIDE_UI.en;
  const mui = MODEL_UI[lang] || MODEL_UI.en;
  const pui = PROC_UI[lang] || PROC_UI.en;
  const fui = FAULT_UI[lang] || FAULT_UI.en;
  let title, desc, main, extraScript = '';

  if (page.generated === 'guide') {
    const { meta, body } = page.lang[lang];
    title = `${meta.seo_title || meta.title} | VAG Scope`;
    desc = meta.description;
    const badges = read('tools/templates/stores.html').replace(/\{\{utm\}\}/g, 'guide_' + page.slug.replace(/-/g, '_'));
    const cluster = meta.cluster || 'general';
    const others = GUIDES.filter((g) => g.slug !== page.slug && g.lang[lang])
      .sort((a, b) => Number((b.lang[lang].meta.cluster || 'general') === cluster) - Number((a.lang[lang].meta.cluster || 'general') === cluster) ||
        b.lang[lang].meta.updated.localeCompare(a.lang[lang].meta.updated))
      .slice(0, 3);
    const relatedHtml = others.length ? `\n      <section class="related-guides" aria-labelledby="related-h">
        <h2 id="related-h">${ui.related}</h2>
        <ul class="guide-list">${others.map((g) => `
          <li><a href="/vag-scope/guides/${g.slug}/"><h3>${esc(g.lang[lang].meta.title)}</h3><p>${esc(g.lang[lang].meta.description)}</p></a></li>`).join('')}
        </ul>
      </section>` : '';
    const cars = (page.lang.en.meta.models || '').split(',').map((x) => x.trim()).filter(Boolean).map((slug) => {
      const m = MODELS.find((x) => x.slug === slug);
      if (!m) errors.push(`content/guides/${page.slug}.en.md: unknown model "${slug}"`);
      return m;
    }).filter(Boolean);
    const carsHtml = cars.length ? `\n      <h2>${ui.cars}</h2>
      <p class="peer-links">${cars.map((m) => `<a href="/vag-scope/models/${m.slug}/">${esc(shortName(m))} (${esc(yearsText(m, lang))})</a>`).join(' · ')}</p>` : '';
    main = `    <article class="wrap doc guide">
      <p class="doc-back"><a href="/vag-scope/guides/">${ui.all}</a></p>
      <h1>${esc(meta.title)}</h1>
      <p class="guide-meta">${ui.updated} <time datetime="${meta.updated}">${fmtDate(meta.updated, lang)}</time></p>
      <p class="answer">${inlineMd(meta.answer)}</p>
${renderGuideMd(body)}${carsHtml}${relatedHtml}
${ctaBlock(badges)}
    </article>`;

  } else if (page.generated === 'guides') {
    title = `${ui.seo} | VAG Scope`;
    desc = ui.intro;
    const byCluster = new Map();
    for (const g of GUIDES.filter((x) => x.lang[lang])) {
      const c = g.lang[lang].meta.cluster || 'general';
      if (!byCluster.has(c)) byCluster.set(c, []);
      byCluster.get(c).push(g);
    }
    const sections = CLUSTER_ORDER.filter((c) => byCluster.has(c)).map((c) => {
      const info = ui.clusters[c] || ui.clusters.general;
      const items = byCluster.get(c).sort((a, b) => b.lang[lang].meta.updated.localeCompare(a.lang[lang].meta.updated) || a.slug.localeCompare(b.slug));
      return `      <section class="guide-cluster" id="cluster-${c}">
        <h2>${esc(info.title)}</h2>${info.desc ? `\n        <p>${esc(info.desc)}</p>` : ''}
        <ul class="guide-list">${items.map((g) => `
          <li><a href="/vag-scope/guides/${g.slug}/"><h3>${esc(g.lang[lang].meta.title)}</h3><p>${esc(g.lang[lang].meta.description)}</p></a></li>`).join('')}
        </ul>
      </section>`;
    }).join('\n');
    const extraLinks = [
      MODELS.length && `<a href="/vag-scope/models/">${esc(ui.compatBannerA)}</a>`,
      PROCEDURES.length && `<a href="/vag-scope/procedures/">${lang === 'fr' ? 'Procédures .vsp →' : 'Procedures (.vsp) →'}</a>`,
      FAULTS.length && `<a href="/vag-scope/faults/">${lang === 'fr' ? 'Codes défaut OBD →' : 'OBD fault codes →'}</a>`,
    ].filter(Boolean).join(' · ');
    const compatBox = extraLinks ? `\n      <aside class="note">
        <p><strong>${esc(ui.compatBannerH)}</strong> ${esc(ui.compatBannerP)} ${extraLinks}</p>
      </aside>` : '';
    main = `    <section class="wrap doc guides">
      <p class="doc-back"><a href="/vag-scope/">← VAG Scope</a></p>
      <h1>${ui.h1}</h1>
      <p class="answer">${ui.intro}</p>${compatBox}
${sections}
    </section>`;

  } else if (page.generated === 'models') {
    title = `${mui.seo} | VAG Scope`;
    desc = mui.hubDesc;
    extraScript = '\n  <script src="/assets/models.js" defer></script>';
    const badges = read('tools/templates/stores.html').replace(/\{\{utm\}\}/g, 'models_hub');
    const brands = [...new Set(MODELS.map((m) => m.brand))];
    const pills = `<button type="button" class="pill-btn" data-brand-filter="all" aria-pressed="true">${esc(mui.allBrands)}</button>` +
      brands.map((b) => `<button type="button" class="pill-btn" data-brand-filter="${esc(b)}" aria-pressed="false">${esc(b)}</button>`).join('');
    const rows = MODELS.map((m) => {
      const codesStr = (m.codes || []).join(', ');
      const search = `${m.brand} ${m.model} ${codesStr} ${m.years} ${m.platform} ${mui.proto[m.protocol]}`;
      const siblingObj = m.sibling ? MODEL_PAGES.find((x) => x.slug === m.sibling) : null;
      const modelCell = m.page
        ? `<a href="/vag-scope/models/${m.slug}/">${esc(modelName(m))}</a><span class="model-codes">${esc(codesStr)}</span>`
        : `<strong>${esc(modelName(m))}</strong><span class="model-codes">${esc(codesStr)}</span><span class="model-note">${esc(m.note[lang] || m.note.en)}${siblingObj ? ` <a href="/vag-scope/models/${siblingObj.slug}/">${esc(mui.siblingLink)} ${esc(modelName(siblingObj))}</a>` : ''}</span>`;
      return `          <tr data-model-row data-brand="${esc(m.brand)}" data-search="${esc(search)}">
            <td data-label="${esc(mui.cols[0])}">${modelCell}</td>
            <td data-label="${esc(mui.cols[1])}">${esc(m.years)}</td>
            <td data-label="${esc(mui.cols[2])}">${esc(m.platform)}</td>
            <td data-label="${esc(mui.cols[3])}">${esc(mui.proto[m.protocol])}</td>
            <td data-label="${esc(mui.cols[4])}">${esc(m.sfd ? mui.sfdShortYes : mui.sfdShortNo)}</td>
          </tr>`;
    }).join('\n');
    const eraRowsHtml = mui.eraRows.map((r) => `          <tr>${r.map((c, i) => `<td data-label="${esc(mui.eraCols[i])}">${esc(c)}</td>`).join('')}</tr>`).join('\n');
    const hubFaqHtml = mui.hubFaqs.map((f) => `        <details data-faq><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('\n');
    main = `    <section class="wrap doc models-hub">
      <p class="doc-back"><a href="/vag-scope/">← VAG Scope</a></p>
      <h1>${esc(mui.h1)}</h1>
      <p class="answer">${esc(mui.intro)}</p>
      <div class="model-controls">
        <label for="model-q">${esc(mui.searchLabel)}</label>
        <input id="model-q" type="search" placeholder="${esc(mui.searchPh)}" autocomplete="off">
        <div class="pill-row" role="group" aria-label="${esc(mui.allBrands)}">${pills}</div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr>${mui.cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>
${rows}
        </tbody>
      </table></div>
      <p id="model-empty" class="note" hidden>${esc(mui.empty)}</p>
      <h2>${esc(mui.eraH)}</h2>
      <p>${esc(mui.eraIntro)}</p>
      <div class="table-wrap"><table>
        <thead><tr>${mui.eraCols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>
${eraRowsHtml}
        </tbody>
      </table></div>
      <h2>${esc(mui.hubFaqH)}</h2>
      <div class="faq-list">
${hubFaqHtml}
      </div>
${ctaBlock(badges)}
    </section>`;

  } else if (page.generated === 'model') {
    const m = page;
    const car = modelName(m);
    const codesStr = (m.codes || []).join(', ');
    const shortCodes = (m.codes || []).filter((c) => !shortName(m).split(/[ /]+/).includes(c)).slice(0, 2).join(' / ');
    const proto = mui.proto[m.protocol];
    const badges = read('tools/templates/stores.html').replace(/\{\{utm\}\}/g, 'model_' + m.slug.replace(/-/g, '_'));
    title = `${m.seoTitle[lang]} | VAG Scope`;
    desc = m.metaDesc[lang];
    const isKline = m.protocol === 'kline';
    const worksList = lang === 'fr' ? [
      'Bilan de santé avant achat : codes défaut, comparaison du kilométrage entre calculateurs et contrôle du VIN dans un rapport PDF signé.',
      isKline
        ? 'Scan des calculateurs par adresse K-line, identification avancée et effacement des défauts après sauvegarde et confirmation (le calculateur Airbag 15 est ignoré en scan automatique sur les châssis 1J et 9C).'
        : 'Scan complet des calculateurs et identification avancée, effacement des défauts après sauvegarde et confirmation.',
      isKline
        ? 'Mesures en direct (blocs de mesures KWP2000 et KWP1281), graphiques sur 60 s, export CSV, tableaux de bord sur téléphone et Android Auto.'
        : 'Mesures en direct (blocs de mesures / DIDs), graphiques sur 60 s, export CSV, tableaux de bord sur téléphone et Android Auto.',
      'Hub performance : chronos jusqu’à 500 km/h (OBD et capteurs du téléphone à 100 Hz), banc virtuel, cartes JPG et fiches PDF signées, sans GPS.',
      isKline
        ? 'Codage court à 5 chiffres (Soft Coding), Login-11, adaptations, réglages de base, tests actionneurs séquentiels et remise à zéro d’entretien (sauvegarde et relecture automatiques).'
        : m.sfd
          ? 'Écriture, codage et SFD : écriture directe sur modules non verrouillés ; déverrouillage SFD1 hors ligne par jeton signé externe (Base64/Hex), reverrouillage et désactivation du filtre passerelle (capot ouvert) gérés. Pas de génération auto en ligne ni d’écriture [SFD2].'
          : 'Codage, codage long, liste d’installation passerelle, adaptations, réglages de base, tests actionneurs et remise à zéro d’entretien (sauvegarde et relecture automatiques).',
    ] : [
      'Pre-purchase health check: fault codes, cross-module mileage comparison and VIN check in one signed PDF report.',
      isKline
        ? 'Control-unit scan across K-line addresses, advanced identification and fault clearing with automatic backup and confirmation (Airbag 15 is skipped in automatic scans on 1J and 9C chassis).'
        : 'Full control-unit scan, advanced identification and fault clearing with automatic backup and confirmation.',
      isKline
        ? 'Searchable live data (KWP2000 and KWP1281 measuring blocks), 60-second charts, CSV logging and Android Auto dashboards.'
        : 'Searchable live data (measuring blocks / UDS DIDs), 60-second charts, CSV logging and Android Auto dashboards.',
      'Performance Hub: 0-500 km/h timing (100 Hz OBD + phone IMU fusion), virtual dyno, JPG cards and signed PDF run sheets, without GPS.',
      isKline
        ? '5-digit Soft Coding, Login-11, adaptations, basic settings, sequential output tests and service reset with automatic backup and read-back.'
        : m.sfd
          ? 'Coding, adaptations and SFD: direct offline writes on unprotected modules, plus offline SFD1 external-token unlock (Base64/Hex), re-lock controls and Gateway diagnostic filter deactivation (hood open). Automatic online token generation and [SFD2] per-write items are not supported.'
          : 'Coding, long coding, gateway installation list, adaptations, basic settings, output tests and service reset with automatic backup and read-back.',
    ];
    const platformPeers = MODEL_PAGES.filter((x) => x.platform === m.platform && x.slug !== m.slug).slice(0, 8);
    const brandPeers = MODEL_PAGES.filter((x) => x.brand === m.brand && x.slug !== m.slug && x.platform !== m.platform).slice(0, 6);
    const modelFaults = FAULTS.filter((f) => (f.models || []).includes(m.slug)).slice(0, 6);
    const specVals = [car, codesStr, yearsText(m, lang), m.platform, proto, mui.status[m.status], m.sfd ? mui.sfdYes : mui.sfdNo, m.protocol === 'kline' ? (mui.adapterValKline || mui.adapterVal) : mui.adapterVal];
    const specRows = mui.specRows.map((k, i) => `          <tr><td data-label="${esc(mui.specCols[0])}">${esc(k)}</td><td data-label="${esc(mui.specCols[1])}">${esc(specVals[i])}</td></tr>`).join('\n');
    const faqHtml = (m.faqs[lang] || []).map((f) => `        <details data-faq><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('\n');
    const name = shortName(m);
    const H = lang === 'fr' ? {
      h1: `Diagnostic OBD ${name}`, spec: `${name} : protocole et fiche technique`, obd: `Où se trouve la prise OBD ${frOf(m)} ?`,
      mileage: `Comment vérifier le kilométrage ${frOf(m)} ?`, check: `Que vérifier avant d’acheter ${frThe(m).replace(/^(la|le) /, (x) => (x === 'la ' ? 'une ' : 'un ')).replace(/^l['’]/, 'une ')} d’occasion ?`,
      what: `Que fait VAG Scope sur ${frThe(m)} ?`, faq: `${name} : questions fréquentes`,
    } : {
      h1: `${name} OBD diagnostics`, spec: `${name}: protocol and specifications`, obd: `Where is the OBD port on the ${name}?`,
      mileage: `How do you check the mileage of the ${name}?`, check: `What should you check before buying a used ${name}?`,
      what: `What does VAG Scope do on the ${name}?`, faq: `${name}: frequently asked questions`,
    };
    main = `    <article class="wrap doc model-page">
      <p class="doc-back"><a href="/vag-scope/models/">${esc(mui.all)}</a></p>
      <h1>${esc(H.h1)} (${shortCodes ? esc(shortCodes) + ', ' : ''}${esc(yearsText(m, lang))})</h1>
      <p class="guide-meta">${ui.updated} <time datetime="${mui.updated}">${fmtDate(mui.updated, lang)}</time></p>
      <p class="answer">${esc(m.answer[lang])}</p>
      <h2>${esc(H.spec)}</h2>
      <div class="table-wrap"><table>
        <thead><tr><th scope="col">${esc(mui.specCols[0])}</th><th scope="col">${esc(mui.specCols[1])}</th></tr></thead>
        <tbody>
${specRows}
        </tbody>
      </table></div>
      <h2>${esc(H.obd)}</h2>
      <p>${esc(m.obdPort[lang])}</p>
      <h2>${esc(H.mileage)}</h2>
      <p>${esc(m.mileageReality[lang])} <a href="/vag-scope/guides/used-car-mileage-check/">${lang === 'fr' ? 'Lire le guide du contrôle kilométrique' : 'Read the mileage check guide'}</a> · <a href="/vag-scope/guides/vin-check/">${lang === 'fr' ? 'Guide de vérification du VIN' : 'VIN check guide'}</a></p>
      <h2>${esc(H.check)}</h2>
      <ul>
${(m.checkpoints[lang] || []).map((c) => `        <li>${esc(c)}</li>`).join('\n')}
      </ul>
      <h2>${esc(H.what)}</h2>
      <p>${esc(m.note[lang] || m.note.en)}</p>
      <ul>
${worksList.map((w) => `        <li>${esc(w)}</li>`).join('\n')}
      </ul>
      <h2>${esc(H.faq)}</h2>
      <div class="faq-list">
${faqHtml}
      </div>${modelFaults.length ? `\n      <h2>${esc(mui.faultsH)}</h2>
      <p class="peer-links">${modelFaults.map((f) => `<a href="/vag-scope/faults/${f.slug}/">${esc(f.code)}: ${esc(f.officialTitle[lang] || f.officialTitle.en)}</a>`).join(' · ')}</p>` : ''}${platformPeers.length ? `\n      <h2>${esc(mui.platformPeersH)} (${esc(m.platform)})</h2>
      <p class="peer-links">${platformPeers.map((p) => `<a href="/vag-scope/models/${p.slug}/">${esc(modelName(p))} (${esc(p.years)})</a>`).join(' · ')}</p>` : ''}${brandPeers.length ? `\n      <h2>${esc(mui.peersH)} ${esc(m.brand)}</h2>
      <p class="peer-links">${brandPeers.map((p) => `<a href="/vag-scope/models/${p.slug}/">${esc(modelName(p))} (${esc(p.years)})</a>`).join(' · ')}</p>` : ''}
      <h2>${esc(mui.guidesH)}</h2>
      <ul>
${modelGuides(m).map((g) => `        <li><a href="/vag-scope/guides/${g.slug}/">${esc(g.lang[lang]?.meta.title || g.lang.en.meta.title)}</a></li>`).join('\n')}
      </ul>
${ctaBlock(badges)}
    </article>`;

  } else if (page.generated === 'procedures') {
    title = `${pui.seo} | VAG Scope`;
    desc = pui.hubDesc;
    const badges = read('tools/templates/stores.html').replace(/\{\{utm\}\}/g, 'procedures_hub');
    const procCards = PROCEDURES.map((p) => {
      const t = p.title[lang] || p.title.en;
      const s = p.summary[lang] || p.summary.en;
      const pr = mui.proto[p.protocol] || p.protocol;
      return `      <div class="preset-card">
        <h3><a href="/vag-scope/procedures/${p.slug}/">${esc(t)}</a></h3>
        <p>${esc(s)}</p>
        <p class="guide-meta">${esc(pui.protoLbl)} <strong>${esc(pr)}</strong> · ${esc(pui.authorLbl)} ${esc(p.author)} (v${esc(p.version)})</p>
        <div class="dl-row">
          <a class="ghost" href="/vag-scope/procedures/files/${esc(p.filename)}" download="${esc(p.filename)}">${esc(pui.dlVsp)} (${esc(p.filename)})</a>
          <a class="ghost" href="/vag-scope/procedures/${p.slug}/">${esc(pui.openPage)}</a>
        </div>
      </div>`;
    }).join('\n');
    const presetCards = PRESETS.map((pr) => {
      const t = pr.title[lang] || pr.title.en;
      const s = pr.summary[lang] || pr.summary.en;
      const protoLabel = mui.proto[pr.protocol] || pr.protocol;
      return `      <div class="preset-card">
        <h3>${esc(t)}</h3>
        <p>${esc(s)}</p>
        <p class="guide-meta">${esc(pui.protoLbl)} <strong>${esc(protoLabel)}</strong> · ${esc(pui.authorLbl)} ${esc(pr.author)}</p>
        <div class="dl-row">
          <a class="ghost" href="/vag-scope/procedures/presets/${esc(pr.filename)}" download="${esc(pr.filename)}">${esc(pui.dlPreset)}</a>
        </div>
      </div>`;
    }).join('\n');
    const hubFaqHtml = pui.hubFaqs.map((f) => `        <details data-faq><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('\n');
    main = `    <section class="wrap doc procedures-hub">
      <p class="doc-back"><a href="/vag-scope/">← VAG Scope</a></p>
      <h1>${esc(pui.h1)}</h1>
      <p class="answer">${esc(pui.intro)}</p>
      <h2>${esc(pui.procSecH)}</h2>
${procCards}
      <h2>${esc(pui.presetSecH)}</h2>
      <p>${esc(pui.presetIntro)}</p>
${presetCards}
      <h2>${esc(pui.hubFaqH)}</h2>
      <div class="faq-list">
${hubFaqHtml}
      </div>
${ctaBlock(badges)}
    </section>`;

  } else if (page.generated === 'procedure') {
    const p = page;
    title = `${p.seoTitle[lang] || p.seoTitle.en} | VAG Scope`;
    desc = p.metaDesc[lang] || p.metaDesc.en;
    const badges = read('tools/templates/stores.html').replace(/\{\{utm\}\}/g, 'proc_' + p.slug.replace(/-/g, '_'));
    const cars = (p.models || []).map((slug) => MODELS.find((x) => x.slug === slug)).filter(Boolean);
    const faqHtml = (p.faqs[lang] || p.faqs.en || []).map((f) => `        <details data-faq><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('\n');
    main = `    <article class="wrap doc procedure-page">
      <p class="doc-back"><a href="/vag-scope/procedures/">${esc(pui.all)}</a></p>
      <h1>${esc(p.title[lang] || p.title.en)}</h1>
      <p class="guide-meta">${ui.updated} <time datetime="${pui.updated}">${fmtDate(pui.updated, lang)}</time> · ${esc(pui.protoLbl)} ${esc(mui.proto[p.protocol] || p.protocol)} · ${esc(pui.authorLbl)} ${esc(p.author)} (v${esc(p.version)})</p>
      <p class="answer">${esc(p.summary[lang] || p.summary.en)}</p>
      <div class="dl-row">
        <a class="cta" href="/vag-scope/procedures/files/${esc(p.filename)}" download="${esc(p.filename)}">${esc(pui.dlVsp)} (${esc(p.filename)})</a>
      </div>
      <h2>${esc(pui.whenH)}</h2>
      <p>${esc(p.whenToUse[lang] || p.whenToUse.en)}</p>
      <h2>${esc(pui.readsH)}</h2>
      <ul>
${(p.whatItReads[lang] || p.whatItReads.en || []).map((r) => `        <li>${inlineMd(r)}</li>`).join('\n')}
      </ul>
      <h2>${esc(pui.sourceH)}</h2>
      <p>${esc(pui.sourceNote)}</p>
      <pre class="vsp-code"><code>${esc(p.vspSource.trim())}</code></pre>${cars.length ? `\n      <h2>${esc(pui.carsH)}</h2>
      <p class="peer-links">${cars.map((m) => `<a href="/vag-scope/models/${m.slug}/">${esc(modelName(m))} (${esc(m.years)})</a>`).join(' · ')}</p>` : ''}
      <h2>${esc(pui.faqH)}</h2>
      <div class="faq-list">
${faqHtml}
      </div>
${ctaBlock(badges)}
    </article>`;

  } else if (page.generated === 'faults') {
    title = `${fui.seo} | VAG Scope`;
    desc = fui.hubDesc;
    extraScript = '\n  <script src="/assets/models.js" defer></script>';
    const badges = read('tools/templates/stores.html').replace(/\{\{utm\}\}/g, 'faults_hub');
    const sysKeys = [...new Set(FAULTS.map((f) => f.system))];
    const pills = `<button type="button" class="pill-btn" data-brand-filter="all" aria-pressed="true">${esc(fui.allSys)}</button>` +
      sysKeys.map((s) => `<button type="button" class="pill-btn" data-brand-filter="${esc(s)}" aria-pressed="false">${esc(fui.sys[s] || s)}</button>`).join('');
    const rows = FAULTS.map((f) => {
      const ot = f.officialTitle[lang] || f.officialTitle.en;
      const ans = f.answer[lang] || f.answer.en;
      const search = `${f.code} ${ot} ${ans} ${(f.symptoms[lang] || f.symptoms.en || []).join(' ')}`;
      return `          <tr data-model-row data-brand="${esc(f.system)}" data-search="${esc(search)}">
            <td data-label="${esc(fui.cols[0])}"><a href="/vag-scope/faults/${f.slug}/"><strong>${esc(f.code)}</strong></a></td>
            <td data-label="${esc(fui.cols[1])}">${esc(fui.sys[f.system] || f.system)}</td>
            <td data-label="${esc(fui.cols[2])}"><a href="/vag-scope/faults/${f.slug}/">${esc(ot)}</a><span class="model-note">${esc(ans)}</span></td>
          </tr>`;
    }).join('\n');
    const hubFaqHtml = fui.hubFaqs.map((f) => `        <details data-faq><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('\n');
    main = `    <section class="wrap doc faults-hub">
      <p class="doc-back"><a href="/vag-scope/">← VAG Scope</a></p>
      <h1>${esc(fui.h1)}</h1>
      <p class="answer">${esc(fui.intro)}</p>
      <div class="model-controls">
        <label for="model-q">${esc(fui.searchLabel)}</label>
        <input id="model-q" type="search" placeholder="${esc(fui.searchPh)}" autocomplete="off">
        <div class="pill-row" role="group" aria-label="${esc(fui.allSys)}">${pills}</div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr>${fui.cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>
${rows}
        </tbody>
      </table></div>
      <p id="model-empty" class="note" hidden>${esc(fui.empty)}</p>
      <h2>${esc(fui.hubFaqH)}</h2>
      <div class="faq-list">
${hubFaqHtml}
      </div>
      <aside class="mit-box">
        <p><strong>${esc(fui.licTitle)}</strong> ${esc(fui.licBody)}</p>
        <p>${esc(fui.mitFull)}</p>
      </aside>
${ctaBlock(badges)}
    </section>`;

  } else if (page.generated === 'fault') {
    const f = page;
    title = `${f.seoTitle[lang] || f.seoTitle.en} | VAG Scope`;
    desc = f.metaDesc[lang] || f.metaDesc.en;
    const badges = read('tools/templates/stores.html').replace(/\{\{utm\}\}/g, 'fault_' + f.slug);
    const ot = f.officialTitle[lang] || f.officialTitle.en;
    const h1 = lang === 'fr'
      ? `Code défaut ${f.code} sur VW, Audi, Seat et Škoda : ${ot}`
      : `${f.code} fault code on VW, Audi, Seat and Škoda: ${ot}`;
    const cars = (f.models || []).map((slug) => MODELS.find((x) => x.slug === slug)).filter(Boolean);
    const guides = (f.guides || []).map((slug) => GUIDES.find((x) => x.slug === slug)).filter(Boolean);
    const faqHtml = (f.faqs[lang] || f.faqs.en || []).map((q) => `        <details data-faq><summary>${esc(q.q)}</summary><p>${esc(q.a)}</p></details>`).join('\n');
    main = `    <article class="wrap doc fault-page">
      <p class="doc-back"><a href="/vag-scope/faults/">${esc(fui.all)}</a></p>
      <h1>${esc(h1)}</h1>
      <p class="guide-meta">${ui.updated} <time datetime="${fui.updated}">${fmtDate(fui.updated, lang)}</time> · ${esc(fui.sys[f.system] || f.system)}</p>
      <p class="answer">${esc(f.answer[lang] || f.answer.en)}</p>
      <h2>${esc(fui.symH)}</h2>
      <ul>
${(f.symptoms[lang] || f.symptoms.en || []).map((s) => `        <li>${esc(s)}</li>`).join('\n')}
      </ul>
      <h2>${esc(fui.causesH)}</h2>
      <ul>
${(f.vagCauses[lang] || f.vagCauses.en || []).map((c) => `        <li>${esc(c)}</li>`).join('\n')}
      </ul>
      <h2>${esc(fui.checksH)}</h2>
      <ul>
${(f.obdChecks[lang] || f.obdChecks.en || []).map((c) => `        <li>${esc(c)}</li>`).join('\n')}
      </ul>${cars.length ? `\n      <h2>${esc(fui.carsH)}</h2>
      <p class="peer-links">${cars.map((m) => `<a href="/vag-scope/models/${m.slug}/">${esc(modelName(m))} (${esc(m.years)})</a>`).join(' · ')}</p>` : ''}${guides.length ? `\n      <h2>${esc(fui.guidesH)}</h2>
      <ul>
${guides.map((g) => `        <li><a href="/vag-scope/guides/${g.slug}/">${esc(g.lang[lang]?.meta.title || g.lang.en.meta.title)}</a></li>`).join('\n')}
      </ul>` : ''}
      <h2>${esc(fui.faqH)}</h2>
      <div class="faq-list">
${faqHtml}
      </div>
      <aside class="mit-box">
        <p><strong>${esc(fui.licTitle)}</strong> ${esc(fui.licBody)}</p>
        ${f.openSource && f.openSource.includes('mit') ? `<p>${esc(fui.mitFull)}</p>` : ''}
      </aside>
${ctaBlock(badges)}
    </article>`;
  }

  return read('tools/templates/page.html').replace(/^<!-- Shell of generated pages[^\n]*\n/m, '')
    .replace('{{title}}', esc(title)).replace('{{description}}', esc(desc))
    .replace('{{main}}', () => main).replace('</body>', () => extraScript + '\n  </body>');
}

// ---- regions ----------------------------------------------------------------------------------------------------

function storeUrl(store, utm, lang) {
  if (store === 'play') {
    const q = new URLSearchParams({ id: cfg.app.play.package, hl: lang, utm_source: 'site', utm_campaign: utm });
    return 'https://play.google.com/store/apps/details?' + q;
  }
  return cfg.app.appStore.url;
}
function stores(html, lang) {
  return html.replace(/<a\b([^>]*\sdata-store="(play|appstore)"[^>]*)>/g, (all, attrs, store) => {
    const live = store === 'play' ? cfg.app.play.live : cfg.app.appStore.live && cfg.app.appStore.url;
    const utm = (/\sdata-utm="([^"]+)"/.exec(attrs) || [])[1] || 'site';
    let a = attrs.replace(/\s(href|aria-disabled|target|rel)="[^"]*"/g, '').replace(/\s+is-disabled/, '');
    if (live) a += ` href="${esc(storeUrl(store, utm, lang))}"`;
    else a = a.replace(/class="([^"]*)"/, 'class="$1 is-disabled"') + ' aria-disabled="true"';
    return `<a${a}>`;
  }).replace(/<a\b([^>]*\sdata-tester\b[^>]*)>/g, (all, attrs) => {
    const utm = (/\sdata-utm="([^"]+)"/.exec(attrs) || [])[1] || 'site';
    const q = new URLSearchParams({ lang, source: utm });
    const a = attrs.replace(/\s(href|target|rel)="[^"]*"/g, '');
    return `<a${a} href="${esc(cfg.testerForm + '?' + q)}" target="_blank" rel="noopener">`;
  });
}

function faqItems(html) {
  const sec = /<h2[^>]*>(?:Frequently asked questions|Questions fréquentes|Häufige Fragen)<\/h2>([\s\S]*?)(?=<h2|<section|<aside|<\/article)/.exec(html);
  if (sec && /<h3/.test(sec[1])) return [...sec[1].matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3|$)/g)].map((m) => ({ q: text(m[1]), a: text(m[2]) }));
  return [...html.matchAll(/<details\b[^>]*\sdata-faq\b[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)]
    .map((m) => ({ q: text(m[1]), a: text(m[2]) }));
}

function jsonLd(page, lang, html) {
  const org = { '@type': 'Organization', name: cfg.org.name, legalName: cfg.org.legalName, url: BASE + '/',
    logo: BASE + '/' + cfg.org.logo };
  const out = [];
  for (const type of page.jsonld || []) {
    if (type === 'Organization') out.push(org);
    if (type === 'WebSite') out.push({ '@type': 'WebSite', name: cfg.org.name, alternateName: cfg.app.name, url: BASE + '/', inLanguage: SITE_LANGS, publisher: org });
    if (type === 'SoftwareApplication') {
      const app = { '@type': 'SoftwareApplication', name: cfg.app.name, description: cfg.app.description[lang] || cfg.app.description.en,
        applicationCategory: 'UtilitiesApplication', featureList: cfg.app.features[lang] || cfg.app.features.en, operatingSystem: cfg.app.operatingSystem,
        inLanguage: SITE_LANGS, image: BASE + '/' + cfg.app.icon, url: absUrl('vag-scope/index.html', lang),
        publisher: { '@type': 'Organization', name: cfg.org.name, url: BASE + '/' } };
      const sameAs = [];
      if (cfg.app.play.live) {
        sameAs.push('https://play.google.com/store/apps/details?id=' + cfg.app.play.package);
        app.offers = { '@type': 'Offer', price: cfg.app.price, priceCurrency: cfg.app.currency };
      }
      if (cfg.app.appStore.live && cfg.app.appStore.url) sameAs.push(cfg.app.appStore.url);
      if (sameAs.length) app.sameAs = sameAs;
      out.push(app);
    }
    if (type === 'BreadcrumbList') {
      const crumbs = [[cfg.app.name, 'vag-scope/index.html']];
      if (page.path.startsWith('vag-scope/guides/')) crumbs.push([(GUIDE_UI[lang] || GUIDE_UI.en).guides, 'vag-scope/guides/index.html']);
      if (page.path.startsWith('vag-scope/models/')) crumbs.push([(MODEL_UI[lang] || MODEL_UI.en).hub, 'vag-scope/models/index.html']);
      if (page.path.startsWith('vag-scope/procedures/')) crumbs.push([(PROC_UI[lang] || PROC_UI.en).hub, 'vag-scope/procedures/index.html']);
      if (page.path.startsWith('vag-scope/faults/')) crumbs.push([(FAULT_UI[lang] || FAULT_UI.en).hub, 'vag-scope/faults/index.html']);
      if (page.generated === 'guide') crumbs.push([page.lang[lang].meta.title, page.path]);
      else if (page.generated === 'model') crumbs.push([`${modelName(page)} (${page.years})`, page.path]);
      else if (page.generated === 'procedure') crumbs.push([page.title[lang] || page.title.en, page.path]);
      else if (page.generated === 'fault') crumbs.push([`${page.code}: ${page.officialTitle[lang] || page.officialTitle.en}`, page.path]);
      else if (!['guides', 'models', 'procedures', 'faults'].includes(page.generated)) {
        crumbs.push([text((/<title[^>]*>([\s\S]*?)<\/title>/.exec(html) || [])[1] || '').split(' | ')[0], page.path]);
      }
      out.push({ '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, p], i) =>
        ({ '@type': 'ListItem', position: i + 1, name, item: absUrl(p, pageLangs(PAGE_MAP.get(p) || page).includes(lang) ? lang : 'en') })) });
    }
    if (type === 'TechArticle') {
      const isModel = page.generated === 'model';
      const isProc = page.generated === 'procedure';
      const isFault = page.generated === 'fault';
      const headline = isModel ? `${modelName(page)} (${page.years})`
        : isProc ? (page.title[lang] || page.title.en)
        : isFault ? `${page.code}: ${page.officialTitle[lang] || page.officialTitle.en}`
        : page.lang[lang].meta.title;
      const desc = isModel || isProc || isFault
        ? ((/<meta name="description" content="([^"]*)"/.exec(html) || [])[1] || '')
        : page.lang[lang].meta.description;
      const updated = isModel ? (MODEL_UI[lang] || MODEL_UI.en).updated
        : isProc ? (PROC_UI[lang] || PROC_UI.en).updated
        : isFault ? (FAULT_UI[lang] || FAULT_UI.en).updated
        : page.lang[lang].meta.updated;
      const published = page.generated === 'guide' ? page.lang[lang].meta.published : updated;
      const appAbout = { '@type': 'SoftwareApplication', name: cfg.app.name, url: absUrl('vag-scope/index.html', lang) };
      const about = isModel
        ? [appAbout, { '@type': 'Car', name: modelName(page), brand: { '@type': 'Brand', name: page.brand }, vehicleModelDate: page.years }]
        : appAbout;
      out.push({ '@type': 'TechArticle', headline, description: desc, inLanguage: lang,
        datePublished: published, dateModified: updated, url: absUrl(page.path, lang),
        image: BASE + '/' + (cfg.ogImage[lang] || cfg.ogImage.en).src,
        author: { '@type': 'Organization', name: cfg.org.name, url: BASE + '/' },
        publisher: { '@type': 'Organization', name: cfg.org.name, logo: { '@type': 'ImageObject', url: BASE + '/' + cfg.org.logo } },
        about });
    }
    if (type === 'ItemList') {
      if (page.generated === 'guides') {
        out.push({ '@type': 'ItemList', name: (GUIDE_UI[lang] || GUIDE_UI.en).h1, itemListElement: GUIDES.map((g, i) => ({
          '@type': 'ListItem', position: i + 1, name: g.lang[lang]?.meta.title || g.lang.en.meta.title, url: absUrl(g.path, g.langs.includes(lang) ? lang : 'en') })) });
      } else if (page.generated === 'procedures') {
        out.push({ '@type': 'ItemList', name: (PROC_UI[lang] || PROC_UI.en).h1, itemListElement: PROCEDURES.map((p, i) => ({
          '@type': 'ListItem', position: i + 1, name: p.title[lang] || p.title.en, url: absUrl(p.path, p.langs.includes(lang) ? lang : 'en') })) });
      } else if (page.generated === 'faults') {
        out.push({ '@type': 'ItemList', name: (FAULT_UI[lang] || FAULT_UI.en).h1, itemListElement: FAULTS.map((f, i) => ({
          '@type': 'ListItem', position: i + 1, name: `${f.code}: ${f.officialTitle[lang] || f.officialTitle.en}`, url: absUrl(f.path, f.langs.includes(lang) ? lang : 'en') })) });
      } else {
        out.push({ '@type': 'ItemList', name: (MODEL_UI[lang] || MODEL_UI.en).h1, itemListElement: MODEL_PAGES.map((m, i) => ({
          '@type': 'ListItem', position: i + 1, name: `${modelName(m)} (${m.years})`, url: absUrl(m.path, m.langs.includes(lang) ? lang : 'en'),
        })) });
      }
    }
    if (type === 'FAQPage') {
      const items = faqItems(html);
      if (!items.length) errors.push(`${page.path} (${lang}): FAQPage without <details data-faq> items`);
      out.push({ '@type': 'FAQPage', mainEntity: items.map((i) => ({ '@type': 'Question', name: i.q,
        acceptedAnswer: { '@type': 'Answer', text: i.a } })) });
    }
  }
  return out.map((o) => '\n  <script type="application/ld+json">' +
    JSON.stringify({ '@context': 'https://schema.org', ...o }).replace(/</g, '\\u003c') + '</script>').join('');
}

function head(page, lang, html) {
  const langs = pageLangs(page);
  const title = text((/<title[^>]*>([\s\S]*?)<\/title>/.exec(html) || [])[1] || '');
  const desc = (/<meta name="description" content="([^"]*)"/.exec(html) || [])[1] || '';
  const url = absUrl(page.path, lang);
  const og = cfg.ogImage[lang] || cfg.ogImage.en;
  if (title.length > 70) errors.push(`${outFile(page.path, lang)}: title has ${title.length} characters (70 at most): "${title}"`);
  if (text(desc).length > 160) errors.push(`${outFile(page.path, lang)}: description has ${text(desc).length} characters (160 at most)`);
  const alts = JSON.stringify(Object.fromEntries(langs.map((l) => [l, urlPath(page.path, l)])));
  const redirect = `<script>(function(){var a=${alts},l=document.documentElement.lang,s;try{s=localStorage.getItem('lang')}` +
    `catch(e){}var b=/^fr/i.test(navigator.language||'')?'fr':/^de/i.test(navigator.language||'')?'de':l;` +
    `var w=s&&a[s]?s:a[b]?b:l;if(w!==l&&a[w])location.replace(a[w]+location.hash);` +
    `document.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('a[data-lang]');` +
    `if(t)try{localStorage.setItem('lang',t.dataset.lang)}catch(x){}})})()</script>`;
  const isArticle = ['guide', 'model', 'procedure', 'fault'].includes(page.generated);
  const modTime = page.generated === 'guide' ? page.lang[lang].meta.updated
    : page.generated === 'model' ? (MODEL_UI[lang] || MODEL_UI.en).updated
    : page.generated === 'procedure' ? (PROC_UI[lang] || PROC_UI.en).updated
    : page.generated === 'fault' ? (FAULT_UI[lang] || FAULT_UI.en).updated : null;
  const ogLocale = lang === 'fr' ? 'fr_FR' : lang === 'de' ? 'de_DE' : 'en_GB';
  const lines = [
    redirect,
    `<link rel="canonical" href="${url}">`,
    ...langs.map((l) => `<link rel="alternate" hreflang="${l}" href="${absUrl(page.path, l)}">`),
    `<link rel="alternate" hreflang="x-default" href="${absUrl(page.path, 'en')}">`,
    `<meta property="og:type" content="${isArticle ? 'article' : 'website'}">`,
    ...(modTime ? [`<meta property="article:modified_time" content="${modTime}">`] : []),
    `<meta property="og:site_name" content="${esc(cfg.org.name)}">`,
    `<meta property="og:locale" content="${ogLocale}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${desc}">`,
    `<meta property="og:image" content="${BASE}/${og.src}">`,
    `<meta property="og:image:width" content="${og.width}">`,
    `<meta property="og:image:height" content="${og.height}">`,
    `<meta property="og:image:alt" content="${esc(og.alt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ];
  return '\n  ' + lines.join('\n  ') + jsonLd(page, lang, html);
}

function langSwitch(page, lang) {
  const names = { en: 'English', fr: 'Français', de: 'Deutsch' };
  const langs = pageLangs(page);
  const link = (l) => `<a href="${urlPath(page.path, l)}" hreflang="${l}" lang="${l}" data-lang="${l}" aria-label="${names[l]}"` +
    (l === lang ? ' aria-current="true"' : '') + `>${l.toUpperCase()}</a>`;
  return `\n          <div class="lang" role="group" aria-label="Language">${langs.map(link).join('')}</div>`;
}

// ---- pages ------------------------------------------------------------------------------------------------------

const GENERATED = (file) => `<!-- Generated by tools/build.mjs from ${file}: edit that source or i18n/{fr,de}.json, then run node tools/build.mjs. -->\n`;

const UNPUBLISHED = ['README.md', 'CLAUDE.md', 'PRODUCT.md', 'DESIGN.md', 'tools', 'i18n', 'site.config.json', 'vag-scope/CHANGELOG.md',
  'vag-scope/privacy_en.md', 'vag-scope/privacy_fr.md', 'vag-scope/privacy_de.md', 'vag-scope/adapters.json', 'vag-scope/models.json'];
const unpublished = (rel) => UNPUBLISHED.some((u) => rel === u || rel.startsWith(u + '/'));
(function checkUnpublished(dir) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name).replace(/^\.\//, '');
    if (e.name.startsWith('.') || unpublished(rel)) continue;
    if (e.isDirectory()) checkUnpublished(rel);
    else if (/\.(md|mjs|py|sh|yml|yaml)$/.test(e.name) && rel !== '_config.yml') errors.push(`${rel}: would be published; move it or add it to UNPUBLISHED`);
    else if (AUDIT && rel.endsWith('.html') && rel !== '404.html') OUT.set(rel, read(rel));
  }
})('.');

if (!AUDIT) {
// Write downloadable .vsp and dashboard preset .json files first so internal link checks find them in OUT.
for (const p of PROCEDURES) {
  write(`vag-scope/procedures/files/${p.filename}`, p.vspSource.replace(/\r\n?/g, '\n').trim() + '\n');
}
for (const pr of PRESETS) {
  write(`vag-scope/procedures/presets/${pr.filename}`, JSON.stringify(pr.valueFile, null, 2) + '\n');
}

for (const page of ALL) {
  const src = page.generated ? null : read(page.path).replace(/^<!-- Generated by[^\n]*\n/, '');
  for (const lang of pageLangs(page)) {
    let html = page.generated ? renderGenerated(page, lang) : src;
    if (lang !== 'en') html = localizeUrls(translate(html, page.path, lang), page.path, lang);
    if (page.md) {
      const mdPath = page.md.replace('{lang}', lang);
      const md = read(fs.existsSync(path.join(ROOT, mdPath)) ? mdPath : page.md.replace('{lang}', 'en'))
        .replace(/^## Unreleased\b[\s\S]*?(?=^## |(?![\s\S]))/m, '');
      html = region(html, 'md', '\n' + renderMd(md), page.path);
    }
    if (page.finder) {
      const mui = MODEL_UI[lang] || MODEL_UI.en;
      html = region(html, 'finder', `
        <label for="model-q">${esc(mui.finderLabel)}</label>
        <input id="model-q" type="search" placeholder="${esc(mui.finderPh)}" autocomplete="off">
        <ul class="finder-list" data-model-limit="5">${MODELS.map((m) => {
          const name = modelName(m);
          const mPrefix = m.langs.includes(lang) && lang !== 'en' ? `/${lang}` : '';
          const href = `${mPrefix}/vag-scope/models/${m.slug}/`;
          return `
          <li data-model-row data-brand="${esc(m.brand)}" data-search="${esc(`${m.brand} ${m.model} ${(m.codes || []).join(', ')} ${m.years} ${m.platform} ${mui.proto[m.protocol]}`)}"><a href="${href}"><b>${esc(name)}</b> <span>${esc(m.years)}</span></a><span>${esc(mui.proto[m.protocol])}. ${esc(m.sfd ? mui.sfdShortYes : mui.sfdShortNo)}</span></li>`;
        }).join('')}
        </ul>
        <p id="model-empty" class="finder-empty" hidden>${esc(mui.empty)}</p>`, page.path);
    }
    if (page.topics) {
      html = region(html, 'topics', `
        <ul class="guide-list">${page.topics.map((slug) => {
          const g = GUIDES.find((x) => x.slug === slug);
          if (!g) { errors.push(`${page.path}: unknown guide "${slug}"`); return ''; }
          const gl = g.langs.includes(lang) ? lang : 'en';
          const gPrefix = gl === 'en' ? '' : `/${gl}`;
          return `
          <li><a href="${gPrefix}/vag-scope/guides/${slug}/"><h3>${esc(g.lang[gl].meta.title)}</h3><p>${esc(g.lang[gl].meta.description)}</p></a></li>`;
        }).join('')}
        </ul>`, page.path);
    }
    if (page.adapters) {
      const ui = lang === 'fr' ? { view: 'Voir sur ', aff: 'Lien affilié' }
        : lang === 'de' ? { view: 'Ansehen bei ', aff: 'Partnerlink' }
        : { view: 'View on ', aff: 'Affiliate link' };
      html = region(html, 'adapters', readJson(page.adapters).map((a) => `
        <li class="adapter">
          <h3>${esc(a.name)}</h3>
          <p>${esc(a.note[lang] || a.note.en)}</p>
          <div class="adapter-sellers">${a.sellers.map((x) =>
            `<a class="ghost" href="${esc(x.url)}" rel="${x.affiliate ? 'sponsored ' : ''}noopener noreferrer">${ui.view}${esc(x.name)}</a>` +
            (x.affiliate ? `<span class="adapter-tag">${ui.aff}</span>` : '')).join('')}</div>
        </li>`).join(''), page.path);
    }
    html = stores(html, lang);
    html = region(html, 'lang', langSwitch(page, lang), page.path);
    html = region(html, 'head', head(page, lang, html), page.path);
    const from = page.generated === 'guide' ? `the guide ${page.slug} (vagscope_growth)`
      : page.generated === 'model' ? `vag-scope/models.json (${page.slug})`
      : page.generated === 'models' ? 'vag-scope/models.json'
      : page.generated === 'procedure' || page.generated === 'procedures' ? 'procedures.json (vagscope_growth)'
      : page.generated === 'fault' || page.generated === 'faults' ? 'faults.json (vagscope_growth)'
      : page.generated ? 'the guides' : page.path;
    if (lang !== 'en' || page.generated) html = html.replace(/^<!doctype html>\n/i, (d) => d + GENERATED(from));
    write(outFile(page.path, lang), html);
  }
}

// ---- sitemap, robots, llms ---------------------------------------------------------------------------------------

write('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
  ALL.flatMap((p) => {
    const langs = pageLangs(p);
    return langs.map((lang) => '  <url>\n    <loc>' + absUrl(p.path, lang) + '</loc>\n' +
      ((d) => (d ? `    <lastmod>${d}</lastmod>\n` : ''))(p.generated === 'guide' ? p.lang[lang].meta.updated
        : p.generated === 'guides' ? GUIDES.map((g) => g.lang[lang]?.meta.updated || g.lang.en.meta.updated).sort().pop()
        : p.generated === 'procedure' || p.generated === 'procedures' ? PROC_UI.en.updated
        : p.generated === 'fault' || p.generated === 'faults' ? FAULT_UI.en.updated
        : p.generated ? MODEL_UI.en.updated : p.updated) +
      langs.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${absUrl(p.path, l)}"/>\n`).join('') +
      '  </url>\n');
  }).join('') + '</urlset>\n');

write('_config.yml', '# Written by tools/build.mjs (UNPUBLISHED): what GitHub Pages must not serve.\n' +
  'exclude:\n' + UNPUBLISHED.map((p) => `  - ${p}\n`).join(''));

write('robots.txt', `# Every crawler is welcome, AI assistants included.\nUser-agent: *\nAllow: /\n\nSitemap: ${BASE}/sitemap.xml\n`);

function pageInfo(file, lang) {
  const html = OUT.get(outFile(file, lang)) || read(outFile(file, lang));
  return { title: text((/<title[^>]*>([\s\S]*?)<\/title>/.exec(html) || [])[1] || ''),
    desc: text((/<meta name="description" content="([^"]*)"/.exec(html) || [])[1] || '') };
}
if (!CHECK || !changed.length) {
  const hubEntries = [
    ...cfg.pages,
    ...(MODELS.length ? [{ path: 'vag-scope/models/index.html' }] : []),
    ...(PROCEDURES.length ? [{ path: 'vag-scope/procedures/index.html' }] : []),
    ...(FAULTS.length ? [{ path: 'vag-scope/faults/index.html' }] : []),
  ];
  write('llms.txt', `# ${cfg.app.name}\n\n> ${cfg.app.description.en}\n\n` +
    cfg.llms.facts.map((f) => `- ${f}`).join('\n') + '\n\n## Pages\n\n' +
    hubEntries.map((p) => { const i = pageInfo(p.path, 'en'); return `- [${i.title}](${absUrl(p.path, 'en')}): ${i.desc}`; }).join('\n') +
    (GUIDES.length ? '\n\n## Guides\n\n' + GUIDES.map((g) =>
      `- [${g.lang.en.meta.title}](${absUrl(g.path, 'en')}): ${text(inlineMd(g.lang.en.meta.answer))}`).join('\n') : '') +
    (PROCEDURES.length ? '\n\n## Guided procedures (.vsp)\n\n' + PROCEDURES.map((p) =>
      `- [${p.title.en}](${absUrl(p.path, 'en')}): ${p.summary.en}`).join('\n') : '') +
    (FAULTS.length ? '\n\n## VAG OBD fault codes\n\n' + FAULTS.map((f) =>
      `- [${f.code} (${f.officialTitle.en})](${absUrl(f.path, 'en')}): ${f.answer.en}`).join('\n') : '') +
    (MODEL_PAGES.length ? '\n\n## Compatible models\n\n' + MODEL_PAGES.map((m) =>
      `- [${shortName(m)} (${(m.codes || []).slice(0, 2).join('/')}, ${m.years})](${absUrl(m.path, 'en')}): ${m.platform}, ${MODEL_UI.en.proto[m.protocol]}. ${m.sfd ? 'Offline reads/scans work; online SFD unlock not supported.' : 'Full offline read & coding, no SFD lock.'}`).join('\n') : '') +
    '\n\n## En français\n\n' +
    ALL.filter((p) => pageLangs(p).includes('fr')).map((p) => { const i = pageInfo(p.path, 'fr'); return `- [${i.title}](${absUrl(p.path, 'fr')}): ${i.desc}`; }).join('\n') +
    '\n\n## Auf Deutsch\n\n' +
    ALL.filter((p) => pageLangs(p).includes('de')).map((p) => { const i = pageInfo(p.path, 'de'); return `- [${i.title}](${absUrl(p.path, 'de')}): ${i.desc}`; }).join('\n') + '\n');
}

}

// ---- page audit -------------------------------------------------------------------------------------------------

const seenTitles = new Map(), seenDescs = new Map();
for (const [file, html] of OUT) {
  if (!file.endsWith('.html')) continue;
  const bad = (m) => errors.push(`${file}: ${m}`);
  const h1 = (html.match(/<h1\b/g) || []).length;
  if (h1 !== 1) bad(`${h1} h1 elements (one expected)`);
  let prev = 1;
  for (const m of html.replace(/<script[\s\S]*?<\/script>/g, '').matchAll(/<h([1-6])\b/g)) {
    const lvl = +m[1];
    if (lvl > prev + 1) bad(`heading jumps from h${prev} to h${lvl}`);
    prev = lvl;
  }
  const title = text((/<title[^>]*>([\s\S]*?)<\/title>/.exec(html) || [])[1] || '');
  const desc = (/<meta name="description" content="([^"]*)"/.exec(html) || [])[1] || '';
  if (seenTitles.has(title)) bad(`same title as ${seenTitles.get(title)}`); else seenTitles.set(title, file);
  if (seenDescs.has(desc)) bad(`same description as ${seenDescs.get(desc)}`); else seenDescs.set(desc, file);
  const lang = file.startsWith('fr/') ? 'fr' : file.startsWith('de/') ? 'de' : 'en';
  const baseRel = lang === 'en' ? file : file.slice(lang.length + 1);
  const page = PAGE_MAP.get(baseRel);
  if (page) {
    if (!html.includes(`<html lang="${lang}"`)) bad(`html lang is not ${lang}`);
    if (!html.includes(`<link rel="canonical" href="${absUrl(page.path, lang)}">`)) bad('canonical is not this page');
    for (const l of pageLangs(page)) if (!html.includes(`hreflang="${l}" href="${absUrl(page.path, l)}"`)) bad(`no hreflang ${l}`);
  }
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { JSON.parse(m[1]); } catch { bad('invalid JSON-LD'); }
  }
  for (const m of html.matchAll(/<img\b[^>]*>/g)) if (!/\salt="/.test(m[0])) bad('image without alt');
  const dir = '/' + path.posix.dirname(file).replace(/^\.$/, '');
  for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    const v = m[1];
    if (/^([a-z]+:|\/\/|#)/i.test(v)) continue;
    let p = (v.startsWith('/') ? v : path.posix.join(dir, v)).replace(/[?#].*$/, '');
    if (p.endsWith('/')) p += 'index.html';
    p = p.replace(/^\//, '');
    const published = !unpublished(p);
    if (!published || (!OUT.has(p) && !fs.existsSync(path.join(ROOT, p)))) bad(`broken or unpublished link ${v}`);
  }
}

// ---- brand & email guard ----------------------------------------------------------------------------------------

const DENIED = new Set([
  '2bdb5dde4c31eb84dac74d3541e41205813b0090d38f24780a5143700dd8a126',
  '78f53320274a73a59d2dee1644d1ecd2ef5ad8172577644fa05cbf54a8946bb6',
  '9f46acc5c8e6e97b6bf22fb16ad0315ae5d1f569b4cacaa0ebf9fc0bdf68c900',
  'd05a06e99107447e41988703d4c907603a825b3a918f4b94e046890b1e123788',
  '176a7538d96f45b263cc5f9a5c1c9dadb5818b4deaf10eb1cbe66598a6de31e3',
]);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
function scan(dir) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name);
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    if (e.isDirectory()) { scan(rel); continue; }
    if (!/\.(html|md|js|mjs|json|txt|xml|css|svg|vsp)$/.test(e.name)) continue;
    const body = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    if (rel !== 'tools/build.mjs' && /[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}/i.test(body.replace(/@(media|font-face|keyframes|supports|import|context|type|id|graph)\b/g, ''))) {
      errors.push(`${rel}: contains an e-mail address`);
    }
    const words = (body.toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)*/g)) || [];
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const forms = [w, w.replace(/-/g, ''), ...w.split('-')];
      if (i + 1 < words.length) forms.push(w + '-' + words[i + 1], w + words[i + 1]);
      if (forms.some((f) => DENIED.has(sha(f)))) { errors.push(`${rel}: contains a denied brand name ("${w}")`); break; }
    }
  }
}
scan('.');

// ---- report -----------------------------------------------------------------------------------------------------

if (errors.length) { console.error(errors.map((e) => 'build: ' + e).join('\n')); process.exit(1); }
if (CHECK && changed.length) {
  console.error('build: out of date, run node tools/build.mjs:\n' + changed.map((f) => '  ' + f).join('\n'));
  process.exit(1);
}
if (changed.length) console.log(changed.join('\n'));
