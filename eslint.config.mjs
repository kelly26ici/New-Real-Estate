import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import noRawColor from "./eslint-rules/no-raw-color.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  // Flat config does not read .gitignore, so every gitignored path that holds
  // lintable source has to be named here. The Playwright report lives in
  // e2e/playwright-report/ — ignored by e2e/.gitignore but not by this config —
  // and it is a generated React viewer (uiMode, defaultSettingsView, sw.bundle,
  // codeMirrorModule) that minifies away component names, so its bundled output
  // reports react-hooks/rules-of-hooks at four-digit line numbers. CI only ever
  // passed because `Lint` (step 34) runs before the tests that write the report
  // (step 66); locally the report survives between runs, so lint was red there.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Playwright report and failure output:
    "e2e/playwright-report/**",
    "e2e/test-results/**",
    "e2e/blob-report/**",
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
