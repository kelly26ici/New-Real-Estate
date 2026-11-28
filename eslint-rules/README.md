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
records what its first line must start with (`_whyStartAndEndAnchors` in the
manifest).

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
  `globals.css:186` and `:192` use the same colour literally because `.err` is
  their source. Tokenising them is a separate change, and it must not silently
  move the `.err` colour this guard freezes.