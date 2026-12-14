// ============================================================================
// UPSHIFT PLATFORM: Live Pipeline & Automation Diagnostics / Execution API
// Queries real Supabase stats and triggers live AI gig health checks.
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { appStore } from '@/lib/store';
import { fetchAllGigs, fetchSources } from '@/lib/supabase';
import { runLiveGigHealthSweep } from '@/services/ai/gig_health';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const workflowId = (body.workflowId as string) || 'wf1_source_fetch';
    const timestamp = new Date().toISOString();
    let resultPayload: Record<string, unknown> = {};

    switch (workflowId) {
      case 'wf1_source_fetch': {
        const sources = await fetchSources();
        const enabled = sources.filter((s) => s.enabled);
        const healthy = enabled.filter((s) => s.source_status === 'healthy').length;
        const degraded = enabled.filter((s) => s.source_status === 'degraded').length;
        const unavailable = enabled.filter((s) => s.source_status === 'unavailable').length;

        resultPayload = {
          pipeline: 'Pipeline 1: 17-Source Discovery & Auto-Close',
          checkedAt: timestamp,
          totalConfiguredSources: sources.length,
          enabledSources: enabled.length,
          healthBreakdown: { healthy, degraded, unavailable },
          sources: sources.map((s) => ({
            name: s.name,
            slug: s.slug,
            status: s.source_status,
            lastFetched: s.last_fetched_at || 'Never',
            error: s.error_details || null,
          })),
          status: unavailable > 0 ? 'partial' : 'succeeded',
        };
        break;
      }

      case 'wf2_stage1_dedup': {
        const gigs = await fetchAllGigs();
        const byModule: Record<string, number> = { M1: 0, M2: 0, M3: 0, M4: 0, M5: 0, M6: 0, Unclassified: 0 };
        for (const g of gigs) {
          if (g.track_id && byModule[g.track_id] !== undefined) {
            byModule[g.track_id]++;
          } else {
            byModule.Unclassified++;
          }
        }
        const stage1Pending = gigs.filter((g) => g.internal_status === 'ANALYZER_PENDING').length;
        const stage1Failed = gigs.filter((g) => g.internal_status === 'AI_STAGE_1_FAILED').length;

        resultPayload = {
          pipeline: 'Pipeline 2: Stage 1 Normalization & Deduplication',
          checkedAt: timestamp,
          totalTrackedGigs: gigs.length,
          stagedInAnalyzerQueue: stage1Pending,
          stage1FlaggedForReview: stage1Failed,
          moduleDistribution: byModule,
          status: 'succeeded',
        };
        break;
      }

      case 'wf3_human_publish_gate': {
        const gigs = await fetchAllGigs();
        const analyzerQueue = gigs.filter((g) =>
          ['ANALYZER_PENDING', 'ANALYZER_IN_PROGRESS', 'DISCOVERED', 'ANALYZER_SUBMITTED', 'AI_STAGE_1_FAILED'].includes(
            g.internal_status
          )
        ).length;
        const reviewerQueue = gigs.filter((g) =>
          ['REVIEW_PENDING', 'APPROVED', 'NEEDS_REVIEW'].includes(g.internal_status)
        ).length;
        const publishReady = gigs.filter((g) => g.publication_status === 'PUBLISH_READY').length;
        const livePublic = gigs.filter((g) => g.publication_status === 'LIVE').length;
        const recentlyClosed = gigs.filter((g) => g.publication_status === 'RECENTLY_CLOSED').length;

        resultPayload = {
          pipeline: 'Pipeline 3: Human Verification & 10-Point Pre-Publish Gate',
          checkedAt: timestamp,
          analyzerQueueCount: analyzerQueue,
          reviewerQueueCount: reviewerQueue,
          publishReadyCount: publishReady,
          livePublicGigs: livePublic,
          recentlyClosedGigs: recentlyClosed,
          status: 'succeeded',
        };
        break;
      }

      case 'wf4_live_gig_health':
      case 'wf6_health_sweep': {
        const sweep = await runLiveGigHealthSweep({ limit: 25, useAi: true });
        resultPayload = {
          pipeline: 'Pipeline 4: Daily AI Live-Gig Health Check & Closed Sweep',
          executedAt: sweep.checkedAt,
          totalLiveGigs: sweep.totalLiveGigs,
          liveGigsChecked: sweep.checkedCount,
          activeCount: sweep.activeCount,
          pausedCount: sweep.pausedCount,
          movedToRecentlyClosed: sweep.stoppedClosedCount,
          needsReviewCount: sweep.needsReviewCount,
          verdicts: sweep.results.map((r) => ({
            title: r.title,
            verdict: r.new_verification_status,
            action: r.action_taken,
            provider: r.provider_used,
            confidence: r.confidence,
            evidence: r.evidence,
          })),
          status: 'succeeded',
        };
        break;
      }

      default:
        return NextResponse.json({ success: false, error: 'Unknown workflow identifier' }, { status: 400 });
    }

    appStore.logAudit(null, 'SYSTEM', 'EXECUTE_PIPELINE_CHECK', 'workflow', workflowId, {
      status: resultPayload.status,
      timestamp,
    });

    return NextResponse.json({
      success: true,
      workflowId,
      result: resultPayload,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Workflow error' },
      { status: 500 }
    );
  }
}
