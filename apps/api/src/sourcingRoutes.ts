import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool } from './db.js';
import { requireRole } from './auth.js';
import { PROVIDERS, fallbackFor, primaryProvider, providerConfigured, type ProviderKey } from './sourcing/providers.js';
import { providerAvailability, startSourcingRun, stageOf, fallbackRunOf } from './sourcing/run.js';

const body = z.object({
  providers: z.array(z.enum(['groq', 'gemini'])).min(1).max(2),
  keywords: z.string().trim().max(200).default(''),
  moduleIds: z.array(z.enum(['M1', 'M2', 'M3', 'M4', 'M5', 'M6'])).max(6).default([]),
  limit: z.coerce.number().int().min(1).max(25).default(10),
  useFallback: z.boolean().default(true), // if the chosen provider fails, let the other one take over
});
const idParam = z.object({ id: z.coerce.number().int().positive() });

export async function sourcingRoutes(app: FastifyInstance) {
  // A server restart would leave AI runs "running" forever: close them honestly.
  await pool.query(
    `UPDATE discovery_runs r JOIN sources s ON s.id = r.source_id
        SET r.status = 'failed', r.finished_at = NOW(3), r.error_summary = 'The server restarted while this run was in progress'
      WHERE r.status = 'running' AND s.adapter_key IN ('groq','gemini')`);

  // Which providers can be used right now? (never returns keys)
  app.get('/api/v1/sourcing/providers', { preHandler: requireRole() }, async () => {
    const [rows] = await pool.query("SELECT id, code, enablement, health, health_message, terms_reviewed_at, adapter_key FROM sources WHERE adapter_key IN ('groq','gemini') ORDER BY adapter_key");
    const data = (rows as any[]).map((s) => {
      const key = s.adapter_key as ProviderKey;
      const keyOk = providerConfigured(key);
      return { provider: key, label: PROVIDERS[key].label, sourceId: s.id, sourceCode: s.code, enabled: s.enablement === 'enabled', keyConfigured: keyOk,
        ready: s.enablement === 'enabled' && keyOk, health: s.health, healthMessage: s.health_message, termsReviewed: !!s.terms_reviewed_at };
    });
    const [[lim]] = (await pool.query("SELECT value FROM settings WHERE key_name = 'sourcing.max_candidates_per_run'")) as any;
    const primary = primaryProvider();
    return { data, primary, fallback: fallbackFor(primary), maxPerRun: Number(lim?.value ?? 10) };
  });

  // Start a run for each chosen provider. Returns at once (202); the page polls GET /runs/:id.
  app.post('/api/v1/sourcing/runs', { preHandler: requireRole('reviewer') }, async (req, reply) => {
    const p = body.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: p.error.issues[0]?.message ?? 'Invalid request' } });
    const user = req.user as { sub: string };
    const [[lim]] = (await pool.query("SELECT value FROM settings WHERE key_name = 'sourcing.max_candidates_per_run'")) as any;
    const limit = Math.min(p.data.limit, Number(lim?.value ?? 10));

    const providers = [...new Set(p.data.providers)];
    const problems: { provider: string; code: string; message: string }[] = [];
    for (const k of providers) {
      const a = await providerAvailability(k);
      if (!a.ok) problems.push({ provider: k, code: a.code, message: a.message });
    }
    if (problems.length) return reply.code(409).send({ error: { code: 'CANNOT_START', message: problems.map((x) => x.message).join(' '), details: problems } });

    const runs = [];
    for (const k of providers) {
      // Fallback only makes sense when the user picked one provider (with both, each already runs)
      const r = await startSourcingRun({ provider: k, keywords: p.data.keywords, moduleIds: p.data.moduleIds, limit, userId: Number(user.sub), useFallback: p.data.useFallback && providers.length === 1 });
      runs.push({ provider: k, label: PROVIDERS[k].label, runId: r.runId });
    }
    return reply.code(202).send({ runs });
  });

  // Recent AI sourcing runs
  app.get('/api/v1/sourcing/runs', { preHandler: requireRole() }, async () => {
    const [rows] = await pool.query(
      `SELECT r.id, s.code AS source_code, s.adapter_key AS provider, r.status, r.started_at, r.finished_at, r.found_count, r.created_count, r.failed_count
         FROM discovery_runs r JOIN sources s ON s.id = r.source_id WHERE s.adapter_key IN ('groq','gemini') ORDER BY r.id DESC LIMIT 20`);
    return { data: rows };
  });

  // One run: progress, the gigs it produced (with their validation result), and what was rejected or failed.
  app.get('/api/v1/sourcing/runs/:id', { preHandler: requireRole() }, async (req, reply) => {
    const p = idParam.safeParse(req.params);
    if (!p.success) return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: 'Invalid id' } });
    const [rr] = await pool.query(
      `SELECT r.*, s.code AS source_code, s.adapter_key AS provider FROM discovery_runs r JOIN sources s ON s.id = r.source_id WHERE r.id = ? AND s.adapter_key IN ('groq','gemini')`, [p.data.id]);
    const run = (rr as any[])[0];
    if (!run) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Sourcing run not found' } });
    const [gigs] = await pool.query(
      `SELECT g.id, g.title, g.origin_url, g.track_id, g.workflow_state, g.availability_status, g.verification_confidence, g.last_verified_at,
              g.duplicate_state, g.data_completeness, g.payment_amount, g.posted_at, g.posted_at_status, srg.is_new,
              v.http_status, v.access_restriction, v.availability_signal, v.reasons AS verification_reasons
         FROM sourcing_run_gigs srg JOIN gigs g ON g.id = srg.gig_id LEFT JOIN verifications v ON v.id = g.latest_verification_id
        WHERE srg.run_id = ? ORDER BY g.id`, [run.id]);
    const [errors] = await pool.query('SELECT id, stage, origin_url, error_code, message FROM discovery_errors WHERE run_id = ? ORDER BY id', [run.id]);
    return { run, stage: run.status === 'running' ? stageOf(run.id) ?? 'searching' : 'done', fallbackRunId: fallbackRunOf(run.id), gigs, errors };
  });
}
