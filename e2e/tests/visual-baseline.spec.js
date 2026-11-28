/**
 * Guard 4 — Atlas visual baselines.
 *
 * The one guard that police the OUTPUT of appearance rather than the inputs.
 * Guards 1/2/3/5/6 all check what a developer typed; they cannot tell you that
 * a longer Arabic string overflowed a `.btn`, or that `.chip` moved. This can,
 * because it looks at the rendered page.
 *
 * 14 routes x 2 projects (desktop-chrome, mobile-chrome) = 28 committed PNGs.
 * The PNGs ARE the Atlas identity from here on — they are reviewed by eye when
 * they land and whenever they change, and "the baseline moved" is a conversation
 * about design, not a snapshot to be blindly re-accepted.
 *
 * Route selection (why these 14 specifically, from the guard spec):
 *   /en/, /ar/properties         full button vocabulary + search chips
 *   property detail, both        longest labels in both scripts; Arabic
 *     locales                   Noto Naskh at --f-display is the highest-risk
 *                                case for `.btn` overflow, and it can only be
 *                                caught rendered
 *   /en/map                      SVG chrome, including the #fff/var(--paper)
 *                                ternary at DemoSvgMap.tsx:300
 *   /en/contact, /ar/contact     .field (46px, font-size 16px to stop iOS zoom)
 *                                and the .err error states
 *   /en/admin, /ar/admin         badge treatments in PropertyBits.tsx
 *   html[dir=rtl] everywhere     including select.field's RTL override
 *
 * Deliberately EXCLUDED: /en/saved, /en/saved-searches, /en/compare. They are
 * localStorage-gated and render empty on a cold baseline run, so a screenshot
 * of them is a screenshot of nothing. Add them later with seeded storage.
 */
import { test, expect } from '@playwright/test';

const routes = [
  '/en/',
  '/en/properties',
  '/ar/properties',
  '/en/properties/skyline-one-penthouse',
  '/ar/properties/skyline-one-penthouse',
  '/en/map',
  '/en/contact',
  '/ar/contact',
  '/en/faq',
  '/ar/faq',
  '/en/admin',
  '/ar/admin',
  '/en/account',
  '/en/login',
];

for (const p of routes) {
  test(`${p} renders identically`, async ({ page }) => {
    await page.goto(p, { waitUntil: 'domcontentloaded' });

    // networkidle alone is not sufficient on this site. Atlas mounts GSAP +
    // ScrollTrigger and an R3F canvas, and a screenshot taken before the
    // webfonts land is a screenshot of fallback metrics — Fraunces vs the
    // default serif is a whole different page in Arabic. document.fonts.ready
    // must be awaited as a promise; returning it from page.evaluate() without
    // resolving it serialises to {} and resolves immediately, which is the
    // classic way this line becomes a no-op that nobody notices for months.
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await page.waitForLoadState('networkidle');

    // The scroll sweep positions the page. It is not reveal coverage, and it
    // does not need to be.
    //
    // Reveal.tsx is a plain IntersectionObserver (threshold 0.2) that
    // disconnects on first intersect. Stepping one viewport at a time does not
    // satisfy it for every section, so on /en/ 13 of 20 .reveal elements are
    // still opacity 0 after the sweep on Desktop Chrome, and 20 of 20 on Pixel
    // 7. That is measured, not estimated — across all 14 routes on both
    // devices, /en/ is the only route with any .reveal element at all, and on
    // it 0 of 20 overlap the compared band.
    //
    // toHaveScreenshot here has no fullPage option, so it is a viewport capture
    // (Playwright's default; there is no other mode to fall back to). The band
    // is the first 720px desktop and 839px Pixel 7 of the document, which is
    // 1.8% of /en/'s 39,938px and 2.1% of the mobile page. Every other route
    // here has no .reveal elements, so the question only exists for /en/ — and
    // there the answer is that none of them fall inside the band, so a section
    // the sweep could not reach cannot appear in the diff. A future route with
    // a .reveal inside its first viewport would make that a real gap; that is a
    // coverage question to answer per route, not something a page-wide sweep
    // fixes.
    //
    // app/globals.css:83 sets `html { scroll-behavior: smooth }`. Playwright's
    // screenshot capture freezes CSS *animations* but not smooth scrolling, so a
    // `scrollTo(0, 0)` issued after the sweep is still animating when the shutter
    // fires. Both attempts then land on a different offset — the diff is a whole
    // -page translation of identical size on every try, which reads as "the page
    // changed" rather than "I never waited for it to stop moving". Kill the
    // behaviour before positioning, then wait for the scroll position to actually
    // settle instead of assuming a fixed delay did it.
    await page.evaluate(() => {
      document.documentElement.style.scrollBehavior = "auto";
      document.body.style.scrollBehavior = "auto";
    });
    await page.evaluate(async () => {
      const step = window.innerHeight;
      for (let y = 0; y < document.body.scrollHeight; y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForFunction(() => window.scrollY === 0);
    await page.waitForTimeout(400);

    await expect(page).toHaveScreenshot(`${p}/baseline.png`, {
      maxDiffPixelRatio: 0.002,
    });
  });
}