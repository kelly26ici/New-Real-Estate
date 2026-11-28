# Guard 1 — the Atlas token guard

A custom ESLint rule that fails `npm run lint` on any new raw colour hex in
Atlas chrome. No new hex, no new token work, no silent colour drift.

## Why it is a lint rule

`package.json` ships `dev, build, start, lint, typecheck` — nothing else. There
is no test runner and no build-time hook, but `lint` is a hard CI step. A custom
rule is therefore the only way to get colours policed by tooling that already
exists.

## What it covers

Every string and template literal in `app/**/*.tsx` and `components/**/*.tsx`.
`app/globals.css` is excluded by the registration glob and is not parsed by
ESLint at all, so the token block at `globals.css:8-26` is untouched by
construction.

Scope is *all* literals, not just JSX attributes, and that widening is not
cosmetic. `components/property/LightStudy.tsx:75` holds its entire daylight ramp
in a `const` template literal that never touches JSX; an attribute-scoped rule
saw 22 of the tree's 33 hexes and was green while doing it. `research/plans/00-visual-guards.md`
Appendix B requires that file be flagged on day one, so the narrow version did
not meet the spec it was written from.

## The two exemptions, named

**Structural neutrals** — `#fff`, `#ffffff`, `#000`, `#000000`. Not Atlas
palette members; they are what SVG markers, blend-mode cursors and
`color: #000` resets are built on. Exempt in `components/atlas/DemoSvgMap.tsx:300`.
Rationale: tokenising them would mean inventing `--on-accent` and
`--neutral-ink` for two values that carry no brand meaning.

**CSS-variable fallbacks** — `v("--token", "#fallback")`. `HeroScene.tsx:58`
reads `getComputedStyle(document.documentElement).getPropertyValue("--surface")`
and passes a hex for when that returns `""`, which it does during SSR before the
stylesheet is in scope. Removing the fallback would paint a raw 3D scene with no
colour on first paint. This is a guard against an *absent token*, not the colour
of Atlas chrome, so the token guard has no business in it.

Both exemptions are pinned by `no-raw-color.test.mjs`. An exemption with no test
is a blind spot waiting to be found the expensive way.

## On baselines

`color-baseline.json` holds grandfathered `file:line:value` entries with a
`_generated` date and a `_reviewBy` six months out. Three failure modes are
handled, all of which are different from "a new hex appeared":

- **Expired** — the rule errors naming the review date, so a baseline cannot
  rot quietly into permanence.
- **Malformed or missing** — reported as a broken baseline rather than treated
  as an empty allow-list.
- **Stale entry** — a baselined hex that moved to a new line no longer matches
  its key, so the guard re-flags it instead of passing forever.

`node eslint-rules/check-baseline.mjs` audits both directions. It reports in
three buckets — baselined, exempt by design, will fail CI — because "on disk
but not baselined" is two different problems, and an auditor that conflates
them gets ignored exactly the way a guard that never fires does.

## Where the enforcement stops

This is a *token* guard, not an identity guard. It cannot tell you that a
`h-[847px]` breaks the Atlas grid, that a raw hex matches a token exactly but
disagrees semantically, or that a colour moved at all. Those need
`research/plans/00-visual-guards.md` Guards 2-6 (arbitrary values, the
`globals.css` structural hash, screenshot baselines, i18n parity).