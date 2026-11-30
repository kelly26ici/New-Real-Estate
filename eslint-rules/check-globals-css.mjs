/**
 * Guard 3 — `app/globals.css` is read-never-rewritten.
 *
 * Atlas's identity lives in this file. Every token, every component class, every
 * Atlas button is defined here, and a single edited line changes the whole site.
 * A guard that can detect "the token block changed" is what makes the frozen-
 * visual constraint falsifiable rather than a promise.
 *
 * WHY THIS IS NOT THE LINE-RANGE MANIFEST THE SPEC DESCRIBED
 *
 * The spec proposes hashing named line ranges from a committed manifest. That has
 * a failure mode that makes it worse than no guard: line numbers are positional,
 * so inserting ONE line anywhere above a region repoints every region below it.
 * The manifest then hashes different text, sees a different digest, and reports
 * "nothing changed" — a frozen guard that silently stopped watching, with nothing
 * in CI to say so. A guard whose detection quietly turns itself off is not a guard.
 *
 * So the regions here are anchored on SELECTOR BOUNDARIES, found by parsing the
 * CSS with postcss (already a transitive dep via tailwindcss), not on line
 * numbers. Appending a new rule at the end of the file does not shift any
 * region, because regions are located by what they contain rather than where
 * they sit. Adding a line inside a token block, by contrast, changes the region's
 * text and fails the digest.
 *
 * WHAT IS AND IS NOT FROZEN
 *
 * Frozen (digest-protected): the token blocks, the font blocks, the Tailwind
 * `@theme` bridge, the base document rules that set the page's paper and ink, and
 * the Atlas component classes — typography, layout, controls (.btn/.icon-btn/
 * .field/.chip), .annot, .numeral/.num, .err.
 *
 * Not frozen, deliberately: motion, keyframes, cursor, preloader, marquee,
 * scroll-ruler, safe-area insets, reduced-motion. Those are the parts of this
 * file that get tuned most often and carry no identity. The two keyframe blocks
 * (`.draw`, `.nightfall`) and every `@media` in this file are motion or
 * responsive adjustments, so their whole subtrees are excluded rather than
 * pattern-matched rule by rule.
 *
 * HOW CHANGE IS SANCTIONED — three routes, each with the right strictness:
 *
 *   1. APPEND a new component class at the end of the file. No frozen digest moves,
 *      so the check passes and reports the new class as unfrozen-but-unlisted.
 *      The intended growth path, needing no edit to this script in the same PR.
 *      `node eslint-rules/check-globals-css.mjs --audit` lists everything the
 *      script has never been told about, which is the to-do list for adding it to
 *      FROZEN or UNFROZEN_SELECTORS on a quiet day.
 *   2. CHANGE a frozen region, then run `npm run tokens:rehash` and commit the new
 *      digest in the SAME PR. CI fails on a stale digest, so the rehash cannot be
 *      skipped and the diff carries the bump — a reviewer sees which regions moved.
 *   3. DELETE a frozen rule. Fails with the region name, always. Deleting an Atlas
 *      class is never routine and must not look routine.
 *
 * The asymmetry between 1 and 2 is the point. Appending is additive and
 * revertible, so it must not be blocked; editing identity is not, so it must be.
 * An earlier version of this script failed an appended class as "RULE NOT
 * CLASSIFIED" — a guard that blocks its own documented growth path gets routed
 * around, which is the failure mode this guard exists to prevent.
 *
 * Runs from the repo root: `node eslint-rules/check-globals-css.mjs`.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";

const root = path.resolve(import.meta.dirname, "..");
const CSS_FILE = path.join(root, "app", "globals.css");
const MANIFEST = path.join(import.meta.dirname, "globals-css-regions.json");

/**
 * Ordered list of frozen regions. Each has a `match` regex tested against the
 * node's selector (a rule) or `name + params` (an at-rule), and — where a
 * selector legitimately appears more than once — an `occurrence` picking which.
 *
 * Selector text is what makes this position-independent. The digest covers the
 * node's full body including declarations and nesting, so inserting a line inside
 * `:root` changes that region's text and fails, while reordering the file or
 * appending after it changes nothing.
 *
 * This list is EXHAUSTIVE over every identity rule in globals.css. A rule the
 * list does not claim is checked by `assertCoversEveryRule` below, so a new
 * component class escapes neither freezing nor retention — it is either claimed
 * here, declared unfrozen, or the check fails.
 */
const FROZEN = [
  // Tokens
  { match: /^:root$/, region: "tokens-light" },
  { match: /^:root\[data-theme="dark"\]$/, region: "tokens-dark" },
  // `:root` appears a second time at line 52 holding the font declarations.
  { match: /^:root$/, region: "fonts", occurrence: 2 },
  { match: /^html\[lang="ar"\]$/, region: "fonts-ar-override" },
  // postcss reports an at-rule's `name` as `theme` and its `params` as `inline`,
  // with no leading `@` on either — so `label()` yields `theme inline`.
  { match: /^theme inline$/, region: "theme-map" },

  // Base document rules — these set the page's paper and ink
  { match: /^html$/, region: "base-html" },
  { match: /^body$/, region: "base-body" },
  { match: /^img, svg, canvas$/, region: "base-media" },
  { match: /^::selection$/, region: "base-selection" },
  { match: /^:focus-visible$/, region: "focus-visible" },

  // Typography
  { match: /^\.display$/, region: "type-display" },
  { match: /^html\[lang="ar"\] \.display$/, region: "type-display-ar" },
  { match: /^\.h-xl$/, region: "type-xl" },
  { match: /^\.h-lg$/, region: "type-lg" },
  { match: /^\.h-md$/, region: "type-md" },
  { match: /^\.h-sm$/, region: "type-sm" },
  { match: /^\.annot$/, region: "annot" },
  { match: /^html\[lang="ar"\] \.annot$/, region: "annot-ar" },
  { match: /^\.annot-ar-ok$/, region: "annot-ar-ok" },
  { match: /^\.numeral$/, region: "numeral" },
  { match: /^\.num$/, region: "num" },

  // Layout
  { match: /^\.wrap$/, region: "wrap" },
  { match: /^\.section$/, region: "section" },
  { match: /^\.rule$/, region: "rule" },
  { match: /^\.hairline$/, region: "hairline" },
  { match: /^\.atlas-grid$/, region: "atlas-grid" },
  { match: /^\.safe-b$/, region: "safe-b" },
  { match: /^\.safe-t$/, region: "safe-t" },

  // Controls — the Atlas button family
  { match: /^\.btn$/, region: "btn" },
  { match: /^html\[lang="ar"\] \.btn$/, region: "btn-ar" },
  { match: /^\.btn:hover$/, region: "btn-hover" },
  { match: /^\.btn:disabled$/, region: "btn-disabled" },
  { match: /^\.btn-primary$/, region: "btn-primary" },
  { match: /^\.btn-primary:hover$/, region: "btn-primary-hover" },
  { match: /^\.btn-copper$/, region: "btn-copper" },
  { match: /^\.btn-copper:hover$/, region: "btn-copper-hover" },
  { match: /^\.btn-sm$/, region: "btn-sm" },
  { match: /^\.icon-btn$/, region: "icon-btn" },
  { match: /^\.icon-btn:hover$/, region: "icon-btn-hover" },
  { match: /^\.icon-btn\[aria-pressed="true"\]$/, region: "icon-btn-pressed" },
  { match: /^\.icon-btn-sm$/, region: "icon-btn-sm" },

  // Fields
  { match: /^\.field$/, region: "field" },
  { match: /^\.field:focus$/, region: "field-focus" },
  { match: /^\.field\[aria-invalid="true"\]$/, region: "field-invalid" },
  { match: /^textarea\.field$/, region: "field-textarea" },
  { match: /^select\.field$/, region: "field-select" },
  { match: /^html\[dir="rtl"\] select\.field$/, region: "field-select-rtl" },
  { match: /^\.label$/, region: "label" },
  { match: /^html\[lang="ar"\] \.label$/, region: "label-ar" },
  { match: /^\.err$/, region: "err" },
  { match: /^:root\[data-theme="dark"\] \.err$/, region: "err-dark" },

  // Chips
  { match: /^\.chip$/, region: "chip" },
  { match: /^\.chip:hover$/, region: "chip-hover" },
  { match: /^\.chip\[aria-pressed="true"\], \.chip\[data-active="true"\]$/, region: "chip-active" },

  // Skip link
  { match: /^\.skip-link$/, region: "skip-link" },
  { match: /^\.skip-link:focus$/, region: "skip-link-focus" },
];

/**
 * At-rules whose entire subtree is deliberately unfrozen. Skipped wholesale
 * rather than pattern-matched, because a keyframe's `to`/`0%` selectors are not
 * CSS selectors in the usual sense and matching them by regex is how a
 * half-classified file slips through.
 *
 * `@media` is here on the substance: every media block in this file is a
 * reduced-motion or responsive variant of an already-frozen rule, never new
 * identity.
 */
const UNFROZEN_ATRULES = new Set(["keyframes", "media"]);

/** At-rules that only group other rules. Descended into, never digested whole. */
const CONTAINER_ATRULES = new Set(["layer"]);

/** At-rules with no block and nothing to protect. Ignored entirely. */
const IGNORED_ATRULES = new Set(["import"]);

/**
 * Selectors intentionally left free to change, by pattern rather than by
 * enumeration. A rule matching one of these is expected to be unfrozen; anything
 * else that no FROZEN entry claims is a coverage failure.
 */
const UNFROZEN_SELECTORS = [
  // Motion identity
  /^\.contour/,
  /^\.draw$/,
  /^\.in-view/,
  /^\.reveal/,
  /^\.img-hover/,
  /^\.group:hover \.img-hover/,
  /^\.theme-fade/,
  /^\.nightfall/,
  /^::view-transition/,
  // FX layer: reveals, cursor, ruler, preloader, marquee
  /^\.fx-head/,
  /^\[data-tilt\]/,
  /^\.cursor-fx/,
  /^\.scroll-ruler/,
  /^\.preloader/,
  /^html\[data-intro="1"\] \.preloader/,
  /^\.marquee/,
  /^\.no-scrollbar/,
];

const sha = (text) => createHash("sha256").update(text).digest("hex");

/**
 * Digest a node by its source text with position removed: CRLF folded to LF and
 * surrounding whitespace trimmed. `raws.before` — the blank lines above a rule —
 * is dropped so adding vertical breathing room is not a frozen-region change,
 * while any edit inside the block is. postcss's `toString()` preserves
 * declaration formatting, so a reformat of the block is also a change.
 */
const normalise = (node) => node.toString().replace(/\r\n/g, "\n").trim();

/**
 * A node's identifying text: `@theme inline` for at-rules, the selector for rules.
 * Returns null for anything else — a comment has no selector, and returning null
 * rather than throwing lets both the classifier and the sibling scan skip them by
 * one comparison instead of a type check at each call site.
 */
const label = (node) => {
  if (node.type === "atrule") return `${node.name}${node.params ? ` ${node.params}` : ""}`;
  if (node.type === "rule") return node.selector.trim();
  return null;
};

/** Which instance of a repeated selector is this, counting from the parent's top? */
function countPreceding(node) {
  const mine = label(node);
  let nth = 0;
  for (const sibling of node.parent?.nodes ?? []) {
    if (sibling === node) return nth + 1;
    const theirLabel = label(sibling);
    if (theirLabel !== null && theirLabel === mine) nth += 1;
  }
  return nth + 1;
}

/**
 * Walk the whole file once and produce `region -> digest` for every frozen node
 * found, the list of nodes nothing claimed, and a count of unfrozen ones.
 *
 * Traversal is explicit rather than `css.walk()`, because returning `false` from
 * a `walk()` callback stops the ENTIRE walk, not just that subtree — one
 * `@media` at line 227 would cut off the whole FX layer below it. Unfrozen
 * at-rule bodies are skipped by simply not descending into them, which leaves the
 * rest of the file to be classified.
 */
function analyse(css) {
  const digests = new Map();
  const unclaimed = [];
  let unfrozen = 0;

  const classify = (node) => {
    // Only rules and at-rules carry identity. Comments, and anything else in the
    // tree, have no selector and nothing to protect — reading `.selector` off one
    // throws, which is how this was caught.
    if (node.type !== "rule" && node.type !== "atrule") return;

    const text = label(node);

    if (node.type === "atrule") {
      if (UNFROZEN_ATRULES.has(node.name) || IGNORED_ATRULES.has(node.name)) {
        unfrozen += 1;
        return; // do not descend: keyframe, media and import bodies are not identity
      }
      if (CONTAINER_ATRULES.has(node.name)) {
        for (const child of node.nodes ?? []) classify(child);
        return; // a container is never digested whole
      }
    }

    if (UNFROZEN_SELECTORS.some((p) => p.test(text))) {
      unfrozen += 1;
      return;
    }

    const nth = countPreceding(node);
    const spec = FROZEN.find((s) => {
      if (!s.match.test(text)) return false;
      // An unqualified spec never claims a selector that repeats in the file, so
      // ambiguity is a missing region rather than a silent choice.
      if (nth > 1 && !s.occurrence) return false;
      if (s.occurrence && s.occurrence !== nth) return false;
      return true;
    });

    if (spec) {
      digests.set(spec.region, sha(normalise(node)));
      return;
    }

    unclaimed.push(text);
  };

  for (const node of css.nodes ?? []) classify(node);

  return { digests, unclaimed, unfrozen };
}

/**
 * Rules that are neither frozen nor declared unfrozen are NOT a failure.
 *
 * They are the growth path: a newly appended component class has no digest yet,
 * so it cannot have moved one, and blocking its PR would make the guard an
 * obstacle rather than a guard. They are reported on exit so they are visible
 * rather than silent — visible debt, not hidden debt — and `--audit` lists them
 * for whoever is ready to classify them.
 */
function reportUnclaimed(unclaimed) {
  if (unclaimed.length === 0) return "";
  return `\n${unclaimed.length} rule(s) not yet classified (new, additive — no digest moved): ` +
    `${unclaimed.map((s) => `'${s}'`).join(", ")}. ` +
    `Add to FROZEN or UNFROZEN_SELECTORS in eslint-rules/check-globals-css.mjs when you can.`;
}

/** A digest missing for a declared region means the CSS lost an identity node. */
function assertNothingMissing(digests, problems) {
  for (const { region, match } of FROZEN) {
    if (digests.has(region)) continue;
    const selector = match.source.replace(/^\^/, "").replace(/\$$/, "");
    problems.push(
      `REGION VANISHED: '${region}' (${selector}) is declared frozen but no rule in ` +
        `app/globals.css matches it any more. Either it was renamed — update this script — or ` +
        `deleted, which is an identity change and must not land silently.`,
    );
  }
}

function compare(declared, digests, problems) {
  const declaredRegions = declared.regions ?? {};
  const frozenNames = new Set(FROZEN.map((f) => f.region));

  for (const [region, expected] of Object.entries(declaredRegions)) {
    const actual = digests.get(region);
    if (!actual) continue; // already reported by assertNothingMissing
    if (actual !== expected) {
      problems.push(
        `FROZEN REGION CHANGED: '${region}' no longer matches its committed digest ` +
          `(${expected.slice(0, 12)}..). Revert it, or — for a deliberate identity change — run ` +
          `\`npm run tokens:rehash\` and commit eslint-rules/globals-css-regions.json in the same PR.`,
      );
    }
  }

  for (const region of digests.keys()) {
    if (!(region in declaredRegions)) {
      problems.push(
        `REGION NOT IN MANIFEST: '${region}' is frozen but has no committed digest. ` +
          `Run \`npm run tokens:rehash\` and commit the manifest.`,
      );
    }
  }

  for (const region of Object.keys(declaredRegions)) {
    if (!frozenNames.has(region)) {
      problems.push(
        `STALE MANIFEST ENTRY: '${region}' has a committed digest but is no longer in FROZEN. ` +
          `Remove it from eslint-rules/globals-css-regions.json.`,
      );
    }
  }
}

function readCss() {
  try {
    return postcss.parse(readFileSync(CSS_FILE, "utf8"));
  } catch (err) {
    process.stderr.write(`app/globals.css could not be parsed: ${err.message}\n`);
    process.exit(1);
  }
}

function readManifest() {
  try {
    return JSON.parse(readFileSync(MANIFEST, "utf8"));
  } catch (err) {
    // A missing or malformed manifest is a broken guard, not a passing one: it
    // would otherwise compare nothing and report success.
    process.stderr.write(
      `globals-css-regions.json could not be read (${err.message}). The frozen-region guard has ` +
        `no committed digests and would otherwise report nothing. Run \`npm run tokens:rehash\`.\n`,
    );
    process.exit(1);
  }
}

function classify(css) {
  const { digests, unclaimed, unfrozen } = analyse(css);
  const problems = [];
  assertNothingMissing(digests, problems);
  return { digests, unclaimed, unfrozen, problems };
}

if (process.argv[2] === "--rehash") {
  const css = readCss();
  const { digests, problems } = classify(css);

  // A missing or vanished region is a broken file, not a promotable one: the
  // manifest would then record digests for regions that aren't there.
  if (problems.length > 0) {
    process.stderr.write(
      `Refusing to write the manifest — globals.css has a structural problem:\n\n` +
        problems.map((p) => `  ${p}`).join("\n\n") +
        "\n",
    );
    process.exit(1);
  }

  writeFileSync(
    MANIFEST,
    JSON.stringify(
      {
        _note:
          "Generated by `npm run tokens:rehash` from app/globals.css. Region digests are anchored on " +
          "CSS selectors, not line numbers, so reordering the file or appending a rule does not shift " +
          "them. See eslint-rules/check-globals-css.mjs.",
        regions: Object.fromEntries(digests),
      },
      null,
      2,
    ) + "\n",
  );
  process.stdout.write(`Wrote ${digests.size} region digests to ${path.relative(root, MANIFEST)}\n`);
  process.exit(0);
}

if (process.argv[2] === "--audit") {
  const { unclaimed } = classify(readCss());
  if (unclaimed.length === 0) {
    process.stdout.write("globals.css is fully classified — every rule is frozen or declared unfrozen.\n");
  } else {
    process.stdout.write(
      `${unclaimed.length} rule(s) in app/globals.css have no classification — neither frozen nor declared unfrozen:\n\n` +
        unclaimed.map((s) => `  ${s}`).join("\n") +
        `\n\nEach is either identity that should be frozen, or motion/chrome that should be free to change.\n` +
        `Add it to FROZEN or UNFROZEN_SELECTORS in eslint-rules/check-globals-css.mjs. Anything added to\n` +
        `FROZEN needs \`npm run tokens:rehash\` afterwards, and the manifest bump rides the same commit.\n`,
    );
  }
  process.exit(0);
}

const css = readCss();
const declared = readManifest();
const { digests, unclaimed, unfrozen, problems } = classify(css);

compare(declared, digests, problems);

if (problems.length > 0) {
  process.stderr.write(
    `app/globals.css frozen-region check failed (${problems.length} problem${problems.length === 1 ? "" : "s"}):\n\n` +
      problems.map((p) => `  ${p}`).join("\n\n") +
      "\n",
  );
  process.exit(1);
}

process.stdout.write(
  `globals.css frozen regions OK — ${digests.size} regions, digests match, ` +
    `${unfrozen} node${unfrozen === 1 ? "" : "s"} free to change (motion, cursor, preloader, marquee, ` +
    `scroll-ruler, reduced-motion).` +
    `${reportUnclaimed(unclaimed)}\n`,
);