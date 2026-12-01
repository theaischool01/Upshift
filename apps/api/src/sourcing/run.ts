import crypto from 'node:crypto';
import { pool } from '../db.js';
import { ingestRows } from '../importCsv.js';
import { classifyGig } from '../classify.js';
import { verifyMany } from '../verify.js';
import { normalizeUrl } from '../normalize.js';
import { CandidateSchema, PROVIDERS, fallbackFor, providerConfigured, searchProvider, type Candidate, type Citations, type ProviderKey } from './providers.js';
import { assertPublicUrl } from './urlSafety.js';
import { claimedNumbers, dateConfirmed, payConfirmed, scrubPersonal } from './claims.js';

// One AI sourcing run, start to finish (FRD s.29 steps 2-10):
//   search (Groq / Gemini) -> safety + grounding check -> import (same rules as CSV) -> classify
//   -> verify the real page (Active / Paused / Stopped / Needs Review) -> check AI-reported pay and date against the page
// Everything lands in Review Pending. Publishing is still a human decision.

export type Stage = 'searching' | 'importing' | 'classifying' | 'verifying' | 'done';
const progress = new Map<number, Stage>();        // in-memory only; the database holds the final result
const fallbackRun = new Map<number, number>();    // failed run -> the run that took over
export const stageOf = (runId: number) => progress.get(runId) ?? null;
export const fallbackRunOf = (runId: number) => fallbackRun.get(runId) ?? null;

const CSV_COMP = ['hourly', 'fixed', 'per_task', 'monthly', 'other'];
const bar = (xs: string[]) => xs.map((x) => scrubPersonal(x).replace(/\|/g, '/').trim()).filter(Boolean).join(' | ');
const money = (v: unknown) => { const s = String(v ?? '').replace(/[$,\s]/g, ''); return /^\d+(\.\d{1,2})?$/.test(s) ? s : ''; };

// Turn a model answer into one row of the 19-column CSV shape. Doubtful values become empty, never guesses.
export function toCsvRow(c: Candidate, provider: ProviderKey): Record<string, string> {
  const url = c.url.trim();
  const norm = normalizeUrl(url) ?? url;
  const comp = (c.compensation_type ?? '').toLowerCase();
  const cur = (c.currency ?? '').toUpperCase();
  return {
    external_gig_id: `${provider}-${crypto.createHash('sha256').update(norm).digest('hex').slice(0, 12)}`,
    title: scrubPersonal(c.title ?? ''), track_id: '', // left empty on purpose: the existing classifier decides the module
    payment_amount: c.payment_amount ?? '', compensation_type: CSV_COMP.includes(comp) ? comp : '',
    min_amount: money(c.min_amount), max_amount: money(c.max_amount), currency: /^[A-Z]{3}$/.test(cur) ? cur : '',
    priority: '0', is_featured: 'false', is_local_business: 'false',
    posted_at: /^\d{4}-\d{2}-\d{2}$/.test(c.posted_at ?? '') ? c.posted_at! : '',
    origin_url: url, short_description: scrubPersonal(c.short_description ?? '').slice(0, 500), overview: scrubPersonal(c.overview ?? ''),
    responsibilities: bar(c.responsibilities), deliverables: bar(c.deliverables), requirements: bar(c.requirements), proof_spec: bar(c.proof_spec),
  };
}

// Was this link among the places the provider really searched? (exact page, or at least the same site)
export function groundedBy(url: string, cit: Citations): 'url' | 'site' | null {
  const n = normalizeUrl(url); if (!n) return null;
  if (cit.urls.some((u) => normalizeUrl(u) === n)) return 'url';
  let host: string; try { host = new URL(n).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
  return cit.hosts.some((h) => host === h || host.endsWith(`.${h}`) || h.endsWith(`.${host}`)) ? 'site' : null;
}

async function logError(runId: number, sourceId: number, stage: string, code: string, message: string, url?: string | null) {
  await pool.query('INSERT INTO discovery_errors (run_id, source_id, stage, origin_url, error_code, message) VALUES (?, ?, ?, ?, ?, ?)',
    [runId, sourceId, stage, url?.slice(0, 2000) ?? null, code, message.slice(0, 1000)]);
}

// Can this provider be used right now? (source enabled by an admin, key on the server, nothing already running)
export async function providerAvailability(k: ProviderKey): Promise<{ ok: true; sourceId: number } | { ok: false; code: string; message: string }> {
  const label = PROVIDERS[k].label;
  const [rows] = await pool.query('SELECT id, enablement FROM sources WHERE code = ?', [PROVIDERS[k].sourceCode]);
  const s = (rows as { id: number; enablement: string }[])[0];
  if (!s || s.enablement !== 'enabled') return { ok: false, code: 'SOURCE_NOT_ENABLED', message: `${label} is not enabled. An admin must review its terms and enable it on the Sources page.` };
  if (!providerConfigured(k)) return { ok: false, code: 'NOT_CONFIGURED', message: `${label} has no API key on the server (${k === 'groq' ? 'GROQ_API_KEY' : 'GEMINI_API_KEY'}).` };
  const [busy] = await pool.query("SELECT id FROM discovery_runs WHERE source_id = ? AND status = 'running' LIMIT 1", [s.id]);
  if ((busy as unknown[]).length) return { ok: false, code: 'RUN_IN_PROGRESS', message: `${label} already has a run in progress.` };
  return { ok: true, sourceId: s.id };
}

export type StartInput = { provider: ProviderKey; keywords: string; moduleIds: string[]; limit: number; userId: number; useFallback: boolean };

// Creates the run row and returns at once; the work continues in the background.
export async function startSourcingRun(input: StartInput): Promise<{ runId: number; sourceId: number }> {
  const a = await providerAvailability(input.provider);
  if (!a.ok) throw new Error(a.message);
  const [res] = await pool.query("INSERT INTO discovery_runs (source_id, trigger_type, status, started_at, initiated_by) VALUES (?, 'manual', 'running', NOW(3), ?)", [a.sourceId, input.userId]);
  const runId = (res as { insertId: number }).insertId;
  progress.set(runId, 'searching');
  void execute(runId, a.sourceId, input).catch(async (e) => { // last-resort safety net: never leave a run "running"
    progress.set(runId, 'done');
    await pool.query("UPDATE discovery_runs SET status='failed', finished_at=NOW(3), error_summary=? WHERE id=? AND status='running'", [`Unexpected error: ${(e as Error).message}`.slice(0, 1000), runId]).catch(() => {});
  });
  return { runId, sourceId: a.sourceId };
}

async function evidence(verificationId: number | null, gigId: number, type: 'ai_assessment' | 'compensation' | 'posted_date', field: string | null, value: string | null, excerpt: string | null, ai: boolean) {
  if (!verificationId) return;
  await pool.query('INSERT INTO verification_evidence (verification_id, gig_id, evidence_type, field_name, extracted_value, excerpt, is_ai_generated) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [verificationId, gigId, type, field, value?.slice(0, 2000) ?? null, excerpt?.slice(0, 2000) ?? null, ai ? 1 : 0]);
}

// FRD s.13 / T07 / T08: an AI-reported pay or date is kept only if the real page shows it.
async function checkClaims(runId: number, gigIds: number[], note: string) {
  for (const id of gigIds) {
    const [gr] = await pool.query('SELECT id, payment_amount, min_amount, max_amount, posted_at, latest_verification_id FROM gigs WHERE id = ?', [id]);
    const g = (gr as any[])[0]; if (!g) continue;
    const vid: number | null = g.latest_verification_id;
    await evidence(vid, id, 'ai_assessment', 'origin', null, note, true); // where this gig came from, and that its text is AI-written
    const [tx] = await pool.query('SELECT raw_content FROM raw_extracts WHERE gig_id = ? ORDER BY id DESC LIMIT 1', [id]);
    const page: string | null = (tx as { raw_content: string }[])[0]?.raw_content ?? null;
    const dropped: string[] = [];

    const nums = claimedNumbers([g.payment_amount, g.min_amount, g.max_amount]);
    if (nums.length) {
      if (!page) await evidence(vid, id, 'compensation', 'payment_amount', g.payment_amount, 'Pay was reported by the AI; the page could not be read, so it is not confirmed.', true);
      else {
        const p = payConfirmed(nums, page);
        if (p.confirmed) await evidence(vid, id, 'compensation', 'payment_amount', g.payment_amount, p.excerpt, false);
        else {
          await pool.query('UPDATE gigs SET payment_amount=NULL, payment_source_text=NULL, min_amount=NULL, max_amount=NULL, currency=NULL, compensation_type=NULL, current_version=current_version+1 WHERE id=?', [id]);
          await evidence(vid, id, 'compensation', 'payment_amount', g.payment_amount, 'Pay reported by the AI was not found on the page, so it was left blank.', true);
          dropped.push('payment');
        }
      }
    }
    if (g.posted_at) {
      const iso = new Date(g.posted_at).toISOString().slice(0, 10);
      if (!page) await evidence(vid, id, 'posted_date', 'posted_at', iso, 'Date was reported by the AI; the page could not be read, so it is not confirmed.', true);
      else {
        const d = dateConfirmed(iso, page);
        if (d.confirmed) await evidence(vid, id, 'posted_date', 'posted_at', iso, d.excerpt, false);
        else {
          await pool.query("UPDATE gigs SET posted_at=NULL, posted_at_status='not_found', current_version=current_version+1 WHERE id=?", [id]);
          await evidence(vid, id, 'posted_date', 'posted_at', iso, 'Posted date reported by the AI was not found on the page, so it was left unknown.', true);
          dropped.push('posted date');
        }
      }
    }
    if (dropped.length) await pool.query("INSERT INTO audit_log (entity_type, entity_id, action, actor_type, details) VALUES ('gig', ?, 'ai_claim_removed', 'discovery_agent', ?)", [id, JSON.stringify({ run_id: runId, removed: dropped })]);
  }
}

async function execute(runId: number, sourceId: number, input: StartInput) {
  const label = PROVIDERS[input.provider].label;
  const fail = async (code: string, msg: string) => {
    await logError(runId, sourceId, 'search', code, msg);
    await pool.query("UPDATE discovery_runs SET status='failed', finished_at=NOW(3), error_summary=?, failed_count=1 WHERE id=?", [msg.slice(0, 1000), runId]);
    await pool.query("UPDATE sources SET health='unavailable', health_message=?, last_health_check_at=NOW(3) WHERE id=?", [msg.slice(0, 500), sourceId]); // SRC-03, T14
    // The other provider takes over (same idea as primary/fallback in the reference project)
    if (input.useFallback) {
      const other = fallbackFor(input.provider);
      const a = await providerAvailability(other);
      if (a.ok) {
        try {
          const next = await startSourcingRun({ ...input, provider: other, useFallback: false });
          fallbackRun.set(runId, next.runId);
          await logError(runId, sourceId, 'search', 'FALLBACK_STARTED', `${label} failed, so ${PROVIDERS[other].label} was used instead (run #${next.runId}).`);
        } catch (e) { await logError(runId, sourceId, 'search', 'FALLBACK_FAILED', (e as Error).message); }
      } else await logError(runId, sourceId, 'search', 'FALLBACK_UNAVAILABLE', a.message);
    }
    progress.set(runId, 'done');
  };

  const [modRows] = await pool.query('SELECT id, name, description FROM modules WHERE is_active = 1 ORDER BY id');
  const hints = (modRows as { id: string; name: string; description: string | null }[]).filter((m) => input.moduleIds.length === 0 || input.moduleIds.includes(m.id)).map((m) => `${m.name} (${m.description ?? ''})`);
  const [setRows] = await pool.query("SELECT value FROM settings WHERE key_name = 'sourcing.require_grounding'");
  const requireGrounding = (setRows as { value: unknown }[])[0]?.value !== false;

  const found = await searchProvider(input.provider, { keywords: input.keywords, moduleHints: hints, limit: input.limit });
  if (!found.ok) return fail(found.code, found.error);

  // Check each answer: valid shape, safe public link, and grounded in the provider's own search results.
  const rows: Record<string, string>[] = []; let rejected = 0; const seen = new Set<string>();
  for (const raw of found.candidates.slice(0, input.limit)) {
    const p = CandidateSchema.safeParse(raw);
    if (!p.success) { rejected++; await logError(runId, sourceId, 'extract', 'BAD_CANDIDATE', `A listing did not match the expected shape: ${p.error.issues[0]?.message}`); continue; }
    const c = p.data; const norm = normalizeUrl(c.url);
    if (!norm) { rejected++; await logError(runId, sourceId, 'normalize', 'BAD_URL', `"${c.url.slice(0, 200)}" is not a valid http(s) link`, c.url); continue; }
    if (seen.has(norm)) continue; seen.add(norm);
    const safe = await assertPublicUrl(norm);
    if (!safe.ok) { rejected++; await logError(runId, sourceId, 'fetch', 'UNSAFE_URL', `Rejected "${c.title ?? c.url}": ${safe.reason}. The server only visits public web pages.`, c.url); continue; }
    if (requireGrounding && !groundedBy(c.url, found.citations)) {
      rejected++; await logError(runId, sourceId, 'search', 'UNGROUNDED_URL', `Rejected "${c.title ?? c.url}": its link or site was not among the sources ${label} actually searched`, c.url); continue;
    }
    rows.push(toCsvRow(c, input.provider));
  }

  progress.set(runId, 'importing');
  const imp = await ingestRows(rows, sourceId, runId, input.userId);
  // Remember exactly which gigs this run found (new or already known), so its results can be shown later.
  for (const r of rows) {
    const norm = normalizeUrl(r.origin_url);
    const [g] = await pool.query('SELECT id, first_run_id FROM gigs WHERE origin_url_hash = SHA2(?, 256) OR (source_id = ? AND external_gig_id = ?) LIMIT 1', [norm, sourceId, r.external_gig_id]);
    const hit = (g as { id: number; first_run_id: number | null }[])[0];
    if (hit) await pool.query('INSERT IGNORE INTO sourcing_run_gigs (run_id, gig_id, is_new) VALUES (?, ?, ?)', [runId, hit.id, hit.first_run_id === runId ? 1 : 0]);
  }
  const [newRows] = await pool.query("SELECT id FROM gigs WHERE first_run_id = ? AND workflow_state = 'discovered' ORDER BY id", [runId]);
  const newIds = (newRows as { id: number }[]).map((r) => r.id);
  if (newIds.length) { // these texts were written by the AI from web pages, so mark them for reviewers (FRD s.13)
    await pool.query("UPDATE gigs SET ai_generated_fields = JSON_ARRAY('short_description','overview','responsibilities','deliverables','requirements','proof_spec') WHERE id IN (?)", [newIds]);
  }

  progress.set(runId, 'classifying');
  for (const id of newIds) { try { await classifyGig(id); } catch (e) { await logError(runId, sourceId, 'classify', 'CLASSIFY_FAILED', `Gig ${id}: ${(e as Error).message}`); } }

  progress.set(runId, 'verifying');
  const v = await verifyMany(newIds, 'discovery');
  for (const f of v.failures) await logError(runId, sourceId, 'verify', 'VERIFY_FAILED', `Gig ${f.gigId}: ${f.message}`);
  await checkClaims(runId, newIds, `Found by ${label} (${found.model}) using its web search${found.queries.length ? `: ${found.queries.slice(0, 3).join('; ')}` : ''}. The descriptive text was written by AI from web pages; availability was decided by reading the real page.`);

  const c = imp.counts; const matched = c.unchanged + c.updated + c.held + c.conflict;
  const failed = c.failed + rejected + v.failures.length;
  const ok = c.created + matched;
  const status = failed === 0 ? 'succeeded' : ok > 0 ? 'partial' : 'failed';
  await pool.query(
    `UPDATE discovery_runs SET status=?, finished_at=NOW(3), found_count=?, created_count=?, updated_count=?, unchanged_count=?, duplicate_count=?, failed_count=?, error_summary=? WHERE id=?`,
    [status, found.candidates.length, c.created, c.updated, c.unchanged, matched, failed, failed ? `${failed} problem(s): see the errors list` : null, runId]);
  await pool.query("UPDATE sources SET health='healthy', health_message=NULL, last_health_check_at=NOW(3), last_successful_run_at=NOW(3) WHERE id=?", [sourceId]);
  await pool.query("INSERT INTO audit_log (entity_type, entity_id, action, actor_type, actor_user_id, details) VALUES ('discovery_run', ?, 'ai_sourcing', 'user', ?, ?)",
    [runId, input.userId, JSON.stringify({ provider: input.provider, model: found.model, queries: found.queries, ...c, rejected })]);
  progress.set(runId, 'done');
}
