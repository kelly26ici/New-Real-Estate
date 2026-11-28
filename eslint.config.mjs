import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import noRawColor from "./eslint-rules/no-raw-color.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  // Guard 1 — Atlas token guard. Grandfathered sites live in
  // eslint-rules/color-baseline.json as exact `file:line:value` entries with a
  // six-month review deadline, so the baseline cannot rot quietly.
  // Spec: ../research/plans/00-visual-guards.md §1 — OUTSIDE this repo, so a
  // contributor browsing the tree cannot click through to it. Ask for it.
  {
    files: ["app/**/*.tsx", "components/**/*.tsx"],
    plugins: { atlas: { rules: { "no-raw-color": noRawColor } } },
    rules: { "atlas/no-raw-color": "error" },
  },
]);

export default eslintConfig;
