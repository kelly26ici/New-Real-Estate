/**
 * The default suite: a local production build.
 *
 * `npm test`, `npx playwright test`, and CI's `build-and-test` job all land
 * here, and all of them are talking about the code in this checkout — so they
 * should all be pointed at the build that checkout produces. Anything that
 * genuinely targets a deployment uses playwright.config.live.js.
 *
 * Why Guard 4 is localhost-pinned and does NOT follow BASE_URL: a baseline is
 * a picture of one origin. These PNGs were recorded from `npm run build && npm
 * start` on this machine, so a screenshot can only be compared against a
 * production build on this machine. If this config followed BASE_URL, then any
 * stray export — a developer testing a redirect, a CI job with the variable set
 * globally — would aim Guard 4 at a different deployment. The result is 28
 * diffs that all mean "you changed servers", each indistinguishable from "the
 * Atlas identity changed", and the guard every other guard defers to loses its
 * reputation in one afternoon. Inheriting the origin is what made that
 * possible; pinning it here makes it unreachable.
 *
 * Why there are two configs instead of one config with a flag: a flag lives in
 * the workflow YAML, one edit away from being dropped or mis-quoted, and a
 * mis-quoted `--grep-invert 'renders identically'` does not fail — it selects
 * zero tests and the job goes green. That is the worst possible failure mode
 * for a filter that is load-bearing. Removing the decision from the invocation
 * entirely is the fix; splitting the file is how.
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  // Playwright owns the server's lifetime. A server started by a workflow step
  // dies when that step ends on GitHub Actions: the runner terminates the job's
  // descendants, regardless of Start-Process -NoNewWindow or any other start
  // mechanism. Measured on run 46177040591 — the server was serving at
  // 18:43:31 and 558 requests had already failed with ERR_CONNECTION_REFUSED by
  // 18:44:02. Verified locally that -NoNewWindow survives a shell exit, so the
  // kill is the runner's job object, not the console.
  //
  // Handing the server to the test process removes the boundary entirely: it
  // starts before the first test, is waited on, and is killed when the suite
  // ends. There is no step in between to have its descendants reaped.
  webServer: {
    // npm resolves `next` from the repo root's node_modules, so cwd points at
    // the app, not at e2e/ where this config file lives.
    command: 'npm start',
    cwd: '..',
    port: 3000,
    stdout: 'pipe',
    stderr: 'pipe',
    // Locally: reuse a server you already have on 3000. In CI: never — a reused
    // server is one you did not build from this checkout, and a screenshot
    // compared against the wrong server reads as "the design changed".
    reuseExistingServer: !process.env.CI,
  },
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Behaviour specs first: they fail fast and read better in a report.
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] }, testIgnore: /visual-baseline/ },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] }, testIgnore: /visual-baseline/ },
    // Guard 4. These names decide the snapshot filenames the 28 committed PNGs
    // were recorded under (`-desktop-chrome-win32.png`), so renaming them
    // renames every baseline and every one fails on the next run. Two projects
    // sharing a name is deliberate: Playwright resolves them per test via
    // testIgnore/testMatch, which is what lets one origin-pinned suite keep the
    // names its baselines were recorded under.
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] }, testMatch: /visual-baseline/ },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] }, testMatch: /visual-baseline/ },
  ],
});
