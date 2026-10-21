import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../src/db.js';
import { countGigs, gigRow, importRows, resetData, startApp, type TestApp } from './helpers.js';

let app: TestApp;
beforeAll(async () => { app = await startApp(); });
afterAll(async () => { await app.close(); await pool.end(); });
beforeEach(async () => { await resetData(); });

describe('deduplication (FRD T05, T06)', () => {
  it('T05 same URL twice (even with tracking parameters) -> one logical gig', async () => {
    const first = await importRows([gigRow(app, 'T05-A')]);
    expect(first.counts.created).toBe(1);
    // Same page, different id and a tracking parameter on the link
    const second = await importRows([gigRow(app, 'T05-B', { origin_url: `${app.baseUrl}/fixtures/gigs/T05-A?utm_source=newsletter` })]);
    expect(second.counts.created).toBe(0);
    expect(await countGigs()).toBe(1);
  });

  it('T06 same external id twice -> no second record', async () => {
    await importRows([gigRow(app, 'T06-A')]);
    const again = await importRows([gigRow(app, 'T06-A')]);
    expect(again.counts.created).toBe(0);
    expect(again.counts.unchanged).toBe(1);
    expect(await countGigs()).toBe(1);
  });

  it('re-running the same discovery run twice never creates duplicates (DISC-06)', async () => {
    const rows = [gigRow(app, 'RUN-1'), gigRow(app, 'RUN-2'), gigRow(app, 'RUN-3')];
    const r1 = await importRows(rows);
    const r2 = await importRows(rows);
    expect(r1.counts.created).toBe(3);
    expect(r2.counts.created).toBe(0);
    expect(await countGigs()).toBe(3);
  });

  it('a changed gig is versioned, not duplicated (DED-04)', async () => {
    await importRows([gigRow(app, 'T06-V')]);
    const changed = await importRows([gigRow(app, 'T06-V', { payment_amount: '$55 / hr', min_amount: '55', max_amount: '55' })]);
    expect(await countGigs()).toBe(1);
    expect(changed.counts.created).toBe(0);
    expect(changed.counts.updated + changed.counts.held).toBe(1);
  });
});
