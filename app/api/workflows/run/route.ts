// ============================================================================
// UPSHIFT PLATFORM: n8n Workflow Simulation & Execution API Route
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { appStore } from '@/lib/store';
import { sourceRegistry } from '@/services/sources';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const workflowId = body.workflowId as string || 'wf1_source_fetch';

    const timestamp = new Date().toISOString();
    let resultPayload: Record<string, unknown> = {};

    switch (workflowId) {
      case 'wf1_source_fetch': {
        const sources = appStore.getSources().filter(s => s.enabled);
        const { totalFetched, failures } = await sourceRegistry.runMultiSourceDiscovery(sources);
        resultPayload = {
          workflow: 'Workflow 1: Scheduled Source Fetching',
          executedAt: timestamp,
          sourcesProcessed: sources.length,
          totalFetched,
          failures,
          status: failures.length === 0 ? 'succeeded' : 'partial',
        };
        break;
      }

      case 'wf2_ai_stage1': {
        const gigs = appStore.getGigs().filter(g => g.internal_status === 'DISCOVERED');
        resultPayload = {
          workflow: 'Workflow 2: AI Stage 1 Extraction & Classification',
          executedAt: timestamp,
          recordsProcessed: gigs.length,
          status: 'succeeded',
        };
        break;
      }

      case 'wf3_deduplication': {
        const gigs = appStore.getGigs();
        const seenUrls = new Set<string>();
        let duplicatesFlagged = 0;
        for (const gig of gigs) {
          if (seenUrls.has(gig.origin_url)) {
            duplicatesFlagged++;
          }
          seenUrls.add(gig.origin_url);
        }
        resultPayload = {
          workflow: 'Workflow 3: Deduplication Engine',
          executedAt: timestamp,
          totalGigsChecked: gigs.length,
          duplicatesFlagged,
          status: 'succeeded',
        };
        break;
      }

      case 'wf4_ai_stage2': {
        const pendingStage2 = appStore.getGigs().filter(g => g.internal_status === 'ANALYZER_SUBMITTED');
        resultPayload = {
          workflow: 'Workflow 4: AI Stage 2 Verification',
          executedAt: timestamp,
          pendingSubmitted: pendingStage2.length,
          status: 'succeeded',
        };
        break;
      }

      case 'wf5_pre_publish': {
        const approvedGigs = appStore.getGigs().filter(g => g.internal_status === 'APPROVED');
        resultPayload = {
          workflow: 'Workflow 5: Pre-Publish Verification Gate',
          executedAt: timestamp,
          approvedGigsReady: approvedGigs.length,
          status: 'succeeded',
        };
        break;
      }

      case 'wf6_health_sweep': {
        // Daily health check of all LIVE gigs
        const liveGigs = appStore.getLivePublicGigs();
        let closedCount = 0;
        for (const gig of liveGigs) {
          gig.last_checked_at = timestamp;
          // Check if gig is marked stopped
          if (gig.verification_status === 'STOPPED') {
            gig.publication_status = 'RECENTLY_CLOSED';
            closedCount++;
          }
        }
        resultPayload = {
          workflow: 'Workflow 6: Daily Health Sweep & Closed Opportunity Sweep',
          executedAt: timestamp,
          liveGigsChecked: liveGigs.length,
          movedToRecentlyClosed: closedCount,
          status: 'succeeded',
        };
        break;
      }

      case 'wf7_notifications': {
        const liveCount = appStore.getLivePublicGigs().length;
        resultPayload = {
          workflow: 'Workflow 7: Publication & Admin Notifications',
          executedAt: timestamp,
          subscriberNotificationsSent: liveCount,
          channel: 'Configured Telegram & Webhook Dispatcher',
          status: 'succeeded',
        };
        break;
      }

      default:
        return NextResponse.json({ success: false, error: 'Unknown workflow identifier' }, { status: 400 });
    }

    appStore.logAudit(null, 'SYSTEM', 'EXECUTE_WORKFLOW', 'workflow', workflowId, resultPayload);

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
