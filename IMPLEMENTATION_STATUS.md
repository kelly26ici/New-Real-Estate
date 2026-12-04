# ATLAS ESTATES — implementation status

Demo brand on a fictional city ("Meridian Bay"). All listings, agents, prices and neighborhood scores are **sample data**.
Next.js 16.4.3 (App Router, Cache Components, Turbopack), React 19.3, Tailwind v4, GSAP + ScrollTrigger, framer-motion, React Three Fiber.

## Completed
- **Design system**: CSS-variable tokens, light "architectural paper" theme and a separately art-directed dark theme; persisted + system-aware toggle with a pre-paint script (no flash) and a "nightfall" colour/light transition.
- **i18n**: `/en` (LTR) and `/ar` (RTL) route trees, proxy redirect for locale-less URLs, typed dictionaries (Arabic must have the same keys as English), logical CSS utilities, mirrored directional icons, locale-aware number/currency/area/date formatting, bilingual data fields.
- **Data layer**: typed `lib/api/*` services, shared query parse/serialize/filter (`lib/search.ts`), shared validators, Route Handlers (`/api/properties`, `/api/properties/[id]`, `/api/locations`, `/api/neighborhoods`, `/api/agents`, `/api/developments`, `/api/inquiries`, `/api/viewing-requests`, `/api/valuation-requests`, `/api/leads/*`), `DATA_SOURCE=remote` proxy path, `.env.example`, `docs/BACKEND_INTEGRATION.md`.
- **Catalog**: 29 properties (villas, houses, townhouses, apartments, penthouses, land, rentals, off-plan/under-construction), 8 neighborhoods, 6 agents, 4 developments, 6 articles; generated *illustrative* floor plans (`demo: true`).
- **Homepage**: 20 sections A–T — GSAP-pinned hero with R3F procedural building (lazy, desktop + motion only, SVG fallback elsewhere, skip button), blueprint→photograph, building perspective, contour reveals, gallery parallax, nightfall theme.
- **Listings** (`/properties`, `/buy`, `/rent`): URL-synchronised filters (all hit the API), chips, sort, grid/list/map, load-more, saved searches, empty/loading/error states, mobile full-screen filter modal.
- **Atlas Explorer** (`/map`): illustrative SVG map behind a provider-agnostic `MapView` (zoom/pan/pinch/keyboard, clustering, fly-to), synchronized marker ⇄ list ⇄ preview, mobile map/list toggle + bottom sheet.
- **Property detail** (`/properties/[slug]`): hero composition, gallery + fullscreen lightbox (keyboard/swipe, RTL-aware), floor-plan viewer (floors, rooms, highlight, zoom/pan/pinch/keyboard, demo labelling), actions (save/compare/share/copy/brochure/viewing/contact/info), conditional storytelling sections, sticky mobile bar.
- **Compare** (≤3, persisted, differences highlighted), **Saved properties**, **Saved searches**, **Mortgage calculator** (+ unit-checked maths, formula & disclaimer).
- **Forms**: viewing, agent/contact/details, seller/landlord, valuation — validation (client + server), loading, success/error; success text states the submission is simulated.
- **Pages**: neighborhoods (+detail), developments (+detail), agents (+profile), about, journal (+article), sell, landlords, valuation, contact, FAQ, privacy, terms, login, account, admin, 404, route error, global error. Sitemap + robots, per-page metadata/OG.
- **Auth**: password and passkey (WebAuthn) register / sign-in / session / refresh / logout routes under `/api/auth`, backed by `ai/auth/` (password hashing, token issuing, session store) and covered by `tests/test_auth_*.py`. Login and account are wired to them.
- **Operator console** (`/workspace`): lead pipeline board, command palette and activity feed that read and write the same server.
- **Admin** (`/admin`): reads the real catalogue API; edits stay in memory behind an unsecured banner — there is no write endpoint, so nothing an operator types is persisted.

## Validation results (this session)
| Check | Result |
| --- | --- |
| `next build` (production) | ✅ passes; all routes prerender for en + ar |
| `tsc --noEmit` | ✅ no errors |
| `eslint .` | ✅ no errors |
| Route smoke test (`next start`) | ✅ every primary route × 2 locales returns 200; unknown path → 404 |
| API filters (purpose/beds/sort/type/amenities/price/q/page, Arabic text query) | ✅ return expected totals |
| API validation (422 with field keys) and simulated submission (201, `simulated:true`) | ✅ |
| Image optimizer on a remote photo | ✅ 200 image/jpeg |
| Mortgage maths (800k @ 6 %, 25 y ⇒ 5 154.41 / mo; 0 % rate; empty loan) | ✅ |
| Visual check (headless Chrome): home (desktop), map explorer (desktop + 500 px), detail page (390 px EN/AR + desktop RTL), compare empty state | ✅ after two layout fixes found during this pass (CSS layer order, map sizing) |

## Not tested / known limitations (be honest)
- **No TypeScript test suite** for the app (Playwright E2E covers flows in `e2e/`); the `ai/` backend has 164 passing `pytest` tests. No real-device testing. 320/360/430/768/1024/1920 px widths were **not** individually inspected; only ~390, 500 and 1440 px.
- **Dark theme** was not visually reviewed (the headless run did not switch themes); token-based so it should apply, but unverified.
- **Interactions not exercised in a browser**: scroll-driven hero/architecture scenes and the R3F canvas, lightbox swipe/keyboard, floor-plan pan/zoom, compare/favourite flows, form submit UX, reduced-motion behaviour, hero skip button. They compile and lint but were not driven.
- No Lighthouse / bundle-size audit; heavy scenes are lazy-loaded but not measured.
- **Map**: illustrative demo map only (clearly labelled). No real provider (Mapbox/MapLibre) is wired; `lat/lng` fields exist in types for it.
- **Photos** are remote Unsplash images (demo); property gallery images are not unique per property in the rental/apartment records (a few interiors are reused). Newly added URLs in the admin demo show placeholders (host not allow-listed).
- **Global 404** for non-locale paths is handled by the proxy redirect; `not-found.tsx` shows English with an Arabic line (not fully locale-aware).
- Newsletter form is disabled. Password and passkey authentication is real and covered by endpoint tests; the admin console has **no** authentication and **no** write endpoint — its edits are in-memory only. Favourites/compare/saved searches live in `localStorage` only (per-device).
- The Floor-plan tab in the gallery and the "Floor plans" section mount separate viewer instances.
- ~~First request for an unknown detail slug streamed with HTTP 200~~ — fixed: the five `[slug]` detail routes export `ensureStatic = "navigation"`, so unknown slugs return 404 on the first request (E2E: `flows.spec.js` › Not found).
- ~~React hydration error #418 on the home page of a local production build~~ — fixed. Root cause: `Intl.NumberFormat` compact currency with only `maximumFractionDigits` resolves a different minimum fraction digits in Node 22 (`$500.0K`) than in current Chromium/Vercel's Node (`$500K`); the price-step `<option>`s in the home search differed between server and client. `formatMoney` now sets `minimumFractionDigits: 0` and `formatDate` a fixed `timeZone: "UTC"` (E2E: `hydration.spec.js`).

## Remaining work for production
The `ai/` backend covers auth, sessions and the lead pipeline; what remains for production is **authorization and audit on the routes that still accept any caller** (notably the admin console, which has no write endpoint and no gate), real map provider, real photography and floor-plan assets, legal review of privacy/terms, manual screen-reader pass (automated E2E flows + axe scan now exist in `e2e/`), performance budgeting, analytics/consent. See `docs/BACKEND_INTEGRATION.md`.

## Update — creative pass (motion layer + cinematic sections)
- Added: first-visit preloader, scroll ruler, ring cursor, magnetic buttons, 3D-tilt cards, heading reveals, stats band, coordinate marquee.
- Homepage sections I–S rebuilt: pinned horizontal film strip (Collection), construction "progress towers" (Spaces taking shape), dusk skyline with elevator panel (Above the city), day→dusk wash (Slower living), receipt-style calculator, overlapping contact sheet, cursor-follow five-way navigator.
- Property detail rebuilt: kinetic hero, sticky section index, interactive light study (day-cycle slider), count-up ledger, per-chapter editorial layouts, filmstrip gallery, monthly-cost section, walking-radius rings, cleaner floor plans (walls, door swings, labels that never overlap).
- Validation this pass (real Chrome via DevTools protocol, production build): found and fixed a runtime crash (GSAP `onUpdate` referencing a `const` before init in the film strip) and mobile horizontal overflow (implicit grid columns). Re-audited document width at 320/360/390/430/768 px on 20+ routes in EN and AR: no horizontal overflow, no console errors on the checked pages. Screenshots reviewed at 1440 px and 390 px.
- Also checked after this pass: dark theme (home + AR detail), reduced-motion fallbacks (desktop + mobile). Found and fixed stale ScrollTrigger measurements (pins started late/blank) by re-measuring after layout settles (components/fx/FxRoot.tsx).
- Still not tested: touch gestures on a real device, Lighthouse, screen-reader pass.

## Update — performance pass
Measured with a CDP-driven Chrome (mobile viewport, 4× CPU throttle, ~1.6 Mbps / 150 ms) against the production build. Numbers on this dev machine are very noisy (same page LCP ranged 2–10 s between runs), so only structural wins were kept:
- Fonts: 312 KB → ~65 KB on English pages (Arabic fonts no longer preloaded on EN, Fraunces limited to weight 400). Arabic fonts still load on demand on /ar.
- Listings (/properties, /buy, /rent): first 12 results are server-rendered into the HTML and seed the client state (no API round-trip for the default view); CLS 0.07 → 0.
- Client dictionary: only core namespaces ship on every page; home / property / admin / journal / agents routes add theirs via `DictScope` (e.g. privacy HTML 157 → 111 KB). All 62 route×language combinations smoke-tested for console errors.
- Removed backdrop-blur on the sticky header / mobile action bar and the blur filter on heading reveals (paint cost); homepage client sections now read one shared catalog via context.
- ScrollTrigger pins are re-measured after layout settles.
Still open: real Lighthouse on a clean machine (not run), main-thread work on very long pages (home ≈ 43 000 px, ~950 KB HTML before gzip), AVIF encoding cost of first image requests on a cold server.
