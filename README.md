# mtmagicapps.github.io

Website of **mtmagicapps** and of the VAG Scope app, served by GitHub Pages from `main` (folder `/`).
Plain HTML, CSS and a little JavaScript; no cookies, no analytics, no third-party requests.

## Build

```bash
node tools/build.mjs           # after any change; prints the files it wrote
node tools/build.mjs --check   # fails if a generated file is out of date
node tools/build.mjs --audit   # audits the committed pages without the private sources (CI runs this)
```

Node 18 or later, no dependencies. Needs `../vagscope_growth` checked out next to this repository (guide sources).
The English pages listed in `site.config.json` are the sources. The build:

- writes the French and German copies of each page under `fr/` and `de/` from `i18n/{fr,de}.json` (keys in `data-i18n`,
  `data-i18n-alt`, `data-i18n-content`; a missing key fails the build). Never edit `fr/` or `de/` by hand.
- fills the `<!-- build:head -->` (canonical, hreflang, Open Graph, JSON-LD), `<!-- build:lang -->` (EN/FR/DE links)
  and `<!-- build:md -->` (privacy policy, changelog) regions of the English pages in place.
- turns the store badges (`data-store`, `data-utm`) into links with a UTM campaign once `app.play.live` or
  `app.appStore.live` is set in `site.config.json`, and tags the tester form links (`data-tester`, `testerForm` in
  `site.config.json`) with `?lang=<en|fr|de>&source=<utm>`.
- writes `sitemap.xml`, `robots.txt` and `llms.txt` (facts from `site.config.json`).
- fails if any file contains a denied brand name (the list is hashed in the script).

GitHub Pages builds with Jekyll, which skips dotfiles and everything in `_config.yml` (generated from `UNPUBLISHED`
in the build): only pages and assets are served, never sources or notes.

The pre-commit hook runs the build and stages its output. Enable it once per clone:
`git config core.hooksPath .githooks`. It also copies `docs/CHANGELOG.md` and `privacy_{en,fr,de}.md` from
`../io.mtmagicapps.vagscope` into `vag-scope/`.

## Moving to a custom domain

Set `url` in `site.config.json`, add a `CNAME` file with the domain, run the build, then set the domain in the
repository's Pages settings. GitHub redirects the old `mtmagicapps.github.io` addresses to the new domain, so links
already printed in reports keep working.

## Files

- Guides: sources (drafts included) live in the private `../vagscope_growth/content/guides/<slug>.{en,fr}.md`, never in
  this public repository. Front matter: status (draft or published), cluster (the topic the list page groups it
  under), title, seo_title, description, answer, published, updated; in the English file also `models:` (car slugs). The build renders published ones into
  `tools/templates/page.html` at `/vag-scope/guides/<slug>/`, with a list page grouped by topic, related guides at the
  end of each, article structured data and sitemap dates. Titles stop at 70 characters, descriptions at 160.
- Search and AI assistants: a guide's "Frequently asked questions" section becomes `FAQPage` data, `models:` in its English front
  matter links it to car pages (a guide without that section fails the build), `topics` in `site.config.json` puts guides on a page, `updated` there is its sitemap date.
- Models: `vag-scope/models.json` lists the 100 compatible generations (brand, model, years, chassis codes, platform,
  protocol, SFD note, OBD port, mileage reality, checkpoints, FAQs, EN/FR texts). The build writes the hub
  `/vag-scope/models/` (EN/FR/DE, protocol table, `ItemList` and `FAQPage` data) and a page per entry at
  `/vag-scope/models/<slug>/` (`page: true`); every entry has one: the QR page's finder links
  each car to its own page, and the audit fails on a car without one.
  `assets/models.js` is the offline brand/system and search filter of the models hub, faults hub and QR page.
- Procedures & presets: `../vagscope_growth/content/procedures/procedures.json` renders `/vag-scope/procedures/` (EN/FR/DE),
  `/vag-scope/procedures/<slug>/`, downloadable `.vsp` files under `/vag-scope/procedures/files/` and importable
  `ValueFile` JSON dashboard presets under `/vag-scope/procedures/presets/`.
- Fault codes: `../vagscope_growth/content/faults/faults.json` (sourced strictly from open datasets `OBDex` CC0 1.0 and
  `Wal33D/dtc-database` MIT with full attribution) renders `/vag-scope/faults/` (EN/FR/DE) and `/vag-scope/faults/<slug>/`.
- `index.html`, `vag-scope/index.html`: the pages. `vag-scope/check/`: landing page for the QR code on shared reports.
  `llms.txt` also lists the model pages.
- `assets/site.css`: styles. `assets/site.js`: car-screen carousel and mailto contact form; `assets/models.js`: the
  offline filter of the models hub, faults hub and the QR page (the EN/FR/DE choice is
  remembered by a small script the build writes inline in each page's `<head>`).
- `vag-scope/adapters.json`: recommended adapters (name, EN/FR/DE note, sellers with an affiliate flag), rendered by the
  build; affiliate links get `rel="sponsored"` and a visible label.
- `tools/images.sh`: 400/800 px variants of the phone screenshots. `tools/og-card.py`: the EN/FR link-preview cards
  (`assets/img/og-vag-scope-{en,fr}.jpg`).
- `assets/img/`: screenshots (WebP). `assets/fonts/`: Bricolage Grotesque and Figtree (SIL Open Font License).
