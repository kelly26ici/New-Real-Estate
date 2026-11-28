/**
 * Behaviour tests for the Atlas token guard.
 *
 * A guard with no test is a guard that can silently narrow until it passes.
 * They exist to pin the two exemptions and the widening that made
 * LightStudy.tsx:75 visible; if a future edit stops reporting one of these,
 * one of these assertions fails.
 *
 * Run: node eslint-rules/no-raw-color.test.mjs
 */
import { Linter } from "eslint";
import noRawColor from "./no-raw-color.mjs";

const linter = new Linter({ configType: "flat" });

function run(code) {
  return linter.verify(code, {
    plugins: { atlas: { rules: { "no-raw-color": noRawColor } } },
    rules: { "atlas/no-raw-color": "error" },
    languageOptions: { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
  });
}

const cases = [
  // --- things the guard MUST catch -------------------------------------------
  {
    name: "tailwind arbitrary value (the canonical Atlas form)",
    code: `const a = <span className="text-[#b3321f]" />;`,
    expectError: "#b3321f",
  },
  {
    name: "style object hex",
    code: `const a = <span style={{ color: "#123456" }} />;`,
    expectError: "#123456",
  },
  {
    name: "const-held template literal, never a JSX attribute",
    code: "const t = `linear-gradient(to right, #f2a56b 0%, #1c2a5a 100%)`;",
    expectError: "#f2a56b",
  },
  {
    name: "first argument is a hex, so it is not a var fallback",
    code: `const a = v("#x", "#b3321f");`,
    expectError: "#b3321f",
  },
  {
    name: "a bare hex argument to any function",
    code: `const a = theme("#abcdef");`,
    expectError: "#abcdef",
  },

  // --- things the guard MUST exempt ------------------------------------------
  {
    name: "css-var fallback with a token name (the HeroScene.tsx shape)",
    code: `const a = v("--surface", "#f7f4ec");`,
    expectNoError: true,
  },
  {
    name: "css-var fallback via a template-literal token",
    code: "const a = v(`--copper`, \"#a55a28\");",
    expectNoError: true,
  },
  {
    name: "structural neutral in an svg fill",
    code: `const a = <text fill={hot ? "#fff" : "var(--paper)"} />;`,
    expectNoError: true,
  },
];

let failed = 0;

for (const c of cases) {
  const messages = run(c.code);
  if (c.expectError) {
    const hit = messages.some((m) => m.message.includes(c.expectError));
    if (!hit) {
      failed++;
      console.error(`FAIL  ${c.name}`);
      console.error(`      expected the guard to report ${c.expectError}, it reported nothing`);
    } else {
      console.log(`ok    ${c.name}`);
    }
    continue;
  }
  const unexpected = messages.filter((m) => m.ruleId === "atlas/no-raw-color");
  if (unexpected.length) {
    failed++;
    console.error(`FAIL  ${c.name}`);
    for (const m of unexpected) console.error(`      unexpected: ${m.message}`);
  } else {
    console.log(`ok    ${c.name}`);
  }
}

console.log("");
if (failed) {
  console.error(`${failed} case(s) failed`);
  process.exit(1);
}
console.log(`all ${cases.length} cases passed`);