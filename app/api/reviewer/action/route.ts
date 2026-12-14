// ============================================================================
// UPSHIFT PLATFORM: Reviewer Action & Pre-Publish Gate API Route
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { appStore } from '@/lib/store';
import { prePublishService } from '@/services/publishing';
import { fetchGigById, fetchSources, supabase } from '@/lib/supabase';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { gigId, reviewerId, action, comments, edits } = body;

    if (!gigId || !action) {
      return NextResponse.json({ success: false, error: 'gigId and action are required' }, { status: 400 });
    }

    const gig = await fetchGigById(gigId);
    if (!gig) {
      return NextResponse.json({ success: false, error: 'Gig not found' }, { status: 404 });
    }

    const effectiveReviewerId = reviewerId || 'a0000000-0000-0000-0000-000000000003'; // default reviewer profile

    // If action is PUBLISH, evaluate the 12-point Pre-Publish Validation Gate
    if (action === 'publish') {
      const sources = await fetchSources();
      const source = sources.find(s => s.id === gig.source_id);
      const gateResult = await prePublishService.evaluatePublishingGate(
        gig,
        gig.referral_record,
        source?.slug
      );

      if (!gateResult.canPublish) {
        return NextResponse.json({
          success: false,
          error: 'Pre-publish verification gate failed. Gig cannot be published.',
          blockingReasons: gateResult.reasons,
          checks: gateResult.checks,
        }, { status: 422 });
      }

      // Gate passed: publish gig to LIVE
      let updatedGig = gig;
      if (appStore.getGigById(gigId)) {
        updatedGig = appStore.performReviewerAction(
          gigId,
          effectiveReviewerId,
          'publish',
          comments || 'Approved and verified for publication.'
        ) || gig;
      }

      // Sync publish to Supabase if configured
      if (supabase) {
        try {
          await supabase.from('gigs').update({
            internal_status: 'PUBLISHED',
            verification_status: 'ACTIVE',
            publication_status: 'LIVE',
            published_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }).eq('id', gigId);

          await supabase.from('review_records').insert({
            gig_id: gigId,
            reviewer_id: effectiveReviewerId,
            action: 'approve',
            review_status: 'APPROVED',
            comments: comments || 'Approved for publication',
          });

          await supabase.from('publication_records').insert({
            gig_id: gigId,
            reviewer_id: effectiveReviewerId,
            publication_status: 'LIVE',
            snapshot_json: updatedGig,
            new_verification_status: 'ACTIVE',
            new_publication_status: 'LIVE',
            reason: comments || 'Published by reviewer',
          });

          await supabase.from('audit_logs').insert({
            actor_id: effectiveReviewerId,
            actor_role: 'REVIEWER',
            action: 'PUBLISH_GIG',
            entity_type: 'gig',
            entity_id: gigId,
            details: {
              title: gig.title,
              publication_status: 'LIVE',
              comments: comments || 'Published by reviewer',
            },
          });
        } catch (err) {
          console.warn('Supabase sync warning on publish:', err);
        }
      }

      const refreshed = await fetchGigById(gigId);

      return NextResponse.json({
        success: true,
        action: 'publish',
        gig: refreshed || updatedGig,
        gatePassed: true,
      });
    }

    // Reviewer standard actions: approve, reject, pause, stop
    if (['reject', 'pause', 'stop'].includes(action) && (!comments || comments.trim().length === 0)) {
      return NextResponse.json({
        success: false,
        error: `A mandatory reason or comment is required when performing ${action}.`,
      }, { status: 400 });
    }

    let updatedGig = gig;
    if (appStore.getGigById(gigId)) {
      updatedGig = appStore.performReviewerAction(
        gigId,
        effectiveReviewerId,
        action,
        comments,
        edits
      ) || gig;
    }

    // Sync standard reviewer action to Supabase
    if (supabase) {
      try {
        const newInternalStatus = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : gig.internal_status;
        const newVerificationStatus =
          action === 'approve'
            ? 'ACTIVE'
            : action === 'pause'
            ? 'PAUSED'
            : action === 'stop'
            ? 'STOPPED'
            : gig.verification_status;
        const newPubStatus =
          action === 'approve'
            ? 'PUBLISH_READY'
            : action === 'pause' || action === 'stop' || action === 'reject'
            ? 'RECENTLY_CLOSED'
            : gig.publication_status;

        await supabase.from('gigs').update({
          title: edits?.title || gig.title,
          track_id: edits?.track_id || gig.track_id,
          payment_amount: edits?.payment_amount || gig.payment_amount,
          internal_status: newInternalStatus,
          verification_status: newVerificationStatus,
          publication_status: newPubStatus,
          approved_by_reviewer_id: action === 'approve' ? effectiveReviewerId : gig.approved_by_reviewer_id,
          updated_at: new Date().toISOString(),
        }).eq('id', gigId);

        await supabase.from('review_records').insert({
          gig_id: gigId,
          reviewer_id: effectiveReviewerId,
          action,
          review_status: action.toUpperCase(),
          comments: comments || '',
        });

        await supabase.from('audit_logs').insert({
          actor_id: effectiveReviewerId,
          actor_role: 'REVIEWER',
          action: `REVIEWER_${String(action).toUpperCase()}`,
          entity_type: 'gig',
          entity_id: gigId,
          details: {
            title: edits?.title || gig.title,
            new_internal_status: newInternalStatus,
            new_publication_status: newPubStatus,
            comments: comments || '',
          },
        });
      } catch (err) {
        console.warn('Supabase sync warning on reviewer action:', err);
      }
    }

    const refreshed = await fetchGigById(gigId);

    return NextResponse.json({
      success: true,
      action,
      gig: refreshed || updatedGig,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Reviewer action error' },
      { status: 500 }
    );
  }
}
