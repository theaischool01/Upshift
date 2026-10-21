import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db.js';
import { classifyAll } from '../src/classify.js';
import { importCsvText } from '../src/importCsv.js';
import { verifyMany } from '../src/verify.js';
import { resetData, startApp, type TestApp } from './helpers.js';

// Runs the generated 150-row sample dataset end to end and checks the system's conclusions against
// data/sample/sample_gigs_150.expected.json (written by `npm run sample:generate`).
const sampleDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data/sample');
const expected = JSON.parse(fs.readFileSync(path.join(sampleDir, 'sample_gigs_150.expected.json'), 'utf8')) as {
  totalRows: number; uniqueGigsExpected: number;
  gigs: { id: string; scenario: string[]; expectedStatus: string; expectedTrack: string | null }[];
};

let app: TestApp;
let first: Awaited<ReturnType<typeof importCsvText>>;
let elapsedMs = 0;

beforeAll(async () => {
  await resetData();
  app = await startApp();
  // The CSV points at http://localhost:4000; the test API listens on a free port instead.
  const csv = fs.readFileSync(path.join(sampleDir, 'sample_gigs_150.csv'), 'utf8').replaceAll('http://localhost:4000', app.baseUrl);
  const t0 = Date.now();
  first = await importCsvText(csv, 'sample_gigs_150.csv');
  await classifyAll();
  const [rows] = await pool.query("SELECT id FROM gigs WHERE workflow_state = 'discovered' ORDER BY id");
  await verifyMany((rows as { id: number }[]).map((r) => r.id), 'discovery');
  elapsedMs = Date.now() - t0;
  (globalThis as any).__csv = csv;
});
afterAll(async () => { await app.close(); await pool.end(); });

async function gigsById() {
  const [rows] = await pool.query('SELECT external_gig_id, availability_status, track_id, posted_at, payment_amount, min_amount, duplicate_state, workflow_state FROM gigs');
  return new Map((rows as any[]).map((r) => [r.external_gig_id as string, r]));
}

describe('150-row sample dataset (FRD performance + data quality)', () => {
  it('reads all rows, creates each unique gig once, rejects only the bad rows', () => {
    expect(first.counts.total).toBe(expected.totalRows);
    expect(first.counts.created).toBe(expected.uniqueGigsExpected + 3); // + 3 look-alikes are stored but flagged
    expect(first.counts.failed).toBe(2);
    expect(first.runStatus).toBe('partial'); // a bad row never silently counts as success
  });

  it('assigns the expected status to every gig (Active / Paused / Stopped / Needs Review)', async () => {
    const got = await gigsById();
    const wrong = expected.gigs.filter((e) => got.get(e.id)?.availability_status !== e.expectedStatus)
      .map((e) => `${e.id}: expected ${e.expectedStatus}, got ${got.get(e.id)?.availability_status}`);
    expect(wrong).toEqual([]);
  });

  it('keeps the given module, and classifies only what the rules can justify', async () => {
    const got = await gigsById();
    const wrong = expected.gigs.filter((e) => (got.get(e.id)?.track_id ?? null) !== e.expectedTrack)
      .map((e) => `${e.id}: expected ${e.expectedTrack}, got ${got.get(e.id)?.track_id}`);
    expect(wrong).toEqual([]);
    const modules = new Set([...got.values()].map((g) => g.track_id).filter(Boolean));
    expect([...modules].sort()).toEqual(['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);
  });

  it('T07/T08: missing posted dates and compensation stay empty, nothing is invented', async () => {
    const got = await gigsById();
    for (const e of expected.gigs.filter((x) => x.scenario.includes('missing_posted_date'))) expect(got.get(e.id)!.posted_at).toBeNull();
    for (const e of expected.gigs.filter((x) => x.scenario.includes('missing_compensation'))) {
      expect(got.get(e.id)!.payment_amount).toBeNull();
      expect(got.get(e.id)!.min_amount).toBeNull();
    }
  });

  it('flags look-alike gigs for review instead of silently merging or publishing them', async () => {
    const got = await gigsById();
    for (const id of ['GEN-SIMILAR-1', 'GEN-SIMILAR-2', 'GEN-SIMILAR-3']) expect(got.get(id)!.duplicate_state).toBe('suspected');
  });

  it('every new gig waits in Review Pending; nothing is published', async () => {
    const got = await gigsById();
    expect([...got.values()].every((g) => g.workflow_state === 'review_pending')).toBe(true);
  });

  it('handles the whole file quickly (batch requirement)', () => {
    expect(elapsedMs).toBeLessThan(60000);
  });

  it('DISC-06: running the same file again creates nothing new', async () => {
    const again = await importCsvText((globalThis as any).__csv, 'sample_gigs_150.csv');
    expect(again.counts.created).toBe(0);
    const [r] = await pool.query('SELECT COUNT(*) AS n FROM gigs');
    expect((r as any[])[0].n).toBe(expected.uniqueGigsExpected + 3);
  });
});
