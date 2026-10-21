import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../src/db.js';
import { resetData, startApp, type TestApp } from './helpers.js';

let app: TestApp;
beforeAll(async () => { await resetData(); app = await startApp(); });
afterAll(async () => { await app.close(); await pool.end(); });

describe('API basics', () => {
  it('health endpoint reports the database', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
  });
  it('review endpoints require login', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/v1/gigs' })).statusCode).toBe(401);
  });
  it('the six modules exist', async () => {
    const [rows] = await pool.query('SELECT id FROM modules ORDER BY id');
    expect((rows as { id: string }[]).map((r) => r.id)).toEqual(['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);
  });
});
