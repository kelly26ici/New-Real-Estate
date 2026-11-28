# Atlas visual guards

Two guards live in this directory. They cover different halves of the same
problem and fail in different directions on purpose.

| Guard | What it watches | Enforced by | Status |
| --- | --- | --- | --- |
| [1](#guard-1--the-atlas-token-guard) | Raw colour hexes entering Atlas chrome | `npm run lint` | `warn` — 7 known sites |
| [3](#guard-3--the-atlas-token-guard) | `app/globals.css` regions: tokens, fonts, the Tailwind bridge, button/field/chip/form vocabulary | `npm run tokens:check` | `error` in CI |

Neither can see the other's failure mode. Guard 1 cannot tell you that
`h-[847px]` breaks the grid; Guard 3 cannot tell you a raw hex appeared in a
component. Guards 2 (arbitrary Tailwind values), 4 (screenshot baselines), 5
(i18n parity) and 6 (third-party surface) are the rest of that surface — see
`research/plans/00-visual-guards.md`, which lives OUTSIDE this repo at
`../research/plans/` — ask for it.

---

# Guard 1 — the Atlas token guard

**Status: `warn`, not `error`, until Guard 4 (screenshot baselines) lands.**
Currently reports 7 live warnings on every PR and exits 0. Flip it to `error`
in the PR that tokenises `DemoSvgMap.tsx:300` and `LightStudy.tsx:75`, once the
Guard 4 PNGs have been reviewed green. See "Why warn" below.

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
ESLint at all, so the token block at `globals.css:8-28` is untouched by
construction. (Guard 1's earlier text said 8-26, which stopped before the
block's closing brace; Guard 3's manifest now owns this number.)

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
`h-[847px]` breaks the Atlas grid, that a raw hex matches a token exactly but
disagrees semantically, or that a colour moved at all. Those need Guards 2-6 in
the guard spec.

## Why warn, when the spec says error

The spec prescribes `"error"` and also warns that "a guard that fails on day one
is worse than useless here — it trains the team to ignore `npm run lint`, and the
other five guards ride on the same lint step." Those two instructions collide
right now, because two sites can't be fixed yet: tokenising `DemoSvgMap.tsx:300`
and `LightStudy.tsx:75` changes what those components render, and Guard 4 — the
only thing that would catch a wrong substitution — doesn't exist yet.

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

## Its message reads Guard 3's ranges

The "look in `app/globals.css` for the token" sentence cannot hardcode line
numbers — that's a second copy of a fact that moves. It reads them from the Guard
3 manifest below, and falls back to naming the file when the manifest can't be
read.

---

# Guard 3 — the Atlas token guard

`app/globals.css` is the file that decides what Atlas looks like. Two token
blocks, the font stack in both scripts, the Tailwind colour bridge, and the
button/field/chip/form-error vocabulary all live in the first 200 lines. Nothing
else in this repo can silently change the palette, the border radius, the
button height or the Arabic typography — so this guard hashes those blocks and
refuses to let them drift unnoticed.

It answers one question in CI: **has an identity-bearing block of `globals.css`
changed since the digest was last committed?** It answers it by *naming the
region*, because "globals.css changed" is not actionable — it sends a reviewer
to read a 200-line diff to find the one line that matters, and after a few of
those they stop reading.

## Run it

```bash
npm run tokens:check          # what CI runs — exits 1 on any failure
node eslint-rules/check-regions.mjs --verbose   # also prints each region's first line
npm run tokens:rehash         # regenerate the digests after a LEGITIMATE change
```

## The files

| File | What it is |
| --- | --- |
| `globals-css-regions.json` | The manifest. Region names, line ranges, start anchors, `next` boundaries, and why each region is frozen. |
| `globals-css-regions.sha256` | The committed digests. Generated — never hand-edit. |
| `check-regions.mjs` | Verifies the file against the digests. This is the CI gate. |
| `rehash-regions.mjs` | Regenerates the digests. Refuses to write when a boundary has drifted. |

## Why regions, not a whole-file hash

Atlas is expected to grow: new component classes get appended to the bottom of
`globals.css`. A digest over all 283 lines would turn every append into a failing
CI run that a reviewer has to hand-verify — and within a week people would stop
believing the guard means anything.

Hashing only the frozen regions gives the two outcomes that are actually true:
an append passes silently (nothing identity-bearing moved), and a token edit
fails naming the region (that one deserves a review).

Motion is deliberately excluded. `.reveal`, `.draw`, `@keyframes draw`,
`.img-hover`, `.theme-fade`, `.nightfall`, `.contour` and `.marquee` are the most
commonly edited blocks in this file — GSAP and ScrollTrigger tuning — and
freezing them would generate constant friction for no identity benefit. Add them
if drift actually shows up.

## Why ranges have two boundaries

A line-range manifest rots quietly. Insert one line above `btn` and the manifest
still says 154-168, but that text is now the *previous* block. So each region
records what its first line must start with.

The start check alone was not enough, and this is the part worth knowing. An
insertion above a region drags the *end* boundary down too: `btn` extends to
include `.btn-sm`'s opening line, `btn-sm` extends to `.icon-btn {`, and every
digest stays internally consistent. The guard goes green, and the three regions
everyone believes are frozen are protecting different code than they name. A
check that protects the wrong thing is worse than no check, because it produces
confidence instead of protection.

So each region also declares what the line *after* it opens (`next`). Both
`check-regions.mjs` and `rehash-regions.mjs` verify it, and a mismatch is
reported as a boundary failure — naming the region, which boundary moved, and
what the line actually contains.

## The three legitimate routes

1. **Append a new component class below line 279.** No digest change, no label.
2. **Add a NEW token.** Run `npm run tokens:rehash` and commit the digest bump
   in the same PR. CI fails on a stale digest, so a rehash cannot be skipped —
   a PR that adds a token and forgets this command is red, and the reviewer sees
   the missing bump as a signal rather than having to notice the CSS change
   themselves.
3. **Change an EXISTING token value.** This is a design change, not a refactor.
   The PR must be labelled `atlas-token-change` and must update the Guard 4
   screenshot baselines, because the rendered site has changed.

Anything else: revert it.

## Known limits

- `verifiedLines` is a sanity check, not a guarantee. A pure append cannot change
  a region digest, but it does change the count, and the note exists so nobody
  assumes silence means "nothing happened".
- Ranges are re-verified by eye when they are edited. Both scripts report drift,
  but neither can tell you the *correct* number — that still takes a human
  looking at the file.
- Known arbitrary values are deliberately still in place. The seven baselined
  `#b3321f` sites sit in `components/` (listed in `color-baseline.json`), and
  two lines in `globals.css` use the same colour literally because `.err` is
  their source. Tokenising them is a separate change, and it must not silently
  move the `.err` colour this guard freezes.