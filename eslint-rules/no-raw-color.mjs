/**
 * Atlas token guard — no NEW raw colour literal in Atlas chrome.
 *
 * Why a custom ESLint rule and not a script: this repo ships `lint` as a hard CI
 * step and has no test runner and no build-time hook, so a rule is the only way
 * to attach colour policing to tooling that already exists. Spec is in
 * 00-visual-guards.md §1, which lives OUTSIDE this repo (../research/plans/)
 * and is therefore not viewable by a contributor browsing the tree — ask for it.
 *
 * Scope is every string and template literal in a registered file — NOT just JSX
 * attributes. That widening is deliberate: `LightStudy.tsx:75` holds its whole
 * daylight ramp in a `const` template literal that never touches JSX, and
 * Appendix B requires it be flagged on day one. An attribute-scoped rule saw
 * 22 of the tree's 33 hexes and was green while doing so.
 *
 * ONE exemption, and it is structural:
 *   the `v("--token", "#fallback")` family, which reads a CSS custom property
 *   and only paints the hex when that property resolves to "" (as it does
 *   during SSR, before the stylesheet is in scope). Removing the fallback
 *   would leave HeroScene's 3D scene with no colour on first paint.
 *
 * There is deliberately NO exemption for `#fff` / `#000`. An earlier version
 * had one, reasoning that they are structural neutrals rather than palette
 * members. That was backwards: `DemoSvgMap.tsx:300` is `fill={hot ? "#fff" :
 * "var(--paper)"}` and is the only `#fff` in the entire tree, so the exemption
 * didn't describe a class of real cases — it described exactly one site, and
 * that site is one of the two Appendix B requires to fail on day one. The
 * exemption existed solely to suppress a spec-mandated failure, which is the
 * failure mode this whole guard is here to prevent. If a genuine `#000`
 * shadow case ever appears, baseline it with a justification rather than
 * pre-authorising it on a guess.
 *
 * The exemption has a test in eslint-rules/no-raw-color.test.mjs. An exemption
 * with no test is a blind spot waiting to be discovered the hard way.
 *
 * `app/globals.css` is excluded by the registration glob and is not parsed by
 * ESLint at all, so the token block is untouched by construction.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Where the Atlas tokens live, read from Guard 3's manifest.
 *
 * This rule tells contributors "look in app/globals.css for the token", and the
 * line numbers in that sentence have to be right or the advice is worse than
 * none. The manifest is the file that has to keep those boundaries accurate
 * anyway (its whole job is detecting when they move), so reading them from here
 * removes the second copy that would drift.
 *
 * If the manifest is missing or unreadable the rule still runs — it just falls
 * back to naming the file without line numbers, because an unreadable manifest
 * must not become a lint crash.
 */
function tokenRegionLabels() {
  const empty = {
    tokens: "app/globals.css (see eslint-rules/globals-css-regions.json for ranges)",
    errRegion: ".err",
    errRange: "192-193",
  };
  try {
    const manifest = JSON.parse(readFileSync(path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "eslint-rules", "globals-css-regions.json"), "utf8"));
    const light = manifest.regions?.["tokens-light"];
    const dark = manifest.regions?.["tokens-dark"];
    const err = manifest.regions?.err;
    if (!light || !dark || !err) return empty;
    const tokens = `app/globals.css:${light.start}-${light.end} (and the dark twins at :${dark.start}-${dark.end})`;
    // The manifest's label is prose ("`.err` and its dark-theme variant"), and
    // this slot is inside backticks in the message — so it needs the selector,
    // not the sentence. Take the first `.selector` token if there is one.
    const selector = err.label.match(/^\.[A-Za-z0-9_-]+/);
    return { tokens, errRegion: selector ? selector[0] : ".err", errRange: `${err.start}-${err.end}` };
  } catch {
    return empty;
  }
}

const TOKEN_REGION_LABELS = tokenRegionLabels();

// Unanchored: Atlas writes colour inside Tailwind arbitrary values, so the hex
// is almost never the whole string. `text-[#b3321f]` is the canonical site here.
const HEX = /#[0-9a-fA-F]{3,8}\b/g;
const BASELINE_PATH = path.join(process.cwd(), "eslint-rules", "color-baseline.json");

let baselineCache;

function loadBaseline() {
  if (baselineCache) return baselineCache;

  let raw;
  try {
    raw = readFileSync(BASELINE_PATH, "utf8");
  } catch {
    // A missing baseline is a configuration error, not a silent pass: every hit
    // below is then reported, which fails the build loudly instead of quietly.
    return { entries: new Set(), error: "color-baseline.json is missing — the guard has no grandfather list" };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { entries: new Set(), error: `color-baseline.json is not valid JSON: ${err.message}` };
  }

  const { _generated, _reviewBy } = parsed;
  const entries = new Set(Array.isArray(parsed.entries) ? parsed.entries : []);

  let error;
  if (parsed._retired) {
    error = `color-baseline.json is marked retired (${parsed._retired}) and must be replaced, not extended`;
  } else if (_reviewBy) {
    const due = new Date(`${_reviewBy}T00:00:00Z`);
    if (Number.isNaN(due.getTime())) {
      error = `color-baseline.json has an unparseable _reviewBy date (${_reviewBy})`;
    } else if (due.getTime() < Date.now()) {
      // A baseline that can rot quietly is worse than no baseline: it stops
      // being a promise and becomes a permanent exception.
      error = `color-baseline.json expired on ${_reviewBy} (generated ${_generated ?? "unknown"}). Review every entry, then bump _reviewBy.`;
    }
  }

  return { entries, error };
}

function repoRelative(absolute) {
  const rel = path.relative(process.cwd(), absolute);
  return rel.split(path.sep).join("/");
}

/**
 * Is this hex the *fallback* argument of a CSS-variable read?
 *
 * `v("--surface", "#f7f4ec")` — the helper's contract is "use the token, and if
 * the browser gives me nothing, use this instead". That is a guard against an
 * absent token, not the colour of Atlas chrome, so the token guard has no
 * business flagging it. Matched on structure, not on the helper's name, because
 * the helper is a local inside a closure (see HeroScene.tsx) and names change.
 *
 * Note the direction: the hex is the SECOND argument. Checking "is this literal
 * the first argument" would exempt the token name and flag the fallback, which
 * is exactly backwards and passes silently — the test in
 * no-raw-color.test.mjs is what catches it.
 */
function isCssVarFallback(node) {
  if (!node) return false;
  const parent = node.parent;
  if (!parent || parent.type !== "CallExpression") return false;

  const [first, ...rest] = parent.arguments;
  if (!rest.includes(node)) return false;
  if (!first) return false;

  const firstIsVarName =
    (first.type === "Literal" && typeof first.value === "string" && first.value.startsWith("--")) ||
    (first.type === "TemplateLiteral" &&
      first.quasis.length === 1 &&
      (first.quasis[0].value.cooked ?? "").startsWith("--"));

  return firstIsVarName;
}

/** Hexes are reported against the line the literal starts on, so a multi-line
 * template literal attributes every hex inside it to its opening line. */
function literalLine(node) {
  return node.loc?.start.line;
}

const noRawColorRule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "disallow new raw colour hex literals in Atlas chrome; grandfathered sites live in eslint-rules/color-baseline.json",
    },
    schema: [],
    messages: {
      expiredBaseline: "{{ reason }}",
      brokenBaseline: "{{ reason }}",
      // The line ranges are read from the Guard 3 manifest rather than typed
      // here. The token blocks are the thing that guard freezes, so it is the
      // one file that knows where they are; duplicating the numbers in this
      // message is how a pointer ends up naming lines that are no longer tokens.
      rawColor: "Raw colour {{ value }} at {{ location }} is not an Atlas token. Atlas colours are custom properties in {{ tokens }}; `{{ errRegion }}` already exists at globals.css:{{ errRange }} and `#b3321f` is that class's value verbatim. Either use the token, or — if this is a new grandfathered site — add it to eslint-rules/color-baseline.json with a one-line justification in the PR.",
    },
  },

  create(context) {
    const check = (node, value) => {
      if (typeof value !== "string") return;

      const rel = repoRelative(context.filename);
      const { entries } = loadBaseline();
      const line = literalLine(node);

      for (const match of value.matchAll(HEX)) {
        const hex = match[0];
        const key = `${rel}:${line}:${hex}`;

        if (entries.has(key)) continue;
        if (isCssVarFallback(node)) continue;

        context.report({
          node,
          messageId: "rawColor",
          data: {
            value: hex,
            location: `${rel}:${line}`,
            ...TOKEN_REGION_LABELS,
          },
        });
      }
    };

    return {
      "Program:exit"(node) {
        const { error } = loadBaseline();
        if (!error) return;
        // Malformed JSON, an expired review date and a retired marker all land
        // here, so the guard cannot pass silently on a baseline nobody has seen.
        const messageId = error.includes("missing") || error.includes("JSON") ? "brokenBaseline" : "expiredBaseline";
        context.report({ node, messageId, data: { reason: error } });
      },

      Literal(node) {
        check(node, node.value);
      },

      TemplateElement(node) {
        // A hex written inside a template literal, which is how gradients and
        // multi-line style strings are built here.
        check(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};

export default noRawColorRule;