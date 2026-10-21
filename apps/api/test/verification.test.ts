import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../src/db.js';
import { verifyGig } from '../src/verify.js';
import { gigIdOf, gigRow, importRows, resetData, setFixtureState, startApp, type TestApp } from './helpers.js';

let app: TestApp;
beforeAll(async () => { app = await startApp(); });
afterAll(async () => { await app.close(); await pool.end(); });
beforeEach(async () => { await resetData(); });

async function verifyFixture(externalId: string, state: string) {
  await importRows([gigRow(app, externalId)]);
  await setFixtureState(app, externalId, state);
  const id = await gigIdOf(externalId);
  const result = await verifyGig(id, 'manual');
  const [evidence] = await pool.query('SELECT evidence_type, excerpt FROM verification_evidence WHERE verification_id = ?', [result.verificationId]);
  const [gig] = await pool.query('SELECT availability_status, last_verified_at, workflow_state FROM gigs WHERE id = ?', [id]);
  return { id, result, evidence: evidence as { evidence_type: string; excerpt: string | null }[], gig: (gig as any[])[0] };
}

describe('verification statuses (FRD T01-T04)', () => {
  it('T01 active gig: accepting applications -> Active with high confidence and evidence', async () => {
    const { result, evidence, gig } = await verifyFixture('T01-ACTIVE', 'open');
    expect(result.status).toBe('active');
    expect(result.confidence).toBeGreaterThanOrEqual(0.85);
    expect(evidence.some((e) => e.evidence_type === 'availability_marker')).toBe(true);
    expect(gig.availability_status).toBe('active');
    expect(gig.last_verified_at).not.toBeNull();
    expect(gig.workflow_state).toBe('review_pending'); // verified gigs enter the review queue
  });

  it('T02 closed gig: page says closed -> Stopped, and it cannot be approved', async () => {
    const { id, result, evidence, gig } = await verifyFixture('T02-CLOSED', 'closed');
    expect(result.status).toBe('stopped');
    expect(evidence.some((e) => e.evidence_type === 'closed_marker')).toBe(true);
    expect(gig.availability_status).toBe('stopped');
    const { transition } = await import('../src/review.js');
    const { createUser } = await import('./helpers.js');
    const reviewer = await createUser('r1@example.com', 'reviewer');
    await expect(transition(id, reviewer.id, 'approve', null)).rejects.toMatchObject({ status: 409, code: 'STOPPED' });
  });

  it('T02b removed page (HTTP 410) -> Stopped', async () => {
    const { result } = await verifyFixture('T02-GONE', 'gone');
    expect(result.status).toBe('stopped');
  });

  it('T03 paused gig: temporarily unavailable -> Paused, not treated as Active', async () => {
    const { result, gig } = await verifyFixture('T03-PAUSED', 'paused');
    expect(result.status).toBe('paused');
    expect(gig.availability_status).toBe('paused');
  });

  it('T04 uncertain gig: no availability signal -> Needs Review', async () => {
    const { result, gig } = await verifyFixture('T04-THIN', 'thin');
    expect(result.status).toBe('needs_review');
    expect(gig.availability_status).toBe('needs_review');
  });

  it('T04b login wall is flagged and never bypassed -> Needs Review', async () => {
    const { result } = await verifyFixture('T04-LOGIN', 'login');
    expect(result.status).toBe('needs_review');
    expect(result.restriction).toBe('login_required');
  });

  it('T04c CAPTCHA page is flagged and never bypassed -> Needs Review', async () => {
    const { result } = await verifyFixture('T04-CAPTCHA', 'captcha');
    expect(result.status).toBe('needs_review');
    expect(result.restriction).toBe('captcha');
  });

  it('page for a different job -> Needs Review (title mismatch)', async () => {
    const { result } = await verifyFixture('T04-WRONG', 'wrong');
    expect(result.status).toBe('needs_review');
  });
});
