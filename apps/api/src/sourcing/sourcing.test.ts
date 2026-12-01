import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGigsJson, CandidateSchema, stripCitationMarkup } from './providers.js';
import { groundedBy, toCsvRow } from './run.js';
import { isPrivateIp, assertPublicUrl } from './urlSafety.js';
import { claimedNumbers, payConfirmed, dateConfirmed, scrubPersonal } from './claims.js';
import { fallbackFor, primaryProvider } from './providers.js';

const cit = { urls: ['https://jobs.example.com/a/1?utm_source=x'], hosts: ['example.org'] };

test('parseGigsJson reads fenced JSON and strips inline citation markup', () => {
  const raw = 'Sure!\n```json\n{"gigs":[{"title":"Editor [[1]](https://x.com/a)","url":"https://x.com/j"}]}\n```';
  const g = parseGigsJson(raw) as { title: string }[];
  assert.equal(g.length, 1); assert.equal(g[0].title, 'Editor');
});
test('parseGigsJson rejects non-JSON and wrong shapes', () => {
  assert.equal(parseGigsJson('no json here'), null);
  assert.equal(parseGigsJson('{"jobs":[]}'), null);
  assert.equal(parseGigsJson('{"gigs": [broken'), null);
});
test('stripCitationMarkup leaves normal links alone', () => {
  assert.equal(stripCitationMarkup('see [docs](https://a.b)'), 'see [docs](https://a.b)');
});
test('groundedBy: exact page (ignoring tracking params), same site, or rejected', () => {
  assert.equal(groundedBy('https://jobs.example.com/a/1', cit), 'url');
  assert.equal(groundedBy('https://www.example.org/careers/9', cit), 'site');
  assert.equal(groundedBy('https://made-up.example.net/j', cit), null);
  assert.equal(groundedBy('not a url', cit), null);
  assert.equal(groundedBy('javascript:alert(1)', cit), null);
});
test('toCsvRow: never invents; doubtful values become empty; id is stable per page', () => {
  const c = CandidateSchema.parse({ title: 'T', url: 'https://x.com/j?utm_source=a', compensation_type: 'weird', min_amount: 'lots', currency: 'dollars', posted_at: 'yesterday', responsibilities: 'a | b', requirements: ['x|y'] });
  const row = toCsvRow(c, 'groq');
  assert.equal(row.compensation_type, ''); assert.equal(row.min_amount, ''); assert.equal(row.currency, ''); assert.equal(row.posted_at, '');
  assert.equal(row.track_id, ''); assert.equal(row.requirements, 'x/y');
  assert.equal(toCsvRow(CandidateSchema.parse({ url: 'https://x.com/j' }), 'groq').external_gig_id, row.external_gig_id);
  assert.notEqual(toCsvRow(CandidateSchema.parse({ url: 'https://x.com/j' }), 'gemini').external_gig_id, row.external_gig_id);
});
test('CandidateSchema requires a url', () => {
  assert.equal(CandidateSchema.safeParse({ title: 'no url' }).success, false);
});

test('isPrivateIp blocks loopback, private, link-local (cloud metadata) and IPv6 equivalents', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.5', '172.16.0.1', '172.31.255.255', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111']) assert.equal(isPrivateIp(ip), false, ip);
});
test('assertPublicUrl refuses unsafe links before anything is fetched', async () => {
  delete process.env.SOURCING_ALLOW_PRIVATE_HOSTS;
  for (const u of ['http://localhost/x', 'http://127.0.0.1/x', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/x', 'ftp://example.com/x',
    'http://user:pw@example.com/x', 'https://example.com:6379/x', 'http://printer.local/x', 'file:///etc/passwd', 'javascript:alert(1)']) {
    assert.equal((await assertPublicUrl(u)).ok, false, u);
  }
  assert.equal((await assertPublicUrl('https://8.8.8.8/jobs/1')).ok, true);
});
test('claims: pay is kept only when its numbers are on the page', () => {
  assert.deepEqual(claimedNumbers(['$30 - $40 / hr', 30, '40.00']).sort(), [30, 40]);
  assert.equal(payConfirmed([45], 'Rate: $45 / hr, remote').confirmed, true);
  assert.equal(payConfirmed([30, 40], 'Pay $30 to $40 per hour').confirmed, true);
  assert.equal(payConfirmed([999], 'Rate: $45 / hr').confirmed, false);
  assert.equal(payConfirmed([1500], 'Budget: $1,500 fixed').confirmed, true);
  assert.equal(payConfirmed([], 'anything').confirmed, false);
});
test('claims: posted date is kept only when the page shows it', () => {
  assert.equal(dateConfirmed('2026-11-01', 'Posted: 2026-11-01').confirmed, true);
  assert.equal(dateConfirmed('2026-11-01', 'Posted on Nov 1, 2026').confirmed, true);
  assert.equal(dateConfirmed('2026-11-01', 'Posted 1st November 2026').confirmed, true);
  assert.equal(dateConfirmed('2026-11-01', 'Posted 3 days ago').confirmed, false);
  assert.equal(dateConfirmed('2026-11-02', 'Posted: 2026-11-01').confirmed, false);
  assert.equal(dateConfirmed('not a date', 'x').confirmed, false);
});
test('privacy: emails and phone numbers are removed, pay ranges are not', () => {
  assert.equal(scrubPersonal('Contact jane.doe@corp.com or +1 415 555 0134 now'), 'Contact [email removed] or [phone removed] now');
  assert.equal(scrubPersonal('Call (415) 555-0134'), 'Call [phone removed]');
  assert.equal(scrubPersonal('Pay 100000 - 150000 USD'), 'Pay 100000 - 150000 USD');
});
test('primary/fallback: uses the configured pair and never falls back to itself', () => {
  process.env.LLM_PRIMARY_PROVIDER = 'gemini'; process.env.LLM_FALLBACK_PROVIDER = 'groq';
  assert.equal(primaryProvider(), 'gemini'); assert.equal(fallbackFor('gemini'), 'groq');
  process.env.LLM_FALLBACK_PROVIDER = 'gemini'; // same as primary: ignored
  assert.equal(fallbackFor('gemini'), 'groq');
  delete process.env.LLM_PRIMARY_PROVIDER; delete process.env.LLM_FALLBACK_PROVIDER;
  assert.equal(primaryProvider(), 'groq'); assert.equal(fallbackFor('groq'), 'gemini');
});
