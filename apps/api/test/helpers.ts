import bcrypt from 'bcryptjs';
import { stringify } from 'csv-stringify/sync';
import { pool } from '../src/db.js';
import { buildApp } from '../src/app.js';
import { CSV_COLUMNS, importCsvText } from '../src/importCsv.js';

export type TestApp = Awaited<ReturnType<typeof buildApp>> & { baseUrl: string };

// Safety net: no helper touches a database whose name does not end in _test.
function assertTestDb() {
  const db = process.env.DB_NAME ?? '';
  if (!db.endsWith('_test')) throw new Error(`Refusing to touch "${db}": not a test database`);
}

// Empty every table that tests create data in. Reference data (modules, sources, settings) is kept.
const DATA_TABLES = [
  'ai_classifications', 'audit_log', 'csv_jobs', 'discovery_errors', 'discovery_runs', 'duplicate_candidates',
  'gig_versions', 'gigs', 'notifications', 'publications', 'raw_extracts', 'referral_history', 'referrals',
  'reviews', 'verification_evidence', 'verifications', 'users',
];

export async function resetData() {
  assertTestDb();
  await pool.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of DATA_TABLES) await pool.query(`TRUNCATE TABLE ${t}`);
  await pool.query('SET FOREIGN_KEY_CHECKS = 1');
  // Sample source: fast rate limit so tests do not wait between page fetches; no referral needed.
  await pool.query("UPDATE sources SET rate_limit_per_minute = 6000, referral_required = 0 WHERE code = 'SAMPLE_CSV'");
}

export async function createUser(email: string, role: 'admin' | 'reviewer' | 'publisher', password = 'Passw0rd123') {
  assertTestDb();
  const [res] = await pool.query('INSERT INTO users (email, display_name, password_hash, role) VALUES (?, ?, ?, ?)',
    [email, email.split('@')[0], await bcrypt.hash(password, 4), role]);
  return { id: (res as { insertId: number }).insertId, email, password, role };
}

// Start the real API on a free local port. Fixture pages (/fixtures/gigs/...) are served by this same app.
export async function startApp(): Promise<TestApp> {
  assertTestDb();
  const app = await buildApp({ logger: false });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return Object.assign(app, { baseUrl: `http://127.0.0.1:${port}` });
}

export async function loginCookie(app: TestApp, email: string, password = 'Passw0rd123') {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.statusCode} ${res.body}`);
  const c = res.cookies.find((x) => x.name === 'token');
  return `token=${c!.value}`;
}

export type GigRow = Partial<Record<(typeof CSV_COLUMNS)[number], string>>;

// A complete, valid CSV row. Tests override only what they care about.
export function gigRow(app: TestApp, externalId: string, over: GigRow = {}): GigRow {
  return {
    external_gig_id: externalId, title: `Test gig ${externalId}`, track_id: 'M4', payment_amount: '$40 / hr',
    compensation_type: 'hourly', min_amount: '40', max_amount: '40', currency: 'USD', priority: '1',
    is_featured: 'false', is_local_business: 'false', posted_at: '2026-09-18',
    origin_url: `${app.baseUrl}/fixtures/gigs/${externalId}`,
    short_description: `Short description for ${externalId}`, overview: `Overview text for ${externalId}`,
    responsibilities: 'Do the work | Report progress', deliverables: 'Working output', requirements: 'Relevant skills',
    proof_spec: 'Portfolio link', ...over,
  };
}

export function toCsv(rows: GigRow[]): string {
  return stringify(rows.map((r) => CSV_COLUMNS.map((c) => r[c] ?? '')), { header: true, columns: [...CSV_COLUMNS] });
}

export async function importRows(rows: GigRow[], fileName = 'test.csv') {
  return importCsvText(toCsv(rows), fileName);
}

export async function gigIdOf(externalId: string): Promise<number> {
  const [rows] = await pool.query('SELECT id FROM gigs WHERE external_gig_id = ?', [externalId]);
  const r = (rows as { id: number }[])[0];
  if (!r) throw new Error(`gig ${externalId} not found`);
  return r.id;
}

// Change how a gig's fixture page behaves (open, closed, paused, thin, login, captcha, wrong, gone).
export async function setFixtureState(app: TestApp, externalId: string, state: string) {
  const res = await app.inject({ method: 'PUT', url: `/fixtures/state/${externalId}`, payload: { state } });
  if (res.statusCode !== 200) throw new Error(`could not set fixture state: ${res.body}`);
}

export async function countGigs(): Promise<number> {
  const [rows] = await pool.query('SELECT COUNT(*) AS n FROM gigs');
  return (rows as { n: number }[])[0].n;
}
