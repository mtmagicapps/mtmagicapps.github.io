# CLAUDE.md

Public website of mtmagicapps and VAG Scope, live on push to `main`. How it is built: `README.md`. The growth plan and
the tasks behind this site live in the private sibling `../vagscope_growth` (`AGENTS.md` there).

## Public by default

This repository is public, history included, and every push to `main` goes live. Commit only what is published: guide,
fault and procedure sources live in `../vagscope_growth/content/` (the build renders published ones), and all outbound
tasks and drafts live in `../vagscope_growth/growth-plan.html`. Never commit or push a draft here, on any branch:
removing it later means rewriting public history. GitHub Pages serves only the built site: `_config.yml` (written by the
build from `UNPUBLISHED`) keeps sources, tools and notes off the website, and the build fails on any Markdown or script
file left outside it.

## Quality bar (mandatory)

Every change is held to it and checked in a browser before it is called done.

- **Performance**: no script on a page that does not need one (`site.js` only for the contact form and the carousel, `models.js` only on the models hub,
  faults hub and the QR page, loaded with `defer`; language memory is inline in `<head>`); screenshots through `srcset` (`tools/images.sh` makes
  the 400/800 variants) with `width`/`height`; only the hero images load eagerly; no layout shift; no third-party request, script, font or tracker; nothing shipped
  that a page does not use. Measure LCP and CLS on the page you changed.
- **SEO** (the build audits every page: one `h1`, no skipped heading level, unique titles and descriptions, canonical,
  hreflang, valid JSON-LD, alt text, internal links): a title under 60 characters, keyword first, ending
  `| VAG Scope` (the home page ends `| mtmagicapps`, the
  changelog has no ending); a description under 155 characters; French and German copy through `i18n/{fr,de}.json` (never hand-edit `fr/` or `de/`); internal links to and from new pages; every
  new page listed in `site.config.json`, so it gets canonical, hreflang, Open Graph and the sitemap (guides, car pages, procedures and fault-code pages are
  added by the build). Every page but the 404 is indexable.
- **GEO**: all text in the HTML, the direct answer first, the fixed product sentence and facts from `site.config.json`,
  structured data only for what the page shows. FAQ items are `<details data-faq>` on pages, and in a guide an h2 "Frequently
  asked questions" / "Questions fréquentes" / "Häufige Fragen" with one h3 per question (the build fails on a guide without it).
- **UI**: the tokens and components of `assets/site.css`; checked at 375 px and 1280 px, in English, French and German, with no
  horizontal scroll; visible focus; reduced motion respected.
  Boxes get a tint and a thin full border, never a thick bar down one side. Design-hook findings: fix the real ones; a false
  positive is recorded with its measurements in `.impeccable/config.json`. Known and left as is: `dark-glow` (#0a2a32) fires on
  every page, but the site is light and those are dark shadows offset below the store badges and the form.
- **UX**: one primary action per screen; no control that looks usable but is not (badges say "Coming soon" until the
  store is live); every page reachable from a phone (footer links); honest wording, no promise of authenticity.
- **Privacy and guardrails**: no e-mail address and no denied brand name in any file (the build fails on both); no
  cookies, analytics or third-party requests.
