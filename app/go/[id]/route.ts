// ============================================================================
// UPSHIFT PLATFORM: /go/[id] Apply Redirect & Click Attribution Route
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { appStore } from '@/lib/store';
import { fetchGigById, supabase } from '@/lib/supabase';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const gig = await fetchGigById(id);

  // 1. Validate the gig exists and is LIVE
  if (!gig) {
    return new NextResponse('Opportunity not found', { status: 404 });
  }

  if (gig.publication_status !== 'LIVE') {
    return new NextResponse('This opportunity is no longer publicly accepting applications.', {
      status: 410,
    });
  }

  // 2. Determine target destination: referral URL if available, else origin URL
  const destinationUrl = gig.referral_record?.referral_url || gig.origin_url;

  // 3. Record click in gig_clicks
  const userAgent = request.headers.get('user-agent') || undefined;
  const forwardedFor = request.headers.get('x-forwarded-for') || undefined;
  appStore.recordClick(gig.id, destinationUrl, userAgent, forwardedFor);

  if (supabase) {
    try {
      await supabase.from('gig_clicks').insert({
        gig_id: gig.id,
        destination_url: destinationUrl,
        user_agent: userAgent,
        ip_address: forwardedFor,
      });
    } catch (err) {
      console.warn('Supabase click sync warning:', err);
    }
  }

  // 4. HTTP 302 redirect
  return NextResponse.redirect(destinationUrl, { status: 302 });
}
