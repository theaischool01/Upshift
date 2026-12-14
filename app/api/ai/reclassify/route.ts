// ============================================================================
// UPSHIFT PLATFORM: Re-classify Rules-Fallback Gigs with Live AI (Groq -> Gemini)
// Upgrades ANALYZER_PENDING gigs classified by rules_fallback in batches of 20.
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
    const limit = Math.min(Math.max(Number(body.limit) || 60, 1), 120);
    const sourceName = typeof body.sourceName === 'string' && body.sourceName !== 'all' ? body.sourceName : null;

    const allGigs = await fetchAllGigs();
    const eligibleFallback = allGigs.filter((g) => {
      if (g.publication_status === 'RECENTLY_CLOSED' || g.internal_status === 'ARCHIVED') return false;
      if (!['ANALYZER_PENDING', 'DRAFT', 'NEW_DISCOVERED', 'IN_ANALYSIS', 'CHANGES_REQUESTED'].includes(g.internal_status)) {
        return false;
      }
      if (sourceName && g.source_name !== sourceName) return false;
      return isRulesFallbackGig(g);
    });

    if (eligibleFallback.length === 0) {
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

    const batchGigs = eligibleFallback.slice(0, limit);
    const candidates = batchGigs.map(gigToCandidate);

    const results = await aiStage1Service.processBatch(candidates, 20);
    const now = new Date().toISOString();
    const aiProviderBreakdown = { groq: 0, gemini: 0, rules_fallback: 0 };

    let upgradedCount = 0;
    let stillFallbackCount = 0;
    const dbAiRunRows: Array<Record<string, unknown>> = [];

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
        memGig.verification_status = stage1.verificationStatus;
        memGig.updated_at = now;
      }

      if (supabase) {
        const { error: updErr } = await supabase
          .from('gigs')
          .update({
            track_id: stage1.module,
            verification_status: stage1.verificationStatus,
            updated_at: now,
          })
          .eq('id', gig.id);

        if (updErr) {
          console.warn(`Re-classify gig update warning (${gig.id}):`, updErr.message);
        } else {
          dbAiRunRows.push({
            gig_id: gig.id,
            stage: aiRunRecord.stage,
            status: aiRunRecord.status,
            confidence: aiRunRecord.confidence,
            evidence: aiRunRecord.evidence,
            result_json: aiRunRecord.result_json,
          });
        }
      }
    }

    if (supabase && dbAiRunRows.length > 0) {
      const { error: aiErr } = await supabase.from('ai_validation_runs').insert(dbAiRunRows);
      if (aiErr) {
        console.warn('Re-classify ai_validation_runs insert warning:', aiErr.message);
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

    const remainingFallbackCount = Math.max(0, eligibleFallback.length - upgradedCount);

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
