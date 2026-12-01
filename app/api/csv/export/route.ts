// ============================================================================
// UPSHIFT PLATFORM: 19-Column CSV Export API Route
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { appStore } from '@/lib/store';
import { exportGigsTo19ColumnCsv } from '@/lib/csv';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const scope = searchParams.get('scope') || 'approved'; // approved | live | all

  let gigs = appStore.getGigs();

  if (scope === 'live') {
    gigs = gigs.filter(g => g.publication_status === 'LIVE');
  } else if (scope === 'approved') {
    gigs = gigs.filter(g =>
      ['APPROVED', 'PUBLISH_READY', 'PUBLISHED'].includes(g.internal_status) ||
      g.publication_status === 'LIVE'
    );
  }

  const csvContent = exportGigsTo19ColumnCsv(gigs);

  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="upshift_gigs_${scope}_${new Date().toISOString().split('T')[0]}.csv"`,
    },
  });
}
