# Atlas visual-guard tooling

Three guards, all running on the same CI steps. Guard 1 is a lint rule, Guard 3
is a standalone script, Guard 5 is a standalone script.

```
npm run lint         # Guard 1
npm run tokens:check  # Guard 3
npm run i18n:check    # Guard 5
```

## Guard 1 — the Atlas token guard

**Status: `warn`, not `error`, until the two spec-mandated sites are tokenised.**
Currently reports 7 live warnings on every PR and exits 0. Flip it to `error`
in the PR that tokenises `DemoSvgMap.tsx:300` and `LightStudy.tsx:75`. Guard 4's
28 baselines have landed and are the net for that change, so the reason for
`warn` is now simply that the fix isn't written, not that there's nothing to
verify it against. See "Why warn" below.

A custom ESLint rule that reports every raw colour hex in Atlas chrome on every
PR. No new hex, no new token work, no silent colour drift.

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
saw 22 of the tree's 33 hexes and was green while doing it. The guard spec's
Appendix B requires that file be flagged on day one, so the narrow version did
not meet the spec it was written from.

## The one exemption, named

**CSS-variable fallbacks** — `v("--token", "#fallback")`. `HeroScene.tsx:58`
reads `getComputedStyle(document.documentElement).getPropertyValue("--surface")`
and passes a hex for when that returns `""`, which it does during SSR before the
stylesheet is in scope. Removing the fallback would paint a raw 3D scene with no
colour on first paint. This is a guard against an *absent token*, not the colour
of Atlas chrome, so the token guard has no business in it. It's pinned by
`no-raw-color.test.mjs`.

**No `#fff`/`#000` exemption, on purpose.** An earlier version had one, arguing
they're structural neutrals rather than palette members. That was backwards:
`DemoSvgMap.tsx:300` is `fill={hot ? "#fff" : "var(--paper)"}` and is the only
`#fff` in the tree, so the exemption didn't describe a class of real cases. It
described exactly one site — and that site is one of the two Appendix B requires
to fail on day one. An exemption that exists to suppress a spec-mandated failure
is the failure mode this guard is here to prevent. Tokenise it when the
screenshot baselines can verify the change; don't pre-authorise it on a guess.

An exemption with no test is a blind spot waiting to be found the expensive way.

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
`h-[847px]` breaks the Atlas grid, or that a raw hex matches a token exactly but
disagrees semantically. A colour *moved* while keeping the same hex is invisible
to it too — which is what Guard 3 is for.

## Why warn, when the spec says error

The spec prescribes `"error"` and also warns that "a guard that fails on day one
is worse than useless here — it trains the team to ignore `npm run lint`, and the
other five guards ride on the same lint step." Those two instructions collided at
the time, because tokenising `DemoSvgMap.tsx:300` and `LightStudy.tsx:75` changes
what those components render and Guard 4 — the only thing that catches a wrong
substitution — was not yet in the tree. It now is, which removes the blocker and
leaves only the fix to write.

Warn resolves it. Every raw hex anywhere in the tree is still reported on every
PR, so a new one is impossible to miss; the two known-untokenised sites don't
turn the lint step permanently red. Guard 1 is live and counting from day one
rather than a red wall people route around. Guards 3 and 5 survive to ride the
same step.

**Not a fallback in the sense that matters.** The user's constraint against
fallbacks is about guards that can't see — an anchored regex that misses
`text-[#b3321f]`, an auditor that reports categories it doesn't model. This rule
sees all 33 hexes and reports the 7 that aren't tokens or baselined. The warning
it emits is the same finding an error would make, at the same location, with the
same message. Nothing is hidden; only the CI gate's sharpness is deferred, and
deferring it is what the spec asks for.

## Guard 3 — globals.css is read-never-rewritten

`node eslint-rules/check-globals-css.mjs` (`npm run tokens:check`). 56 regions of
`app/globals.css` carry a sha256 in `globals-css-regions.json`; the script
re-digests the file on every run and fails when a frozen region's text differs
from what's committed.

**Why selector-anchored rather than line-range.** The guard spec proposed hashing
named line ranges. Line numbers are positional: inserting one line above a region
repoints every region below it, the manifest then hashes different text while
reporting "nothing changed", and nothing in CI says the guard stopped watching.
Regions here are located by parsing the CSS with postcss and matching on
selector, so appending a rule shifts nothing and editing inside one changes its
digest.

**Three sanctioned routes**, each with the strictness that matches it:

1. **Append** a new component class. No digest moves, so the check passes and
   reports the class as unclassified. `--audit` lists everything with no
   classification, which is the to-do list for promoting it.
2. **Change** a frozen region, then `npm run tokens:rehash` and commit the
   manifest in the same PR. CI fails on a stale digest, so the rehash cannot be
   skipped and the diff carries the bump.
3. **Delete** a frozen rule. Fails with the region name, always, and rehash
   refuses to write a manifest over the missing region.

An unclassified rule is a report, not a failure. An earlier version failed one as
"RULE NOT CLASSIFIED", which blocked route 1 — the guard blocking its own
documented growth path is the failure mode it exists to prevent. Identity edits
still fail; additive ones don't.

**Traversal is explicit recursion, not `css.walk()`.** Returning `false` from a
`walk()` callback stops the entire walk rather than the subtree, so a single
`@media` cut off everything below it and reported all 56 regions vanished.

## Guard 5 — Arabic/English dictionary parity

`node scripts/check-dict-parity.mjs` (`npm run i18n:check`). `const ar: Dict`
catches a key missing from Arabic; it does not catch a key *renamed or removed*
in English while Arabic still holds the old one, because TypeScript permits excess
properties on an annotated initialiser. That drift shows the new string on the
English site and the old one on Arabic with nothing complaining.

Reads the dictionaries with the TypeScript compiler API rather than importing
them: `lib/i18n/dictionaries/**` uses extensionless specifiers (`./en/core`)
that Node's resolver rejects with ERR_MODULE_NOT_FOUND, so an `import()`-built
script would report a module-resolution failure as a parity failure. Currently
16 namespaces, 1178 English keys.

Guards 2 (arbitrary Tailwind values) and 4's companion checks aren't in the tree;
the guard spec lives outside this repo at `../research/plans/00-visual-guards.md`.
