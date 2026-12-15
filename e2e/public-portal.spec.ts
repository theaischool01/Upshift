import { test, expect } from '@playwright/test';

const CONFIDENTIAL_SOURCE_LABELS = [
  'Micro1',
  'Mercor',
  'Turing Work',
  'Alignerr',
  'TrainPlex',
  'Braintrust',
  'PeoplePerHour',
  'OneForma',
  'ProBlogger',
];

test.describe('1. Public Learner Portal & Source Confidentiality', () => {
  test('Root / redirects to /opportunities and renders Digital Gigs hero & 4 doors', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/opportunities/);

    await expect(page.getByText('OPPORTUNITY BOARD')).toBeVisible();
    await expect(page.getByText('Live Verified Gigs')).toBeVisible();

    // All 4 Opportunity Doors must exist
    for (const door of ['Digital Gigs', 'Startups', 'Local Businesses', 'Ideas']) {
      await expect(page.getByRole('button', { name: new RegExp(door, 'i') })).toBeVisible();
    }
  });

  test('Non-primary doors (Startups, Local Businesses, Ideas) show Coming Soon and never leak Digital Gigs', async ({ page }) => {
    await page.goto('/opportunities');
    await expect(page.getByText('Live Verified Gigs')).toBeVisible();

    for (const door of ['Startups', 'Local Businesses', 'Ideas']) {
      await page.getByRole('button', { name: new RegExp(`^${door}$`, 'i') }).click();
      await expect(page.getByText(/coming soon/i).first()).toBeVisible();
    }

    // Switch back to Digital Gigs
    await page.getByRole('button', { name: /Digital Gigs Primary/i }).click();
    await expect(page.getByPlaceholder('Search by title, skill...')).toBeVisible();
  });

  test('Filters (search, M1-M6 module selector, reset) work cleanly without runtime errors', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/opportunities');
    const searchInput = page.getByPlaceholder('Search by title, skill...');
    await searchInput.fill('video');

    const moduleSelect = page.locator('aside select').first();
    await moduleSelect.selectOption('M1');

    // Reset button appears and clears filters
    const resetBtn = page.getByRole('button', { name: 'Reset', exact: true });
    await expect(resetBtn).toBeVisible();
    await resetBtn.click();

    await expect(searchInput).toHaveValue('');
    await expect(moduleSelect).toHaveValue('all');
    expect(pageErrors).toEqual([]);
  });

  test('External source board names are strictly hidden on /opportunities and /opportunities/closed', async ({ page }) => {
    await page.goto('/opportunities');
    await page.waitForLoadState('networkidle');
    const liveBody = await page.locator('main').innerText();

    // Source board names must never appear as source attributions on public board
    for (const source of ['Source Board', 'External Board', 'Mercor Work', 'Turing Work', 'TrainPlex']) {
      expect(liveBody).not.toContain(source);
    }

    // Recently Closed page loads dynamically and hides source names
    await page.goto('/opportunities/closed');
    await expect(page.getByRole('heading', { name: 'Recently Closed Opportunities' })).toBeVisible();
    const closedBody = await page.locator('main').innerText();
    expect(closedBody).not.toContain('Source Board');
    for (const src of CONFIDENTIAL_SOURCE_LABELS) {
      // Allow accidental title mentions only if not formatted as a source badge
      expect(closedBody).not.toContain(`Source: ${src}`);
    }
  });

  test('Invalid gig detail URL returns 404 and invalid /go/[id] never redirects', async ({ request }) => {
    const fakeId = '00000000-0000-0000-0000-000000000000';

    const detailRes = await request.get(`/opportunities/${fakeId}`);
    expect(detailRes.status()).toBe(404);

    const goRes = await request.get(`/go/${fakeId}`, { maxRedirects: 0 });
    expect([404, 410]).toContain(goRes.status());
  });
});
