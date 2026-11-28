/**
 * Baseline auditor — what does the tree hold, and what does the baseline say?
 *
 * Two reasons to report in buckets rather than one flat list: a hex the guard
 * WILL flag and a hex it exempts by design (`v("--token", "#fallback")`) are
 * different problems, and collapsing them once made this tool report 11 urgent
 * failures when only 6 were real. An auditor that cries wolf gets ignored the
 * same way a guard that never fires does.
 *
 * There is no `#fff`/`#000` exemption here. An earlier version had one and it
 * existed only to hide `DemoSvgMap.tsx:300`, which the spec requires be
 * flagged. This file MUST stay in step with no-raw-color.mjs or the two
 * disagree about what will fail CI.
 *
 * Run with `node eslint-rules/check-baseline.mjs`. Not wired into lint: it is a
 * deliberate, human-run audit step, reviewed as a diff in the PR that touches
 * the baseline.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const baseline = JSON.parse(readFileSync(path.join(ROOT, "eslint-rules", "color-baseline.json"), "utf8"));
const entries = new Set(baseline.entries ?? []);

/** True when this source position is a `v("--token", "#fallback")` fallback. */
function isVarFallback(source, rel, line) {
  const text = source.split(/\r?\n/)[line - 1] ?? "";
  // Structural match, same reasoning as the rule: the first argument starts
  // with `--`, so the call is a token read rather than a colour literal.
  return /\b[a-zA-Z_$][\w$]*\(\s*[`"']--/.test(text);
}

/**
 * Enumerate the two trees Guard 1 is registered on, by walking the filesystem.
 *
 * Deliberately NOT `git ls-files`: passing globs to git applies git's own
 * per-pattern ignore filtering, which silently dropped `app/global-error.tsx`
 * and the root-level `app/*.tsx` files — precisely the sites most of the
 * baseline consists of. A filesystem walk cannot lose them, and it also sees
 * untracked files, which is what we want: a new file with a raw hex must fail
 * the audit before it is ever committed.
 */
function enumerate() {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".next" || entry.name === ".git") continue;
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (entry.name.endsWith(".tsx")) found.push(rel);
    }
  };
  walk("app");
  walk("components");
  return found.sort();
}

const files = enumerate();

if (files.length === 0) {
  console.error("file enumeration returned nothing — refusing to report an empty baseline as clean");
  process.exitCode = 1;
}

const hits = [];

for (const rel of files) {
  const source = readFileSync(path.join(ROOT, rel), "utf8");
  source.split(/\r?\n/).forEach((line, i) => {
    const lineNo = i + 1;
    for (const m of line.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
      hits.push({ key: `${rel}:${lineNo}:${m[0]}`, hex: m[0], line, lineNo, source });
    }
  });
}

const willFail = hits.filter((h) => !entries.has(h.key) && !isVarFallback(h.source, h.key, h.lineNo));
const exemptByDesign = hits.filter((h) => !entries.has(h.key) && isVarFallback(h.source, h.key, h.lineNo));
const baselined = hits.filter((h) => entries.has(h.key));
const stale = [...entries].filter((k) => !hits.some((h) => h.key === k)).sort();

console.log(`baseline entries:       ${entries.size}`);
console.log(`hexes on disk:          ${hits.length}`);
console.log(`  baselined:            ${baselined.length}`);
console.log(`  exempt by design:     ${exemptByDesign.length}`);
console.log(`  WILL FAIL CI:         ${willFail.length}`);
console.log("");

if (willFail.length) {
  console.log(`WILL FAIL CI (${willFail.length}) — real violations of the token guard:`);
  for (const h of willFail) console.log(`  ! ${h.key}`);
  console.log("");
}
if (exemptByDesign.length) {
  console.log(`EXEMPT BY DESIGN (${exemptByDesign.length}) — CSS-variable fallback reads, not violations:`);
  for (const h of exemptByDesign) console.log(`  ~ ${h.key}`);
  console.log("");
}
if (stale.length) {
  console.log(`BASELINED BUT GONE (${stale.length}) — dead entries to prune:`);
  for (const k of stale) console.log(`  - ${k}`);
  console.log("");
}

if (willFail.length || stale.length) process.exitCode = 1;
else console.log("Baseline matches the tree exactly (exemptions are informational).");