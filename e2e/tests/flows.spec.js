import { test, expect } from '@playwright/test';

// Real user flows. Everything runs against bundled demo data, so results are deterministic.
const PROPERTY = '/en/properties/skyline-one-penthouse'; // sample listing with 4 photos

// The results counter in the listings toolbar, e.g. "29 properties".
const resultsStatus = (page) => page.getByRole('status').filter({ hasText: /\d+ propert/ });
const countOf = async (page) => Number((await resultsStatus(page).innerText()).match(/\d+/)[0]);

/**
 * Wait for the first-visit intro to stop covering the page.
 *
 * On a route that sets html[data-intro="1"] the intro overlay is fixed at
 * z-index 300 with pointer-events auto, so the header underneath is not
 * clickable until the overlay is gone. globals.css hides it with a 5.5s
 * keyframe that needs no JS, and only the intro's own useEffect removes the
 * attribute — so the element's computed display is the observable that
 * resolves in every case: "none" means the overlay is not covering the page,
 * whether it never ran or has finished. The default .preloader rule is
 * display:none, so any route that does not fire the intro resolves at once.
 */
const waitForIntro = (page) =>
  page.waitForFunction(
    () => {
      const el = document.querySelector('.preloader');
      return !el || getComputedStyle(el).display === 'none';
    },
    null,
    { timeout: 15_000 },
  );

test.describe('Listings search', () => {
  test.skip(({ isMobile }) => isMobile, 'Uses the desktop filter sidebar');

  test('type filter updates results and URL, Clear all resets', async ({ page, request }) => {
    await page.goto('/en/properties');
    await expect(resultsStatus(page)).toBeVisible();
    const all = await countOf(page);

    const api = await (await request.get('/api/properties?type=penthouse&pageSize=1')).json();
    expect(api.total).toBeGreaterThan(0);
    expect(api.total).toBeLessThan(all);

    const filters = page.getByRole('complementary', { name: 'Filters' });
    const chip = filters.getByRole('button', { name: 'Penthouse', exact: true });
    await chip.click();
    await expect(page).toHaveURL(/[?&]type=penthouse\b/);
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(resultsStatus(page)).toHaveText(`${api.total} properties`);

    // Active-filter chip is shown and the search survives a reload (state lives in the URL).
    // Clearing after the reload is a regression test: it used to leave the filtered results on screen.
    await expect(page.getByRole('button', { name: 'Clear: Penthouse' })).toBeVisible();
    await page.reload();
    await expect(resultsStatus(page)).toHaveText(`${api.total} properties`);

    await filters.getByRole('button', { name: 'Clear all' }).click();
    await expect(page).not.toHaveURL(/type=/);
    await expect(resultsStatus(page)).toHaveText(`${all} properties`);
  });

  test('sorting by price is reflected in the URL and the order', async ({ page }) => {
    await page.goto('/en/properties');
    await page.getByRole('combobox').filter({ hasText: 'Price' }).first().selectOption('price-asc');
    await expect(page).toHaveURL(/[?&]sort=price-asc\b/);

    const api = await (await page.request.get('/api/properties?sort=price-asc&pageSize=1')).json();
    const cheapest = api.items[0].title.en;
    await expect(page.locator('main a[href*="/en/properties/"]').filter({ hasText: cheapest }).first()).toBeVisible();
  });

  test('a search with no matches shows the empty state', async ({ page }) => {
    await page.goto('/en/properties?q=zzzz-no-such-place');
    await expect(resultsStatus(page)).toHaveText('0 properties');
    await expect(page.getByText('No properties match', { exact: false })).toBeVisible();
  });
});

test.describe('Property detail', () => {
  test('photo viewer opens, navigates with keyboard and closes with Escape', async ({ page }) => {
    await page.goto(PROPERTY);
    await page.getByRole('button', { name: 'Open photo 1 in full screen' }).click();

    const viewer = page.getByRole('dialog', { name: 'Photo viewer' });
    await expect(viewer).toBeVisible();
    await expect(viewer.getByText('1 / 4')).toBeVisible();

    await page.keyboard.press('ArrowRight');
    await expect(viewer.getByText('2 / 4')).toBeVisible();
    await page.keyboard.press('End');
    await expect(viewer.getByText('4 / 4')).toBeVisible();
    await page.keyboard.press('ArrowRight'); // wraps around
    await expect(viewer.getByText('1 / 4')).toBeVisible();

    await viewer.getByRole('button', { name: 'Next photo' }).click();
    await expect(viewer.getByText('2 / 4')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
  });

  test('photo viewer close button works', async ({ page }) => {
    await page.goto(PROPERTY);
    await page.getByRole('button', { name: 'Open photo 2 in full screen' }).click();
    const viewer = page.getByRole('dialog', { name: 'Photo viewer' });
    await expect(viewer.getByText('2 / 4')).toBeVisible();
    await viewer.getByRole('button', { name: 'Close viewer' }).click();
    await expect(viewer).toBeHidden();
  });
});

test.describe('Compare', () => {
  test('add from a listing, see it in the tray and studio, then remove', async ({ page }) => {
    await page.goto(PROPERTY);
    const toggle = page.getByRole('button', { name: 'Compare', exact: true }).first();
    await toggle.click();
    await expect(page.getByRole('button', { name: 'In comparison' }).first()).toHaveAttribute('aria-pressed', 'true');

    const tray = page.getByRole('region', { name: 'Compare properties' });
    await expect(tray).toContainText('1 of 3 selected');

    await tray.getByRole('link', { name: 'Open comparison' }).click();
    await expect(page).toHaveURL(/\/en\/compare$/);
    await expect(page.locator('main')).toContainText('Skyline One Penthouse');

    await page.getByRole('button', { name: 'Clear comparison' }).first().click();
    await expect(tray).toBeHidden();
    await expect(page.getByText('Nothing to compare yet')).toBeVisible();
  });
});

test.describe('Contact form', () => {
  test('shows validation errors, then succeeds with valid input', async ({ page }) => {
    await page.goto('/en/contact');
    const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Send request' }) });
    await form.getByRole('button', { name: 'Send request' }).click();

    const name = form.getByLabel('Full name');
    const email = form.getByLabel('Email', { exact: true });
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(form.getByText('This field is required.')).toHaveCount(3); // name, email, message
    await expect(form.getByText('Please confirm to continue.')).toBeVisible();
    await expect(page.getByText('Request recorded (demo)')).toHaveCount(0);

    await name.fill('QA Tester');
    await email.fill('not-an-email');
    await form.getByRole('button', { name: 'Send request' }).click();
    await expect(form.getByText('Enter a valid email address.')).toBeVisible();

    await email.fill('qa@example.com');
    await form.getByLabel('Message').fill('Automated end-to-end test — please ignore.');
    await form.getByRole('checkbox').check();
    await form.getByRole('button', { name: 'Send request' }).click();
    await expect(page.getByText('Request recorded (demo)')).toBeVisible();
  });
});

test.describe('Language switch', () => {
  test('EN → AR keeps the page and flips to RTL', async ({ page, isMobile }) => {
    await page.goto('/en/contact');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    if (isMobile) await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name: /Language: العربية/ }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/ar\/contact$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });
});

test.describe('Concierge', () => {
  // The survivor of a rewrite: the concierge used to be a `role="dialog"`
  // drawer, and is now a `<aside role="complementary">` slide-over
  // (`ConciergeSidebar.tsx`). Selectors here are roles and accessible names
  // from the component, not class names or structure — `.err` in particular
  // never existed in either generation, so that assertion could only ever
  // have passed vacuously.

  /** Open the sidebar and return it. The header trigger carries only
   *  `aria-label={t.common.conciergeOpen}` ("Ask Atlas") and no text. */
  const openConcierge = async (page) => {
    await page.getByRole('button', { name: 'Ask Atlas' }).click();
    const sidebar = page.getByRole('complementary', { name: 'Concierge' });
    await expect(sidebar).toBeVisible();
    return sidebar;
  };

  test('opens from the header, names the page it is answering about, and answers from the catalogue', async ({ page }) => {
    await page.goto('/en/properties');
    await waitForIntro(page);

    const sidebar = await openConcierge(page);

    // Page context: the header chip is `routeLabel(pathname, t)`, the same
    // function the answerer's context is built from — so a mismatch here is a
    // second source of truth drifting, not a cosmetic bug.
    await expect(sidebar.getByText('All listings', { exact: true })).toBeVisible();

    // The composer input has a placeholder, not a label: `getByLabel` would
    // match the header trigger instead (both read "Ask Atlas" once the
    // question is streaming). Role + scoping is the only unnamed way in.
    const ask = sidebar.getByRole('textbox');
    await ask.fill('show me villas with a pool');
    // "Ask", not "Send" — scoped to the sidebar, because the header trigger is
    // also reachable while the question is streaming.
    await sidebar.getByRole('button', { name: 'Ask' }).click();

    // The answer is grounded in real catalogue rows, so a listing the answer
    // names must exist on the site.
    await expect(sidebar.getByText(/matches from the catalogue/)).toBeVisible({ timeout: 15_000 });
    await expect(sidebar.getByRole('link').filter({ hasText: /.+/ }).first()).toBeVisible();
  });

  test('the cards reach the listing, and the compare control reaches the compare tray', async ({ page }) => {
    await page.goto('/en/properties');
    await waitForIntro(page);
    const sidebar = await openConcierge(page);

    await sidebar.getByRole('textbox').fill('a villa with a pool');
    await sidebar.getByRole('button', { name: 'Ask' }).click();
    const card = sidebar.locator('article').first();
    await expect(card).toBeVisible({ timeout: 15_000 });

    // `pin_to_compare`: the same `CompareButton` every listing card uses, over
    // the same store with the same cap of 3. A click here must reach the tray,
    // which only works if the concierge card's id is the catalogue row's id.
    await card.getByRole('button', { name: 'Compare' }).first().click();
    await expect(card.getByRole('button', { name: 'In comparison' }).first()).toHaveAttribute('aria-pressed', 'true');
    const tray = page.getByRole('region', { name: 'Compare properties' });
    await expect(tray).toContainText('1 of 3 selected');

    // Following the card navigates to the listing it names.
    await card.getByRole('link').first().click();
    await expect(page).toHaveURL(/\/en\/properties\/[^/]+$/);
  });

  test('the understood filters arrive as a link the listings page can read', async ({ page }) => {
    await page.goto('/en/properties');
    await waitForIntro(page);
    const sidebar = await openConcierge(page);

    await sidebar.getByRole('textbox').fill('a villa with a pool');
    await sidebar.getByRole('button', { name: 'Ask' }).click();
    await expect(sidebar.getByText(/matches from the catalogue/)).toBeVisible({ timeout: 15_000 });

    // `apply_filters`: `t.common.conciergeApplyFilters`, rendered by
    // `ConciergeFilters` as a link whose href is `serializeQuery(answer.query)`
    // — the same vocabulary the listings page reads with `parseQuery`.
    const apply = sidebar.getByRole('link', { name: 'See these listings' });
    await expect(apply).toBeVisible();
    const href = await apply.getAttribute('href');
    expect(href).toMatch(/[?&]type=villa\b/);
    expect(href).toMatch(/[?&]amenities=pool\b/);

    // And the destination honours it: the filter is applied, not just carried.
    await apply.click();
    await expect(page).toHaveURL(/type=villa/);
    await expect(page).toHaveURL(/amenities=pool/);
    await expect(page.getByRole('button', { name: 'Clear: Villa' }).first()).toBeVisible();
  });

  test('Escape closes the sidebar', async ({ page }) => {
    await page.goto('/en/properties');
    const sidebar = await openConcierge(page);
    await page.keyboard.press('Escape');
    await expect(sidebar).toBeHidden();
  });
});

test.describe('Not found', () => {
  test('unknown top-level route returns HTTP 404 with noindex', async ({ page }) => {
    const res = await page.goto('/en/this-page-does-not-exist');
    expect(res.status()).toBe(404);
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
  });

  // A slug no one has requested before, so this really is the first request for it
  // (the response must not be a streamed 200 that only later turns into a 404).
  const freshSlug = (info) => `no-such-listing-${info.project.name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  test('unknown property returns HTTP 404 on the first request and offers a way back', async ({ page }, info) => {
    const res = await page.goto(`/en/properties/${freshSlug(info)}`);
    expect(res.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'This property is not in the atlas' })).toBeVisible();
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
    await page.getByRole('link', { name: /Back to/i }).first().click();
    await expect(page).toHaveURL(/\/en\/properties$/);
  });

  test('every detail route returns 404 for an unknown slug on the first request; known slugs stay 200', async ({ request }, info) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
    for (const section of ['properties', 'neighborhoods', 'developments', 'agents', 'journal']) {
      for (const lang of ['en', 'ar']) {
        const res = await request.get(`/${lang}/${section}/${freshSlug(info)}`, { maxRedirects: 0 });
        expect(res.status(), `/${lang}/${section}/<unknown>`).toBe(404);
      }
      const known = urls.find((u) => u.startsWith(`/en/${section}/`));
      expect(known, `sitemap lists a ${section} detail page`).toBeTruthy();
      const ok = await request.get(known, { maxRedirects: 0 });
      expect(ok.status(), known).toBe(200);
    }
  });
});
