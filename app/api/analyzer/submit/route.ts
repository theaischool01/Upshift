// ============================================================================
// UPSHIFT PLATFORM: Analyzer Submission API Route (Direct Handoff to Reviewer)
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { appStore } from '@/lib/store';
import { fetchGigById, supabase } from '@/lib/supabase';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { gigId, analyzerId, referralData, edits } = body;

    if (!gigId) {
      return NextResponse.json({ success: false, error: 'gigId is required' }, { status: 400 });
    }

    const gig = await fetchGigById(gigId);
    if (!gig) {
      return NextResponse.json({ success: false, error: 'Gig not found' }, { status: 404 });
    }

    const referralApplicable = (referralData?.referral_applicable || 'Yes') as 'Yes' | 'No' | 'Unclear';
    const referralRequirement = (referralData?.referral_requirement || 'Optional') as 'Mandatory' | 'Optional';
    const referralId = referralData?.referral_id?.trim() || null;
    const referralUrl = referralData?.referral_url?.trim() || null;

    // Lightweight deterministic check (no AI Stage 2): if Mandatory, require referral ID or URL
    if (referralRequirement === 'Mandatory' && referralApplicable !== 'No' && !referralId && !referralUrl) {
      return NextResponse.json(
        {
          success: false,
          error: 'Referral Requirement is set to Mandatory — please provide a Referral ID or Referral Destination URL before submitting.',
        },
        { status: 400 }
      );
    }

    const effectiveAnalyzerId = analyzerId || 'a0000000-0000-0000-0000-000000000002';
    const now = new Date().toISOString();

    const referral = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `ref-${Date.now()}`,
      gig_id: gig.id,
      analyzer_id: effectiveAnalyzerId,
      referral_id: referralId,
      referral_url: referralUrl,
      referral_applicable: referralApplicable,
      referral_requirement: referralRequirement,
      terms_confirmed: Boolean(referralData?.terms_confirmed),
      analyzer_notes: referralData?.analyzer_notes || null,
      evidence_note: referralData?.evidence_note || null,
      submitted_at: now,
      updated_at: now,
    };

    // Update in-memory store if present
    if (appStore.getGigById(gigId)) {
      appStore.submitAnalyzerReferral(gigId, effectiveAnalyzerId, {
        referral_id: referralId || undefined,
        referral_url: referralUrl || undefined,
        referral_applicable: referralApplicable,
        referral_requirement: referralRequirement,
        terms_confirmed: Boolean(referralData?.terms_confirmed),
        analyzer_notes: referralData?.analyzer_notes || undefined,
        evidence_note: referralData?.evidence_note || undefined,
      });
      appStore.updateGigStatus(gig.id, 'REVIEW_PENDING', 'ACTIVE');
    }

    // Sync directly to Supabase: transition straight to REVIEW_PENDING (ACTIVE)
    if (supabase) {
      try {
        const gigUpdatePayload: Record<string, unknown> = {
          internal_status: 'REVIEW_PENDING',
          verification_status: 'ACTIVE',
          assigned_analyzer_id: effectiveAnalyzerId,
          updated_at: now,
        };

        if (edits && typeof edits === 'object') {
          if (typeof edits.title === 'string' && edits.title.trim()) gigUpdatePayload.title = edits.title.trim();
          if (typeof edits.track_id === 'string' && edits.track_id.trim()) gigUpdatePayload.track_id = edits.track_id.trim();
          if (edits.payment_amount !== undefined) {
            gigUpdatePayload.payment_amount =
              typeof edits.payment_amount === 'string' && edits.payment_amount.trim() ? edits.payment_amount.trim() : null;
          }
          if (typeof edits.level === 'string' && edits.level.trim()) gigUpdatePayload.level = edits.level.trim();
          if (typeof edits.short_description === 'string') gigUpdatePayload.short_description = edits.short_description.trim();
          if (typeof edits.overview === 'string') gigUpdatePayload.overview = edits.overview.trim();
          if (edits.responsibilities !== undefined) {
            gigUpdatePayload.responsibilities =
              typeof edits.responsibilities === 'string' && edits.responsibilities.trim() ? edits.responsibilities.trim() : null;
          }
          if (edits.deliverables !== undefined) {
            gigUpdatePayload.deliverables =
              typeof edits.deliverables === 'string' && edits.deliverables.trim() ? edits.deliverables.trim() : null;
          }
          if (edits.requirements !== undefined) {
            gigUpdatePayload.requirements =
              typeof edits.requirements === 'string' && edits.requirements.trim() ? edits.requirements.trim() : null;
          }
          if (edits.proof_spec !== undefined) {
            gigUpdatePayload.proof_spec =
              typeof edits.proof_spec === 'string' && edits.proof_spec.trim() ? edits.proof_spec.trim() : null;
          }
        }

        const { error: gigErr } = await supabase
          .from('gigs')
          .update(gigUpdatePayload)
          .eq('id', gig.id);

        if (gigErr) {
          console.warn('Supabase gig update warning:', gigErr.message);
        }

        const { error: refErr } = await supabase.from('referral_records').insert({
          id: referral.id,
          gig_id: gig.id,
          analyzer_id: effectiveAnalyzerId,
          referral_id: referral.referral_id,
          referral_url: referral.referral_url,
          referral_applicable: referral.referral_applicable,
          referral_requirement: referral.referral_requirement,
          terms_confirmed: referral.terms_confirmed,
          analyzer_notes: referral.analyzer_notes,
          evidence_note: referral.evidence_note,
        });

        if (refErr) {
          console.warn('Supabase referral insert warning:', refErr.message);
        }

        await supabase.from('audit_logs').insert({
          actor_id: effectiveAnalyzerId,
          actor_role: 'ANALYZER',
          action: 'SUBMIT_TO_REVIEWER',
          entity_type: 'gig',
          entity_id: gig.id,
          details: {
            title: gig.title,
            referral_id: referral.referral_id,
            referral_requirement: referral.referral_requirement,
            routed_to: 'REVIEW_PENDING',
          },
        });
      } catch (err) {
        console.warn('Supabase sync warning during analyzer submission:', err);
      }
    }

    return NextResponse.json({
      success: true,
      referral,
      internal_status: 'REVIEW_PENDING',
      verification_status: 'ACTIVE',
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Analyzer submission failed' },
      { status: 500 }
    );
  }
}
