// ============================================================================
// UPSHIFT PLATFORM: Source Fetch API Route (Vercel Serverless Single-Source)
// Supports both small LLM-enriched batches and fast full-board bulk ingestion
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { appStore } from '@/lib/store';
import { sourceRegistry } from '@/services/sources';
import {
  evaluateSourceHealth,
  getStoredRecentLogs,
  SourceFetchLogSummary,
  SourceHealthSnapshot,
} from '@/services/sources/health';
import {
  AutoClosedGigSummary,
  checkAutoCloseEligibility,
  findMissingActiveGigs,
  verifyListingUrlClosed,
} from '@/services/sources/auto_close';
import {
  detectGigChanges,
  ExistingGigSnapshot,
} from '@/services/sources/change_detector';
import { aiStage1Service } from '@/services/ai/stage1';
import { supabase, fetchSources } from '@/lib/supabase';
import { Gig } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function handleFetch(slug?: string) {
  const allSources = await fetchSources();
  let sourcesToFetch = allSources;
  if (slug) {
    sourcesToFetch = sourcesToFetch.filter(s => s.slug === slug);
  }

  const runStartedAt = new Date().toISOString();
  const runId =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `f0000000-0000-0000-0000-${Date.now().toString().slice(-12)}`;

  const { results, totalFetched, failures } = await sourceRegistry.runMultiSourceDiscovery(sourcesToFetch);

  const newGigsCreated: Gig[] = [];
  let skippedDuplicates = 0;
  let updatedGigsCount = 0;
  let flaggedChangedCount = 0;
  const updatedGigsSummary: Array<{ id: string; title: string; mode: 'auto_update' | 'flag_review'; summary: string }> = [];
  const aiProviderBreakdown = { groq: 0, gemini: 0, rules_fallback: 0 };
  const healthReports: Array<{ source_id: string; source_name: string; slug: string } & SourceHealthSnapshot> = [];
  const autoClosedGigs: AutoClosedGigSummary[] = [];

  for (const result of results) {
    const source = allSources.find(s => s.id === result.source_id);
    const now = new Date().toISOString();
    let sourceHealth: SourceHealthSnapshot | null = null;

    if (source) {
      const health = evaluateSourceHealth(source, result);
      sourceHealth = health;
      healthReports.push({
        source_id: source.id,
        source_name: source.name,
        slug: source.slug,
        ...health,
      });

      const logErrorMessage =
        health.status === 'healthy' ? null : `[${health.anomaly_code}] ${health.anomaly_summary}`;

      const logSummary: SourceFetchLogSummary = {
        run_id: runId,
        status: health.log_status,
        source_status: health.status,
        anomaly_code: health.anomaly_code,
        records_fetched: health.records_fetched,
        layer_used: health.layer_used,
        duration_ms: health.duration_ms,
        http_status: health.http_status,
        error_message: logErrorMessage,
        started_at: runStartedAt,
        completed_at: now,
      };

      const prevRecentLogs = getStoredRecentLogs(source);
      const nextSettingsJson: Record<string, unknown> = {
        ...(source.settings_json || {}),
        health,
        recent_logs: [logSummary, ...prevRecentLogs].slice(0, 10),
      };

      const isWorkingRun = result.success && health.records_fetched > 0;
      const nextErrorDetails = health.status === 'healthy' ? null : health.anomaly_summary;

      // Update local in-memory store
      appStore.updateSourceHealth(source.id, {
        source_status: health.status,
        error_details: nextErrorDetails,
        last_fetched_at: now,
        ...(isWorkingRun ? { last_successful_run: now } : {}),
        settings_json: nextSettingsJson,
      });

      appStore.recordSourceFetchLog({
        source_id: source.id,
        run_id: runId,
        status: health.log_status,
        records_fetched: health.records_fetched,
        error_message: logErrorMessage,
        started_at: runStartedAt,
        completed_at: now,
      });

      // Persist health status, diagnostics, and fetch log into Supabase
      if (supabase) {
        const sourceUpdate: Record<string, unknown> = {
          last_fetched_at: now,
          source_status: health.status,
          error_details: nextErrorDetails,
          settings_json: nextSettingsJson,
          updated_at: now,
        };
        if (isWorkingRun) {
          sourceUpdate.last_successful_run = now;
        }

        const { error: srcUpdateErr } = await supabase
          .from('sources')
          .update(sourceUpdate)
          .eq('id', source.id);

        if (srcUpdateErr) {
          console.warn(`Supabase source health update warning (${source.slug}):`, srcUpdateErr.message);
        }

        const { error: logErr } = await supabase.from('source_fetch_logs').insert({
          source_id: source.id,
          run_id: runId,
          status: health.log_status,
          records_fetched: health.records_fetched,
          error_message: logErrorMessage,
          started_at: runStartedAt,
          completed_at: now,
        });

        if (logErr) {
          console.warn(`Supabase source_fetch_logs insert warning (${source.slug}):`, logErr.message);
        }
      }

      // Surface silent-zero or anomaly warnings clearly in API failures array
      if (result.success && health.status === 'unavailable') {
        failures.push({
          sourceName: source.name,
          error: health.anomaly_summary,
        });
      }
    }

    if (!result.success || result.candidates.length === 0) continue;

    // 1. Batch deduplication + smart change detection query (1 paginated DB round-trip per source)
    const existingByUrl = new Map<string, ExistingGigSnapshot>();
    const existingByExternalId = new Map<string, ExistingGigSnapshot>();
    const seenBatchUrls = new Set<string>();
    const seenBatchExtIds = new Set<string>();

    if (supabase) {
      for (let page = 0; page < 5; page++) {
        const from = page * 1000;
        const { data: existingRows } = await supabase
          .from('gigs')
          .select(
            'id, origin_url, external_gig_id, title, payment_amount, compensation_type, min_amount, max_amount, currency, short_description, overview, deliverables, requirements, internal_status, publication_status, verification_status'
          )
          .eq('source_id', result.source_id)
          .range(from, from + 999);

        if (!Array.isArray(existingRows) || existingRows.length === 0) break;
        for (const row of existingRows as ExistingGigSnapshot[]) {
          if (row.origin_url) existingByUrl.set(row.origin_url, row);
          if (row.external_gig_id) existingByExternalId.set(row.external_gig_id, row);
        }
        if (existingRows.length < 1000) break;
      }
    } else {
      for (const g of appStore.getGigs()) {
        if (g.source_id !== result.source_id) continue;
        const snap: ExistingGigSnapshot = {
          id: g.id,
          origin_url: g.origin_url,
          external_gig_id: g.external_gig_id,
          title: g.title,
          payment_amount: g.payment_amount,
          compensation_type: g.compensation_type,
          min_amount: g.min_amount,
          max_amount: g.max_amount,
          currency: g.currency,
          short_description: g.short_description,
          overview: g.overview,
          deliverables: g.deliverables,
          requirements: g.requirements,
          internal_status: g.internal_status,
          publication_status: g.publication_status,
          verification_status: g.verification_status,
        };
        if (g.origin_url) existingByUrl.set(g.origin_url, snap);
        if (g.external_gig_id) existingByExternalId.set(g.external_gig_id, snap);
      }
    }

    // Filter out duplicates (both vs DB and within the same batch) and collect smart changes on existing gigs
    const freshCandidates = [];
    const pendingUpdates: Array<{
      existing: ExistingGigSnapshot;
      change: ReturnType<typeof detectGigChanges>;
    }> = [];

    for (const candidate of result.candidates) {
      if (seenBatchUrls.has(candidate.origin_url) || seenBatchExtIds.has(candidate.external_gig_id)) {
        skippedDuplicates++;
        continue;
      }
      seenBatchUrls.add(candidate.origin_url);
      seenBatchExtIds.add(candidate.external_gig_id);

      const matchedExisting =
        existingByUrl.get(candidate.origin_url) || existingByExternalId.get(candidate.external_gig_id);

      if (matchedExisting) {
        skippedDuplicates++;
        // Lightweight in-memory normalized diff (0 LLM calls)
        const fastNorm = aiStage1Service.processListingFast(candidate);
        const change = detectGigChanges(matchedExisting, {
          title: candidate.title,
          payment_amount: fastNorm.csvFields.payment_amount,
          compensation_type: fastNorm.csvFields.compensation_type,
          min_amount: fastNorm.csvFields.min_amount,
          max_amount: fastNorm.csvFields.max_amount,
          currency: fastNorm.csvFields.currency,
          short_description: fastNorm.csvFields.short_description,
          overview: fastNorm.csvFields.overview,
          deliverables: fastNorm.csvFields.deliverables,
          requirements: fastNorm.csvFields.requirements,
        });
        if (change.hasChanges && change.mode !== 'ignore') {
          pendingUpdates.push({ existing: matchedExisting, change });
        }
        continue;
      }

      freshCandidates.push(candidate);
    }

    // 1b. Apply detected source changes (parallel DB writes, capped safely at 40/run)
    if (pendingUpdates.length > 0) {
      const cappedUpdates = pendingUpdates.slice(0, 40);
      const changeAuditRows: Array<Record<string, unknown>> = [];

      await Promise.all(
        cappedUpdates.map(async ({ existing, change }) => {
          const payload = { ...change.updatePayload, updated_at: now, last_checked_at: now };

          // Keep in-memory store synced for local/test mode
          const memGig = appStore.getGigById(existing.id);
          if (memGig) {
            Object.assign(memGig, payload);
          }

          if (supabase) {
            const { error: updErr } = await supabase
              .from('gigs')
              .update(payload)
              .eq('id', existing.id);
            if (updErr) {
              console.warn(`Smart change update warning (${existing.id}):`, updErr.message);
              return;
            }
          }

          if (change.mode === 'auto_update') {
            updatedGigsCount++;
          } else if (change.mode === 'flag_review') {
            flaggedChangedCount++;
          }

          updatedGigsSummary.push({
            id: existing.id,
            title: existing.title,
            mode: change.mode as 'auto_update' | 'flag_review',
            summary: change.summary,
          });

          changeAuditRows.push({
            actor_role: 'SYSTEM',
            action:
              change.mode === 'auto_update'
                ? 'SOURCE_GIG_UPDATED'
                : 'SOURCE_GIG_CHANGED_NEEDS_REVIEW',
            entity_type: 'gig',
            entity_id: existing.id,
            details: {
              source: source?.slug || result.source_id,
              title: existing.title,
              mode: change.mode,
              changed_fields: change.changedFields,
              diffs: change.diffs,
            },
          });
        })
      );

      if (supabase && changeAuditRows.length > 0) {
        const { error: auditErr } = await supabase.from('audit_logs').insert(changeAuditRows);
        if (auditErr) {
          console.warn('Smart change audit_logs insert warning:', auditErr.message);
        }
      }
    }

    // 2. Batched AI Stage 1 Classification & Normalization (only on brand-new gigs)
    if (freshCandidates.length > 0) {
    const stage1Results = await aiStage1Service.processBatch(freshCandidates, 20);

    const dbGigRows: Array<Record<string, unknown>> = [];
    const dbAiRunRows: Array<Record<string, unknown>> = [];

    for (let idx = 0; idx < freshCandidates.length; idx++) {
      const candidate = freshCandidates[idx];
      const stage1Result = stage1Results[idx];
      aiProviderBreakdown[stage1Result.providerUsed] =
        (aiProviderBreakdown[stage1Result.providerUsed] || 0) + 1;

      const gigId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `c0000000-0000-0000-0000-${Date.now().toString().slice(-12)}`;

      const newGig: Gig = {
        id: gigId,
        source_id: result.source_id,
        source_name: source?.name || 'External Board',
        ...stage1Result.csvFields,
        title: candidate.title,
        origin_url: candidate.origin_url,
        company: (candidate.source_data?.company as string) || stage1Result.company || source?.name || 'Client',
        level: stage1Result.level,
        opportunity_door: 'Digital Gigs',
        internal_status: 'ANALYZER_PENDING',
        verification_status: stage1Result.verificationStatus,
        publication_status: 'UNPUBLISHED',
        canonical_url: candidate.origin_url,
        last_checked_at: now,
        created_at: now,
        updated_at: now,
      };

      const aiRunRecord = {
        gig_id: newGig.id,
        stage: 1 as const,
        status: stage1Result.verificationStatus === 'NEEDS_REVIEW' ? ('needs_review' as const) : ('passed' as const),
        confidence: stage1Result.confidence,
        evidence: stage1Result.evidence,
        result_json: {
          module: stage1Result.module,
          secondary_module: stage1Result.secondaryModule,
          reason: stage1Result.reason,
          codename_hint_used: stage1Result.codenameHintUsed,
          warnings: stage1Result.warnings,
          missing_fields: stage1Result.missingFields,
          provider: stage1Result.providerUsed,
        },
      };

      appStore.recordAiRun(aiRunRecord);
      appStore.getGigs().unshift(newGig);
      newGigsCreated.push(newGig);

      dbGigRows.push({
        id: newGig.id,
        source_id: newGig.source_id,
        external_gig_id: newGig.external_gig_id,
        title: newGig.title,
        track_id: newGig.track_id,
        payment_amount: newGig.payment_amount,
        compensation_type: newGig.compensation_type,
        min_amount: newGig.min_amount,
        max_amount: newGig.max_amount,
        currency: newGig.currency,
        priority: newGig.priority,
        is_featured: newGig.is_featured,
        is_local_business: newGig.is_local_business,
        posted_at: newGig.posted_at,
        company: newGig.company,
        origin_url: newGig.origin_url,
        canonical_url: newGig.canonical_url,
        opportunity_door: newGig.opportunity_door,
        level: newGig.level,
        short_description: newGig.short_description,
        overview: newGig.overview,
        responsibilities: newGig.responsibilities,
        deliverables: newGig.deliverables,
        requirements: newGig.requirements,
        proof_spec: newGig.proof_spec,
        internal_status: newGig.internal_status,
        verification_status: newGig.verification_status,
        publication_status: newGig.publication_status,
        last_checked_at: newGig.last_checked_at,
        created_at: newGig.created_at,
        updated_at: newGig.updated_at,
      });

      dbAiRunRows.push({
        gig_id: newGig.id,
        stage: aiRunRecord.stage,
        status: aiRunRecord.status,
        confidence: aiRunRecord.confidence,
        evidence: aiRunRecord.evidence,
        result_json: aiRunRecord.result_json,
      });
    }

    // 3. Chunked batch inserts into Supabase (100 rows per batch -> fast & reliable)
    if (supabase && dbGigRows.length > 0) {
      const CHUNK_SIZE = 100;
      for (let i = 0; i < dbGigRows.length; i += CHUNK_SIZE) {
        const gigChunk = dbGigRows.slice(i, i + CHUNK_SIZE);
        const aiChunk = dbAiRunRows.slice(i, i + CHUNK_SIZE);

        const { error: insertErr } = await supabase.from('gigs').insert(gigChunk);
        if (insertErr) {
          console.warn(`Supabase batch gig insert error (chunk ${i}):`, insertErr.message);
        } else {
          const { error: aiErr } = await supabase.from('ai_validation_runs').insert(aiChunk);
          if (aiErr) {
            console.warn(`Supabase batch ai_validation_runs insert error (chunk ${i}):`, aiErr.message);
          }
        }
      }
    }
    }

    // 4. Safe Auto-Close Reconciliation (Option B):
    // Move ALL disappeared active gigs (both LIVE & unpublished queue gigs) from a healthy full-board crawl to RECENTLY_CLOSED
    if (source && sourceHealth) {
      const eligibility = checkAutoCloseEligibility(source.slug, sourceHealth, result.candidates.length);

      if (eligibility.eligible) {
        type TrackedActiveGig = Pick<
          Gig,
          'id' | 'title' | 'external_gig_id' | 'origin_url' | 'publication_status' | 'internal_status'
        >;
        let activeGigsForSource: TrackedActiveGig[] = [];

        if (supabase) {
          for (let page = 0; page < 5; page++) {
            const from = page * 1000;
            const { data: activeRows } = await supabase
              .from('gigs')
              .select('id, title, external_gig_id, origin_url, publication_status, internal_status')
              .eq('source_id', source.id)
              .not('publication_status', 'in', '("RECENTLY_CLOSED","ARCHIVED")')
              .not('internal_status', 'in', '("ARCHIVED","REJECTED")')
              .range(from, from + 999);

            if (!Array.isArray(activeRows) || activeRows.length === 0) break;
            activeGigsForSource.push(...(activeRows as TrackedActiveGig[]));
            if (activeRows.length < 1000) break;
          }
        } else {
          activeGigsForSource = appStore
            .getGigs()
            .filter(
              (g) =>
                g.source_id === source.id &&
                g.publication_status !== 'RECENTLY_CLOSED' &&
                g.publication_status !== 'ARCHIVED' &&
                g.internal_status !== 'ARCHIVED' &&
                g.internal_status !== 'REJECTED'
            );
        }

        if (activeGigsForSource.length > 0) {
          const missingActive = findMissingActiveGigs(activeGigsForSource, result.candidates);
          const toClose: Array<{ gig: TrackedActiveGig; reason: string }> = [];

          if (eligibility.mode === 'full_board') {
            for (const g of missingActive) {
              toClose.push({
                gig: g,
                reason: `No longer present in ${source.name} full-board live sync (${result.candidates.length} active listings checked).`,
              });
            }
          } else if (eligibility.mode === 'verify_url' && missingActive.length > 0) {
            // Prioritize LIVE gigs first, then queue gigs; verify up to 15 per run on windowed APIs
            const prioritized = [...missingActive].sort((a, b) =>
              a.publication_status === 'LIVE' && b.publication_status !== 'LIVE'
                ? -1
                : b.publication_status === 'LIVE' && a.publication_status !== 'LIVE'
                ? 1
                : 0
            );
            const checks = await Promise.all(
              prioritized.slice(0, 15).map(async (g) => ({
                gig: g,
                check: await verifyListingUrlClosed(g.origin_url),
              }))
            );
            for (const item of checks) {
              if (item.check.closed) {
                toClose.push({ gig: item.gig, reason: item.check.reason });
              }
            }
          }

          if (toClose.length > 0) {
            // Update local in-memory store
            for (const { gig: expiredGig, reason } of toClose) {
              appStore.updateGigStatus(expiredGig.id, 'ARCHIVED', 'STOPPED', 'RECENTLY_CLOSED');
              appStore.logAudit(null, 'SYSTEM', 'AUTO_CLOSE_MISSING_FROM_SOURCE', 'gig', expiredGig.id, {
                source_slug: source.slug,
                external_gig_id: expiredGig.external_gig_id,
                origin_url: expiredGig.origin_url,
                previous_publication_status: expiredGig.publication_status,
                previous_internal_status: expiredGig.internal_status,
                reason,
              });
            }

            // Batch-update Supabase in chunks of 50 (fast even when 30-100 gigs expire at once)
            const closedIds = new Set<string>();
            if (supabase) {
              const CLOSE_CHUNK = 50;
              for (let i = 0; i < toClose.length; i += CLOSE_CHUNK) {
                const chunk = toClose.slice(i, i + CLOSE_CHUNK);
                const ids = chunk.map((item) => item.gig.id);

                const { error: closeErr } = await supabase
                  .from('gigs')
                  .update({
                    publication_status: 'RECENTLY_CLOSED',
                    verification_status: 'STOPPED',
                    internal_status: 'ARCHIVED',
                    last_checked_at: now,
                    updated_at: now,
                  })
                  .in('id', ids);

                if (closeErr) {
                  console.warn(`Supabase batch auto-close update warning (chunk ${i}):`, closeErr.message);
                  continue;
                }

                for (const id of ids) closedIds.add(id);

                const auditRows = chunk.map(({ gig: expiredGig, reason }) => ({
                  actor_role: 'SYSTEM',
                  action: 'AUTO_CLOSE_MISSING_FROM_SOURCE',
                  entity_type: 'gig',
                  entity_id: expiredGig.id,
                  details: {
                    title: expiredGig.title,
                    source_slug: source.slug,
                    external_gig_id: expiredGig.external_gig_id,
                    origin_url: expiredGig.origin_url,
                    previous_publication_status: expiredGig.publication_status,
                    previous_internal_status: expiredGig.internal_status,
                    reason,
                  },
                }));

                const { error: auditErr } = await supabase.from('audit_logs').insert(auditRows);
                if (auditErr) {
                  console.warn(`Supabase batch auto-close audit log warning (chunk ${i}):`, auditErr.message);
                }
              }
            } else {
              for (const item of toClose) closedIds.add(item.gig.id);
            }

            for (const { gig: expiredGig, reason } of toClose) {
              if (!closedIds.has(expiredGig.id)) continue;
              autoClosedGigs.push({
                id: expiredGig.id,
                title: expiredGig.title,
                external_gig_id: expiredGig.external_gig_id,
                source_name: source.name,
                source_slug: source.slug,
                previous_publication_status: expiredGig.publication_status,
                previous_internal_status: expiredGig.internal_status,
                reason,
              });
            }
          }
        }
      }
    }
  }

  if (supabase && healthReports.length > 0) {
    await supabase.from('audit_logs').insert({
      actor_role: 'SYSTEM',
      action: 'SOURCE_DISCOVERY_RUN',
      entity_type: 'source',
      entity_id: slug || 'all_sources',
      details: {
        source: slug || 'all',
        total_fetched: totalFetched,
        new_gigs_created: newGigsCreated.length,
        skipped_duplicates: skippedDuplicates,
        updated_gigs: updatedGigsCount,
        flagged_changed_gigs: flaggedChangedCount,
        auto_closed: autoClosedGigs.length,
        ai_provider_breakdown: aiProviderBreakdown,
        failures: failures.length,
      },
    });
  }

  return {
    success: true,
    source: slug || 'all',
    totalFetched,
    newGigsCreated: newGigsCreated.length,
    skippedDuplicates,
    updatedGigsCount,
    flaggedChangedCount,
    updatedGigs: updatedGigsSummary.slice(0, 15),
    autoClosedCount: autoClosedGigs.length,
    autoClosedGigs,
    aiProviderBreakdown,
    healthReports,
    gigs: newGigsCreated.slice(0, 20).map(g => ({
      id: g.id,
      title: g.title,
      origin_url: g.origin_url,
      company: g.company,
      source_name: g.source_name,
    })),
    failures,
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const slug = (body.slug as string | undefined) || request.nextUrl.searchParams.get('slug') || undefined;
    const result = await handleFetch(slug);
    return NextResponse.json(result);
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Unknown error during fetch' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const slug = request.nextUrl.searchParams.get('slug') || undefined;
    const result = await handleFetch(slug);
    return NextResponse.json(result);
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Unknown error during fetch' },
      { status: 500 }
    );
  }
}
