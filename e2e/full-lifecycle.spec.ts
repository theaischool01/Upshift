import { test, expect } from '@playwright/test';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || '';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || '';
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

async function cleanupSyntheticGig(gigId: string | null) {
  if (!gigId || !SUPABASE_URL || !SUPABASE_ANON_KEY) return;
  const headers = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
  };
  const childTables = [
    'gig_clicks',
    'publication_records',
    'review_records',
    'referral_records',
    'ai_validation_runs',
    'verification_checks',
    'gig_status_history',
  ];
  for (const table of childTables) {
    await fetch(`${SUPABASE_URL}/rest/v1/${table}?gig_id=eq.${encodeURIComponent(gigId)}`, {
      method: 'DELETE',
      headers,
    }).catch(() => {});
  }
  await fetch(`${SUPABASE_URL}/rest/v1/gigs?id=eq.${encodeURIComponent(gigId)}`, {
    method: 'DELETE',
    headers,
  }).catch(() => {});
}

test.describe('4. Complete End-to-End Gig Lifecycle (Ingest -> Dedup -> Edit -> Referral -> Publish -> Live -> Redirect -> Stop -> Closed)', () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    'Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in .env.local to run full lifecycle E2E test.'
  );

  test('Full lifecycle round-trip with zero database pollution', async ({ page }) => {
    test.setTimeout(90_000);
    const runTag = Date.now().toString();
    const externalId = `E2E-PW-${runTag}`;
    const gigTitle = `E2E Playwright Next.js Dashboard Builder ${runTag.slice(-5)}`;
    const originUrl = `https://example.com/upshift-e2e-gig/${runTag}`;
    const referralUrl = `https://example.com/upshift-e2e-apply/${runTag}?ref=upshift`;
    const referralId = `REF-E2E-${runTag.slice(-5)}`;

    let createdGigId: string | null = null;

    try {
      // 1. Authenticate as Admin via /login
      await page.goto('/login');
      await page.locator('#email').fill(ADMIN_EMAIL);
      await page.locator('#password').fill(ADMIN_PASSWORD);
      await page.getByRole('button', { name: /Sign In to Back-Office/i }).click();
      await expect(page).toHaveURL(/\/backoffice\/sources/, { timeout: 20_000 });

      // 2. Source #6 CSV Ingestion + AI Stage 1 Classification
      const csvText = [
        'external_gig_id,title,origin_url,company,payment_amount,short_description,overview,deliverables,requirements',
        `"${externalId}","${gigTitle}","${originUrl}","UpShift E2E Studio","$60 / hr","Build a booking web app with React, Next.js and Supabase auth.","Build and deploy an interactive customer booking dashboard with login and admin panel.","Working Next.js web app deployed on Vercel.","React | Next.js | Supabase"`,
      ].join('\n');

      const importRes = await page.request.post('/api/sources/import-csv', {
        data: { csvText },
      });
      expect(importRes.status()).toBe(200);
      const importData = await importRes.json();
      expect(importData.success).toBe(true);
      expect(importData.newGigsCreated).toBe(1);
      expect(importData.aiProviderBreakdown).toBeTruthy();
      const totalClassified =
        (importData.aiProviderBreakdown.groq || 0) +
        (importData.aiProviderBreakdown.gemini || 0) +
        (importData.aiProviderBreakdown.rules_fallback || 0);
      expect(totalClassified).toBe(1);

      createdGigId = importData.gigs?.[0]?.id || null;
      expect(createdGigId).toBeTruthy();

      // 3. Deduplication-First Proof (re-importing identical row skips AI completely)
      const dupRes = await page.request.post('/api/sources/import-csv', {
        data: { csvText },
      });
      expect(dupRes.status()).toBe(200);
      const dupData = await dupRes.json();
      expect(dupData.success).toBe(true);
      expect(dupData.newGigsCreated).toBe(0);
      expect(dupData.skippedDuplicates).toBe(1);

      // 4. Analyzer Detail Page -> AI Stage 1 Report + Inline Edit
      await page.goto(`/backoffice/analyzer/gig/${createdGigId}`);
      await expect(page.getByRole('heading', { name: gigTitle })).toBeVisible();
      await expect(page.getByText('AI Stage 1 Verification Report')).toBeVisible();
      await expect(page.getByText(/Engine: (Groq AI|Gemini AI|Rules Fallback)/)).toBeVisible();

      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await page.getByPlaceholder('e.g. $50 - $90 / hr').fill('$75 / hr');
      await page.getByRole('button', { name: 'Save Changes' }).first().click();
      await expect(page.getByText(/Updated gig details saved to database/i)).toBeVisible();

      // 5. Mandatory Referral Gate Verification (must reject Mandatory with empty referral)
      const invalidSubmitRes = await page.request.post('/api/analyzer/submit', {
        data: {
          gigId: createdGigId,
          referralData: {
            referral_applicable: 'Yes',
            referral_requirement: 'Mandatory',
            referral_id: '',
            referral_url: '',
            terms_confirmed: true,
          },
        },
      });
      expect(invalidSubmitRes.status()).toBe(400);

      // Fill valid referral info in UI and submit directly to Reviewer Queue
      await page.getByPlaceholder('e.g. REF-MIC-101').fill(referralId);
      await page.getByPlaceholder('https://source.com/apply?ref=...').fill(referralUrl);
      await page.getByPlaceholder(/Notes on portal access/i).fill('Verified E2E referral link active.');
      await page.locator('input[type="checkbox"]').check();
      await page.getByRole('button', { name: /Submit to Reviewer Queue/i }).click();
      await expect(page.getByText(/routed directly to the Reviewer Queue/i)).toBeVisible();

      // 6. Reviewer Detail Page -> Verify Referral + Approve + 10-Point Pre-Publish Gate -> Publish LIVE
      await page.goto(`/backoffice/reviewer/gig/${createdGigId}`);
      await expect(page.getByText(gigTitle)).toBeVisible();
      await expect(page.getByText(referralId)).toBeVisible();
      await expect(page.getByText('$75 / hr')).toBeVisible();

      await page.getByRole('button', { name: 'Approve', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled({ timeout: 15_000 });

      await page.getByRole('button', { name: /Publish to Live/i }).click();
      await expect(page.getByRole('button', { name: /Published \(Live\)/i })).toBeVisible({ timeout: 15_000 });

      // 7. Public Portal Visibility, Source Confidentiality & /go/[id] 302 Click Attribution
      await page.goto(`/opportunities/${createdGigId}`);
      await expect(page.getByRole('heading', { name: gigTitle })).toBeVisible();
      await expect(page.getByText('$75 / hr').first()).toBeVisible();
      const publicText = await page.locator('main').innerText();
      expect(publicText).not.toContain('Google Sheets');

      const goLiveRes = await page.request.get(`/go/${createdGigId}`, { maxRedirects: 0 });
      expect(goLiveRes.status()).toBe(302);
      expect(goLiveRes.headers()['location']).toBe(referralUrl);

      // 8. Reviewer Stop -> RECENTLY_CLOSED + /opportunities/[id] 404 + /go/[id] 410 Gone + /opportunities/closed visible
      const stopRes = await page.request.post('/api/reviewer/action', {
        data: {
          gigId: createdGigId,
          action: 'stop',
          comments: 'E2E automated lifecycle closure verification',
        },
      });
      expect(stopRes.status()).toBe(200);
      const stopData = await stopRes.json();
      expect(stopData.success).toBe(true);

      const closedDetailRes = await page.request.get(`/opportunities/${createdGigId}`);
      expect(closedDetailRes.status()).toBe(404);

      const goClosedRes = await page.request.get(`/go/${createdGigId}`, { maxRedirects: 0 });
      expect(goClosedRes.status()).toBe(410);

      await page.goto('/opportunities/closed');
      await expect(page.getByText(gigTitle)).toBeVisible();

      // 9. Source Enable/Disable Persistence Round-Trip (toggle google_sheets and immediately restore)
      const enableRes = await page.request.post('/api/sources/toggle', {
        data: { id: 'b0000000-0000-0000-0000-000000000006', enabled: true },
      });
      expect(enableRes.status()).toBe(200);
      const restoreRes = await page.request.post('/api/sources/toggle', {
        data: { id: 'b0000000-0000-0000-0000-000000000006', enabled: false },
      });
      expect(restoreRes.status()).toBe(200);
    } finally {
      // Zero-pollution cleanup: remove synthetic test gig and child records from Supabase
      await cleanupSyntheticGig(createdGigId);
    }
  });
});
