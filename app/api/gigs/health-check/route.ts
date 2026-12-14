// ============================================================================
// UPSHIFT PLATFORM: Daily AI Live-Gig Health Check API Route
// Protected by middleware.ts (Admin/Reviewer sessions + Vercel Cron CRON_SECRET)
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { runLiveGigHealthSweep } from '@/services/ai/gig_health';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const gigId = typeof body.gigId === 'string' && body.gigId.trim() ? body.gigId.trim() : undefined;
    const limit = typeof body.limit === 'number' ? body.limit : 20;
    const useAi = body.useAi !== false;

    const report = await runLiveGigHealthSweep({ gigId, limit, useAi });
    return NextResponse.json(report);
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Live gig health check failed',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const gigId = request.nextUrl.searchParams.get('gigId') || undefined;
    const limitParam = request.nextUrl.searchParams.get('limit');
    const limit = limitParam ? Number(limitParam) || 20 : 20;

    const report = await runLiveGigHealthSweep({ gigId, limit, useAi: true });
    return NextResponse.json(report);
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Live gig health check failed',
      },
      { status: 500 }
    );
  }
}
