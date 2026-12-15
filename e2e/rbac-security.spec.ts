import { test, expect } from '@playwright/test';

const PROTECTED_PAGES = [
  '/backoffice',
  '/backoffice/sources',
  '/backoffice/analyzer',
  '/backoffice/analyzer/queue',
  '/backoffice/reviewer',
  '/backoffice/reviewer/queue',
  '/backoffice/workflows',
  '/backoffice/audit',
];

const PROTECTED_API_ROUTES: Array<{ method: 'GET' | 'POST'; path: string }> = [
  { method: 'POST', path: '/api/sources/fetch' },
  { method: 'POST', path: '/api/sources/toggle' },
  { method: 'POST', path: '/api/sources/import-csv' },
  { method: 'POST', path: '/api/gigs/health-check' },
  { method: 'POST', path: '/api/ai/reclassify' },
  { method: 'POST', path: '/api/analyzer/update' },
  { method: 'POST', path: '/api/analyzer/submit' },
  { method: 'POST', path: '/api/reviewer/action' },
  { method: 'POST', path: '/api/workflows/run' },
  { method: 'GET', path: '/api/csv/export' },
];

test.describe('2. Edge Middleware RBAC & Authentication Guards', () => {
  test('All /backoffice/* pages redirect unauthenticated visitors to /login', async ({ page }) => {
    for (const route of PROTECTED_PAGES) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
      await expect(page.getByRole('heading', { name: 'Staff Back-Office Sign In' })).toBeVisible();
    }
  });

  test('All internal /api/* endpoints reject unauthenticated requests with 401', async ({ request }) => {
    for (const ep of PROTECTED_API_ROUTES) {
      const res =
        ep.method === 'GET'
          ? await request.get(ep.path)
          : await request.post(ep.path, { data: {} });

      expect(res.status(), `${ep.method} ${ep.path} should require auth`).toBe(401);
      const body = await res.json();
      expect(body.success).toBe(false);
    }
  });

  test('Invalid credentials on /login show error and never grant back-office access', async ({ page }) => {
    await page.goto('/login');
    await page.locator('#email').fill('unauthorized-e2e-test@example.com');
    await page.locator('#password').fill('WrongPassword123!');
    await page.getByRole('button', { name: /Sign In to Back-Office/i }).click();

    // Must remain on /login and display an error banner
    await expect(page).toHaveURL(/\/login/);
    await expect(page.locator('.bg-rose-50')).toBeVisible();
  });
});
