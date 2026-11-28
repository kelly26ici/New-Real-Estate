/**
 * Guard 3 — regenerate eslint-rules/globals-css-regions.sha256.
 *
 *   npm run tokens:rehash
 *
 * Run this in the SAME PR as a legitimate token addition, so the diff carries a
 * digest bump. CI fails on a stale digest, which means a rehash cannot be
 * skipped: a PR that adds a token and forgets this command is red, and a
 * reviewer sees the missing bump as a signal rather than having to notice the
 * css change themselves.
 *
 * This script refuses to write a digest when a region boundary has moved off
 * the line the manifest claims. That refusal is the point. Line ranges are the
 * manifest's only link to the file, and a shifted range silently hashes the
 * wrong text: the digest would be internally consistent, CI would go green, and
 * from then on the region everyone believes is protected is a different block
 * entirely. A guard that protects the wrong thing is worse than no guard,
 * because it produces confidence instead of protection.
 *
 * Anchor check: every region starts on a line we can recognise. If a new block
 * was inserted, the first line of a region no longer starts with the selector
 * it should, and this exits 1 instead of writing a digest that matches the
 * wrong code.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cssPath = join(here, "..", "app", "globals.css");
const manifestPath = join(here, "globals-css-regions.json");
const digestPath = join(here, "globals-css-regions.sha256");

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
// A file that ends with a trailing newline splits into a final empty string,
// which makes "line count" disagree with `wc -l` by one. Strip it so
// verifiedLines means the same thing here, in the manifest, and in CI.
const css = readFileSync(cssPath, "utf8").replace(/\r?\n$/, "").split(/\r?\n/);

// Structural anchors: the first line of each region must start with this text.
// Chosen because they are the selector opening the block, so they survive a
// reformat that changes whitespace inside a rule but not one that moves a rule.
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

let shifted = 0;
const regions = {};
const digests = {};

for (const [name, spec] of Object.entries(manifest.regions)) {
  const { start, end, label, next } = spec;

  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
    console.error(`FAIL  region "${name}" has a bad range ${start}-${end}`);
    process.exit(1);
  }
  if (end > css.length) {
    console.error(`FAIL  region "${name}" ends at line ${end} but ${manifest._file} has ${css.length} lines`);
    console.error(`      the manifest was verified against a ${manifest._verifiedLines}-line file`);
    process.exit(1);
  }

  const firstLine = css[start - 1].trim();
  const expectedAnchor = ANCHORS[name];
  if (expectedAnchor && !firstLine.startsWith(expectedAnchor)) {
    shifted++;
    console.error(`SHIFTED  region "${name}" (${start}-${end})`);
    console.error(`        manifest expects line ${start} to start with \`${expectedAnchor}\``);
    console.error(`        but it is: ${firstLine.slice(0, 72) || "(blank)"}`);
    console.error(`        a line was inserted or removed above this region — fix the`);
    console.error(`        manifest ranges BEFORE rehashing, or the digest will protect`);
    console.error(`        the wrong block and CI will pass regardless.`);
    continue;
  }

  // End boundary. `next` names what the line AFTER this region opens, so an
  // insert that swallows one extra line into the region is caught here too.
  // Without it, `btn` silently extends to include `.btn-sm`'s opening line:
  // the digest is perfectly consistent, and the invariant nobody checks.
  if (next) {
    const after = (css[end] ?? "").trim();
    if (!after.startsWith(next)) {
      shifted++;
      console.error(`SHIFTED  region "${name}" (${start}-${end})`);
      console.error(`        manifest says the line AFTER ${end} starts with \`${next}\``);
      console.error(`        but line ${end + 1} is: ${after.slice(0, 72) || "(blank)"}`);
      console.error(`        the region has absorbed the next block (or lost its own last`);
      console.error(`        line) — fix the manifest ranges BEFORE rehashing, or the`);
      console.error(`        digest will protect the wrong block and CI will pass regardless.`);
      continue;
    }
  }

  const text = css.slice(start - 1, end).join("\n");
  digests[name] = createHash("sha256").update(text, "utf8").digest("hex");
  regions[name] = { start, end, label, lines: end - start + 1 };
}

if (shifted) {
  console.error(`\n${shifted} region(s) shifted — no digest written.`);
  console.error("Fix the ranges in globals-css-regions.json, then re-run.");
  process.exit(1);
}

const payload = {
  _about: "Guard 3 region digests. Generated by `npm run tokens:rehash` — do not hand-edit.",
  file: manifest._file,
  verifiedLines: css.length,
  algorithm: "sha256",
  _caution:
    "This file records digests of line ranges, so it is only meaningful while the ranges in globals-css-regions.json still point at the same blocks. The rehash script refuses to write when a range has moved off its anchor.",
  regions: digests,
};

writeFileSync(digestPath, `${JSON.stringify(payload, null, 2)}\n`);

console.log(`regions hashed: ${Object.keys(digests).length}`);
for (const [name, info] of Object.entries(regions)) {
  console.log(`  ${name.padEnd(13)} ${String(info.start).padStart(3)}-${String(info.end).padEnd(3)} ${info.label}`);
}
console.log(`\nwrote ${digestPath}`);
console.log("Commit it in the same PR as the change that made it necessary.");