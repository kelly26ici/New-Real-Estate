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
  //
  // Ships as `warn`, not `error`, until Guard 4 (screenshot baselines) lands.
  // Two sites are currently unbaselined and cannot be fixed without a visual
  // net — DemoSvgMap.tsx:300 (#fff) and LightStudy.tsx:75 (six-stop ramp).
  // An `error` here makes `npm run lint` red on every PR for as long as those
  // two exist, and a permanently red lint step is how a team learns to stop
  // reading lint output — which would take out Guards 3 and 5 as well, since
  // they ride this same step. Warnings still print in CI on every PR, so a new
  // hex anywhere in the tree is visible immediately.
  //
  // Flip to `error` in the follow-up PR that tokenises those two sites, once the
  // Guard 4 PNGs have been reviewed green.
  //
  // Spec: ../research/plans/00-visual-guards.md §1 — OUTSIDE this repo, so a
  // contributor browsing the tree cannot click through to it. Ask for it.
  {
    files: ["app/**/*.tsx", "components/**/*.tsx"],
    plugins: { atlas: { rules: { "no-raw-color": noRawColor } } },
    rules: { "atlas/no-raw-color": "warn" },
  },
]);

export default eslintConfig;
