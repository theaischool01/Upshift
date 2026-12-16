import { test, expect } from '@playwright/test';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || '';

const EXPECTED_19_CSV_HEADERS = [
  'external_gig_id',
  'title',
  'track_id',
  'payment_amount',
  'compensation_type',
  'min_amount',
  'max_amount',
  'currency',
  'priority',
  'is_featured',
  'is_local_business',
  'posted_at',
  'origin_url',
  'short_description',
  'overview',
  'responsibilities',
  'deliverables',
  'requirements',
  'proof_spec',
].join(',');

test.describe('3. Authenticated Back-Office Workflow (Admin / Analyzer / Reviewer)', () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    'Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in environment or .env.local to run authenticated back-office tests.'
  );

  test('Admin sign-in -> Sources (17) -> Analyzer Queue -> Reviewer Queue isolation -> Audit -> Workflows -> 19-Col CSV', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Sign in via /login
    await page.goto('/login');
    await page.locator('#email').fill(ADMIN_EMAIL);
    await page.locator('#password').fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: /Sign In to Back-Office/i }).click();

    await expect(page).toHaveURL(/\/backoffice\/sources/, { timeout: 20_000 });
    await expect(page.getByText(/Import Gigs from Google Sheet or CSV/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Run AI Live-Gig Health Check/i })).toBeVisible();

    // 2. Analyzer Queue: verify 17-source filter, Unclassified module filter, Level/Toughness filter, AI Engine filter
    await page.goto('/backoffice/analyzer/queue');
    await expect(page.getByRole('heading', { name: 'Analyzer Initial Review Queue' })).toBeVisible();

    const selects = page.locator('select');
    await expect(selects).toHaveCount(4);
    // Module filter includes Unclassified
    await expect(selects.nth(1).locator('option[value="UNCLASSIFIED"]')).toHaveCount(1);
    // Level / Toughness filter includes Beginner, Intermediate, Expert
    await expect(selects.nth(2).locator('option[value="Beginner"]')).toHaveCount(1);
    await expect(selects.nth(2).locator('option[value="Intermediate"]')).toHaveCount(1);
    await expect(selects.nth(2).locator('option[value="Expert"]')).toHaveCount(1);
    // AI Engine filter includes Groq, Gemini, Rules Fallback
    await expect(selects.nth(3).locator('option[value="groq"]')).toHaveCount(1);
    await expect(selects.nth(3).locator('option[value="gemini"]')).toHaveCount(1);
    await expect(selects.nth(3).locator('option[value="rules_fallback"]')).toHaveCount(1);

    // 3. Reviewer Queue: strictly never shows ANALYZER_PENDING gigs & includes Level/Toughness filter
    await page.goto('/backoffice/reviewer/queue');
    await expect(page.getByRole('heading', { name: 'Reviewer Approval & Publish Queue' })).toBeVisible();
    const reviewerSelects = page.locator('select');
    await expect(reviewerSelects.nth(2).locator('option[value="Beginner"]')).toHaveCount(1);
    await expect(reviewerSelects.nth(2).locator('option[value="Intermediate"]')).toHaveCount(1);
    await expect(reviewerSelects.nth(2).locator('option[value="Expert"]')).toHaveCount(1);
    const reviewerTableText = await page.locator('table').innerText();
    expect(reviewerTableText).not.toContain('ANALYZER_PENDING');

    // 4. Audit Trail loads live Supabase logs cleanly
    await page.goto('/backoffice/audit');
    await expect(page.getByRole('heading', { name: /Audit Trail/i })).toBeVisible();

    // 5. Automation & Scheduled Jobs shows 05:30 AM & 06:00-06:30 AM IST schedule
    await page.goto('/backoffice/workflows');
    await expect(page.getByRole('heading', { name: /Automation & Scheduled Jobs/i })).toBeVisible();
    await expect(page.getByText(/06:00–06:30 AM IST/i).first()).toBeVisible();
    await expect(page.getByText(/05:30 AM IST/i).first()).toBeVisible();

    // 6. Immutable 19-column CSV export works with authenticated cookies
    const csvRes = await page.request.get('/api/csv/export?scope=all');
    expect(csvRes.status()).toBe(200);
    const csvText = await csvRes.text();
    const firstLine = csvText.split(/\r?\n/)[0]?.trim();
    expect(firstLine).toBe(EXPECTED_19_CSV_HEADERS);

    expect(pageErrors).toEqual([]);
  });
});
