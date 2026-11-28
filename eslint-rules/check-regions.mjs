/**
 * Guard 3 — verify app/globals.css frozen regions against the committed digests.
 *
 *   node eslint-rules/check-regions.mjs
 *
 * This is the script CI runs. It answers one question: has any protected region
 * of globals.css changed since the digest was last committed? Answering it well
 * means naming the region, because "globals.css changed" is not actionable — it
 * sends a reviewer to read a 283-line diff to find the one line that matters,
 * and after a few of those they stop reading.
 *
 *   node eslint-rules/check-regions.mjs --verbose
 *
 * additionally prints what each region currently starts with, so a shift can be
 * diagnosed without opening the file.
 *
 * Exit codes: 0 = all regions match. 1 = a digest mismatched, the manifest is
 * unreadable, or a range has drifted off its anchor.
 *
 * The anchor check is the reason this is more than `sha256sum`. A line-range
 * manifest quietly rots: insert one line above `btn` and the manifest still
 * reads 154-168, but that text is now the *previous* block. Without anchors,
 * rehashing after an insert freezes the wrong code and CI stays green forever —
 * the region the team believes is protected is a block nobody named. With them,
 * the guard fails loudly the moment its own premise stops being true.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cssPath = join(here, "..", "app", "globals.css");
const manifestPath = join(here, "globals-css-regions.json");
const digestPath = join(here, "globals-css-regions.sha256");
const verbose = process.argv.includes("--verbose");

const ANCHORS = {
  "tokens-light": ":root {",
  "tokens-dark": ':root[data-theme="dark"] {',
  fonts: ":root {",
  "theme-map": "@theme inline {",
  annot: ".annot {",
  btn: ".btn {",
  "btn-sm": ".btn-sm {",
  "icon-btn": ".icon-btn {",
  field: ".field {",
  err: ".err {",
  chip: ".chip {",
};

function fail(message) {
  console.error(`Guard 3 FAILED — ${message}`);
  process.exit(1);
}

let manifest, digests;
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch (err) {
  fail(`cannot read the region manifest (${err.message}). A missing manifest must not read as "nothing is frozen".`);
}
try {
  digests = JSON.parse(readFileSync(digestPath, "utf8"));
} catch (err) {
  fail(`cannot read the committed digests (${err.message}). Run \`npm run tokens:rehash\` to generate them.`);
}

// Same trailing-newline strip as the rehash script, so the line counts it
// compares mean the same thing: a file ending in a newline would otherwise
// report one more line than `wc -l` and flag this note on every clean run.
const css = readFileSync(cssPath, "utf8").replace(/\r?\n$/, "").split(/\r?\n/);

if (css.length !== manifest._verifiedLines) {
  console.error(
    `Guard 3 — NOTE: ${manifest._file} is ${css.length} lines, manifest was verified at ${manifest._verifiedLines}.`,
  );
  console.error("  A pure append cannot change a region digest, but confirm nothing moved.");
}

const mismatched = [];
const drifted = [];

for (const [name, spec] of Object.entries(manifest.regions)) {
  const { start, end } = spec;
  const expected = digests.regions?.[name];

  if (!expected) {
    fail(`region "${name}" has no committed digest. Run \`npm run tokens:rehash\`.`);
  }

  const firstLine = (css[start - 1] ?? "").trim();
  const anchor = ANCHORS[name];
  if (anchor && !firstLine.startsWith(anchor)) {
    drifted.push({
      name, start, end,
      expectedAnchor: anchor,
      actual: firstLine.slice(0, 72),
      where: "start",
    });
    continue;
  }

  // The end boundary. A region whose `next` line is no longer what the
  // manifest says either absorbed the following block or lost its own last
  // line. Both produce a perfectly consistent digest of the wrong code.
  if (spec.next) {
    const after = (css[end] ?? "").trim();
    if (!after.startsWith(spec.next)) {
      drifted.push({
        name, start, end,
        expectedAnchor: spec.next,
        actual: after.slice(0, 72) || "(blank)",
        where: "end",
      });
      continue;
    }
  }

  const actual = createHash("sha256").update(css.slice(start - 1, end).join("\n"), "utf8").digest("hex");
  if (actual !== expected) mismatched.push(name);

  if (verbose) {
    const status = actual === expected ? "ok  " : "DIFF";
    console.log(`  ${status} ${name.padEnd(13)} ${start}-${String(end).padEnd(3)} ${firstLine.slice(0, 48)}`);
  }
}

if (drifted.length) {
  console.error(`Guard 3 FAILED — ${drifted.length} region boundar${drifted.length === 1 ? "y" : "ies"} no longer match the manifest.`);
  for (const d of drifted) {
    const line = d.where === "end" ? `line ${d.end + 1}` : `line ${d.start}`;
    console.error(`  ${d.name} (${d.start}-${d.end}) ${d.where}: ${line} should start \`${d.expectedAnchor}\`, found \`${d.actual || "(blank)"}\``);
  }
  console.error("");
  console.error("A line was inserted or removed above or inside these ranges. The digest file now");
  console.error("guards a different block than the manifest names, so rehashing here would lock in the");
  console.error("wrong code and CI would pass while the real invariant went unprotected.");
  console.error("");
  console.error("Fix the ranges in eslint-rules/globals-css-regions.json against the current file,");
  console.error("then run `npm run tokens:rehash`.");
  process.exit(1);
}

if (mismatched.length) {
  console.error(`Guard 3 FAILED — ${mismatched.length} frozen region(s) changed: ${mismatched.join(", ")}`);
  console.error("");
  console.error("app/globals.css is read-never-rewritten. Three legitimate routes:");
  console.error("  1. append a new component class below line 279 — needs no digest change (revert anything else)");
  console.error("  2. add a NEW token, then `npm run tokens:rehash`, committed in the same PR");
  console.error("  3. change an EXISTING token value — needs a PR labelled atlas-token-change");
  console.error("     AND an updated Guard 4 screenshot baseline");
  console.error("");
  console.error("Anything else: revert.");
  process.exit(1);
}

console.log(`Guard 3 ok — ${Object.keys(manifest.regions).length} frozen regions unchanged.`);