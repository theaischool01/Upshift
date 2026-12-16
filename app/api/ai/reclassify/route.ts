// ============================================================================
// UPSHIFT PLATFORM: Re-classify Rules-Fallback Gigs with Live AI (Groq -> Gemini)
// Fast single-batch (default 20 gigs) serverless route with parallel DB updates
// so every invocation finishes well within Vercel timeouts.
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { fetchAllGigs, supabase } from '@/lib/supabase';
import { appStore } from '@/lib/store';
import { aiStage1Service } from '@/services/ai/stage1';
import { SourceCandidate } from '@/services/sources/base';
import { Gig } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ANALYZER_STATUSES = [
  'ANALYZER_PENDING',
  'ANALYZER_IN_PROGRESS',
  'DISCOVERED',
  'DRAFT',
  'NEW_DISCOVERED',
  'IN_ANALYSIS',
  'CHANGES_REQUESTED',
];

function isRulesFallbackGig(g: Gig): boolean {
  const provider = g.latest_ai_stage1?.result_json?.provider;
  if (provider === 'rules_fallback') return true;
  if (!provider && g.latest_ai_stage1?.evidence?.startsWith('[Rubric Rules]')) return true;
  return false;
}

function gigToCandidate(g: Gig): SourceCandidate {
  return {
    external_gig_id: g.external_gig_id,
    title: g.title,
    origin_url: g.origin_url,
    raw_html: `<div class="gig"><h1>${g.title}</h1><p>${g.short_description || ''}</p><p>${g.overview || ''}</p><p>${g.deliverables || ''}</p><p>${g.requirements || ''}</p></div>`,
    source_data: {
      company: g.company,
      description: g.short_description,
      overview: g.overview,
      deliverables: g.deliverables,
      requirements: g.requirements,
      responsibilities: g.responsibilities,
      proof_spec: g.proof_spec,
      rate: g.payment_amount,
      type: g.compensation_type,
      min: g.min_amount,
      max: g.max_amount,
      currency: g.currency,
      posted_at: g.posted_at,
      level: g.level,
    },
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const limit = Math.min(Math.max(Number(body.limit) || 20, 1), 25);
    const sourceName = typeof body.sourceName === 'string' && body.sourceName !== 'all' ? body.sourceName : null;
    const requestedIds: string[] = Array.isArray(body.gigIds)
      ? body.gigIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0).slice(0, limit)
      : [];

    let batchGigs: Gig[] = [];
    let totalEligibleCount = 0;

    if (supabase && requestedIds.length > 0) {
      // Fast O(1) targeted lookup when UI passes exact fallback gig IDs
      const { data, error } = await supabase
        .from('gigs')
        .select('*')
        .in('id', requestedIds);

      if (error) {
        return NextResponse.json(
          { success: false, error: `Failed to fetch target gigs: ${error.message}` },
          { status: 500 }
        );
      }

      batchGigs = (data || []) as Gig[];
      totalEligibleCount = batchGigs.length;
    } else {
      const allGigs = await fetchAllGigs();
      const eligibleFallback = allGigs.filter((g) => {
        if (g.publication_status === 'RECENTLY_CLOSED' || g.internal_status === 'ARCHIVED') return false;
        if (!ANALYZER_STATUSES.includes(g.internal_status)) return false;
        if (sourceName && g.source_name !== sourceName) return false;
        return isRulesFallbackGig(g);
      });
      totalEligibleCount = eligibleFallback.length;
      batchGigs = eligibleFallback.slice(0, limit);
    }

    if (batchGigs.length === 0) {
      return NextResponse.json({
        success: true,
        processedCount: 0,
        upgradedCount: 0,
        stillFallbackCount: 0,
        remainingFallbackCount: 0,
        aiProviderBreakdown: { groq: 0, gemini: 0, rules_fallback: 0 },
        message: 'No rules-fallback gigs waiting for AI re-classification.',
      });
    }

    const candidates = batchGigs.map(gigToCandidate);
    const results = await aiStage1Service.processBatch(candidates, 20);
    const now = new Date().toISOString();
    const aiProviderBreakdown = { groq: 0, gemini: 0, rules_fallback: 0 };

    let upgradedCount = 0;
    let stillFallbackCount = 0;
    const upgradedItems: Array<{ gig: Gig; aiRunRecord: Record<string, unknown>; stage1: (typeof results)[number] }> = [];

    for (let i = 0; i < batchGigs.length; i++) {
      const gig = batchGigs[i];
      const stage1 = results[i];
      aiProviderBreakdown[stage1.providerUsed] = (aiProviderBreakdown[stage1.providerUsed] || 0) + 1;

      if (stage1.providerUsed === 'rules_fallback') {
        stillFallbackCount++;
        continue;
      }

      upgradedCount++;

      const aiRunRecord = {
        gig_id: gig.id,
        stage: 1 as const,
        status: stage1.verificationStatus === 'NEEDS_REVIEW' ? ('needs_review' as const) : ('passed' as const),
        confidence: stage1.confidence,
        evidence: stage1.evidence,
        result_json: {
          module: stage1.module,
          secondary_module: stage1.secondaryModule,
          reason: stage1.reason,
          codename_hint_used: stage1.codenameHintUsed,
          warnings: stage1.warnings,
          missing_fields: stage1.missingFields,
          provider: stage1.providerUsed,
        },
      };

      appStore.recordAiRun(aiRunRecord);
      const memGig = appStore.getGigById(gig.id);
      if (memGig) {
        memGig.track_id = stage1.module;
        memGig.level = stage1.level;
        memGig.verification_status = stage1.verificationStatus;
        memGig.updated_at = now;
      }

      upgradedItems.push({ gig, aiRunRecord, stage1 });
    }

    // Parallel DB updates so 20 rows finish in ~200ms instead of sequential seconds
    if (supabase && upgradedItems.length > 0) {
      const updateResults = await Promise.all(
        upgradedItems.map(async ({ gig, aiRunRecord, stage1 }) => {
          const { error: updErr } = await supabase!
            .from('gigs')
            .update({
              track_id: stage1.module,
              level: stage1.level,
              verification_status: stage1.verificationStatus,
              updated_at: now,
            })
            .eq('id', gig.id);

          if (updErr) {
            console.warn(`Re-classify gig update warning (${gig.id}):`, updErr.message);
            return null;
          }
          return aiRunRecord;
        })
      );

      const dbAiRunRows = updateResults.filter((r): r is Record<string, unknown> => r !== null);
      if (dbAiRunRows.length > 0) {
        const { error: aiErr } = await supabase.from('ai_validation_runs').insert(dbAiRunRows);
        if (aiErr) {
          console.warn('Re-classify ai_validation_runs insert warning:', aiErr.message);
        }
      }

      await supabase.from('audit_logs').insert({
        actor_role: 'ANALYZER',
        action: 'AI_RECLASSIFY_FALLBACK',
        entity_type: 'gig',
        entity_id: sourceName || 'analyzer_queue',
        details: {
          source_filter: sourceName || 'all',
          processed_count: batchGigs.length,
          upgraded_count: upgradedCount,
          still_fallback_count: stillFallbackCount,
          ai_provider_breakdown: aiProviderBreakdown,
        },
      });
    }

    const remainingFallbackCount = Math.max(0, totalEligibleCount - upgradedCount);

    return NextResponse.json({
      success: true,
      processedCount: batchGigs.length,
      upgradedCount,
      stillFallbackCount,
      remainingFallbackCount,
      aiProviderBreakdown,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'AI re-classification failed' },
      { status: 500 }
    );
  }
}
