# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

1. **Used-car buyers** inspecting a Volkswagen, Audi, Seat, Škoda, or Cupra before purchase, or verifying a shared VAG Scope PDF report via its QR code (`/vag-scope/check/`).
2. **DIY owners and VAG enthusiasts** evaluating compatible generations, adapters, fault codes, `.vsp` guided procedures, live logging, offline coding boundaries (including 2020+ SFD), and the 100 Hz Performance Hub before buying the app.
3. **Android real-car testers** who own a VW-group vehicle, a vGate or high-quality ELM327/ELM329 Bluetooth adapter, and a licensed comparison diagnostic tool, applying via `https://tally.so/r/6DjJ6k` and filing structured reports (full `.zip` session log + screenshots) at `https://github.com/mtmagicapps/vagscope_issues/issues`.

## Product Purpose

The public website of **mtmagicapps** (`DS ECOM`) and **VAG Scope** (`https://mtmagicapps.github.io`). It answers real buyer and DIY diagnostic questions directly in English, French, and German, verifies model and adapter compatibility across 100 VAG generations, hosts open-source fault-code references and read-only `.vsp` procedures, converts visitors to the one-time paid Google Play listing, and recruits Android real-car testers. Success is a visitor immediately knowing what VAG Scope can and cannot do on their exact car, acting with confidence on Google Play (or applying as a tester), and trusting shared reports without overstating what software can prove.

## Positioning

1. **Be the answer to the question (SEO & GEO):** Direct, mechanic-grade answers first across 13 guides, 100 model pages, 24 open-source fault pages, and 4 `.vsp` procedure pages, stating honest protocol boundaries up front (pre-2004 K-line is experimental in `1.0.3` on vGate Bluetooth adapters only; offline reads on 2020+ SFD modules, no online SFD write unlock; no GPS used in Performance Hub).
2. **No lock-in, one price:** One-time Google Play purchase (~€11.99 incl. VAT in France; €9.99 before VAT), unlimited VINs, zero subscriptions or credits, 100% offline with any good open Bluetooth ELM327 adapter (`vLinker MC+`, `vGate iCar Pro 2S`).
3. **Zero-tracking static site:** Plain HTML, CSS, and minimal progressive JS served by GitHub Pages with no cookies, no analytics, and no third-party requests on page load.

## Operating Context

Visitors arrive from search engines, AI assistants (`llms.txt`, structured JSON-LD), forum/Reddit discussions, creator videos, or by scanning the QR code on a printed or messaged VAG Scope PDF report while standing next to a used car. Pages must load fast over weak mobile connections at roadside viewings or garages, work in English (`/`), French (`/fr/`), and German (`/de/`), and keep `Google Play` as the unmistakable primary call to action while offering a quiet secondary path (`Become a tester`) beneath it for Android car owners who want to help validate real vehicles.

## Capabilities and Constraints

- Static HTML, CSS (`assets/site.css`), and minimal `defer` JS (`assets/site.js`, `assets/models.js`), built by zero-dependency `node tools/build.mjs` (`--check`, `--audit`) and deployed from `main` on GitHub Pages.
- French and German pages (`fr/`, `de/`) are generated from `i18n/{fr,de}.json`; never hand-edit generated outputs.
- Zero cookies, zero analytics, zero third-party fonts or network requests on page load. External outbound links (Google Play, Tally tester form `https://tally.so/r/6DjJ6k`, affiliate adapter shops with `rel="sponsored"` and visible tags) open only on explicit user click and are disclosed plainly in the footer.
- Never publish personal email addresses, drafts, bundled third-party pack data, or coding how-to recipes in this public repository; commit with the GitHub noreply author only.
- Mileage, VIN, health-check, and virtual-dyno copy must remain strictly indicative (never promising "genuine mileage" or authenticity).
- Never use em dashes or en dashes anywhere; use plain hyphens, colons, parentheses, or separate sentences.

## Brand Commitments

- Publisher: **mtmagicapps** (`DS ECOM`, French SASU, SIREN `884 924 333`). App name: **VAG Scope**.
- Never name denied third-party diagnostic products or vendors in any public file (enforced by SHA-256 hash checks in `tools/build.mjs`).
- Non-affiliation notice required: independent product, not affiliated with Volkswagen AG, Audi AG, SEAT, S.A., or ŠKODA AUTO a.s.

## Evidence on Hand

- Real-car validation (2010 Audi RS6 C6 TP 2.0 + Android Auto with `vLinker MC+`, UDS field logs), real WebP app screenshots (`assets/img/`), 100 model records (`vag-scope/models.json`), 13 published EN/FR guides (`../vagscope_growth/content/guides/`), 4 verified `.vsp` procedures and 2 presets (`../vagscope_growth/content/procedures/`), and 24 CC0/MIT-attributed open fault-code entries (`../vagscope_growth/content/faults/`).
- No customer testimonials, review counts, press quotes, or sales figures exist; never fabricate them.

## Product Principles

1. **Direct answer first, limits included:** State what works and what does not in the first paragraph so buyers never pay under false expectations.
2. **Evidence over claims:** Explain which ECUs store mileage or VINs and why agreement is a clue rather than a certificate.
3. **One clear primary action:** Buying VAG Scope on Google Play leads; secondary actions (such as applying to become an Android car tester) stay visually subordinate so they never look like a free bypass or confuse buyers.
4. **Zero surveillance by construction:** No cookies, trackers, or third-party page requests; any external form or shop link is opt-in and disclosed.

## Accessibility & Inclusion

WCAG AA contrast on both light (`#f3f9f8`) and deep-teal (`#0b3f4b`) surfaces, keyboard-visible `:focus-visible` outlines, skip link, semantic landmarks and single `<h1>` hierarchy, `prefers-reduced-motion` support, responsive layouts from `375 px` to `1440 px` with zero horizontal overflow, and full parity across English, French, and German.
