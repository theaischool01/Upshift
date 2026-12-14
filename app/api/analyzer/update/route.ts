// ============================================================================
// UPSHIFT PLATFORM: Analyzer Gig Details Update API Route
// Protected by middleware.ts strictly for 'analyzer' and 'admin' roles.
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { appStore } from '@/lib/store';
import { fetchGigById, supabase } from '@/lib/supabase';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { gigId, analyzerId, edits } = body;

    if (!gigId || !edits || typeof edits !== 'object') {
      return NextResponse.json(
        { success: false, error: 'gigId and edits object are required' },
        { status: 400 }
      );
    }

    const gig = await fetchGigById(gigId);
    if (!gig) {
      return NextResponse.json({ success: false, error: 'Gig not found' }, { status: 404 });
    }

    const now = new Date().toISOString();
    const effectiveAnalyzerId = analyzerId || 'a0000000-0000-0000-0000-000000000002';

    const updatedFields = {
      title: typeof edits.title === 'string' && edits.title.trim() ? edits.title.trim() : gig.title,
      track_id: typeof edits.track_id === 'string' && edits.track_id.trim() ? edits.track_id.trim() : gig.track_id,
      payment_amount:
        edits.payment_amount !== undefined
          ? (typeof edits.payment_amount === 'string' && edits.payment_amount.trim() ? edits.payment_amount.trim() : null)
          : gig.payment_amount,
      level: typeof edits.level === 'string' && edits.level.trim() ? edits.level.trim() : gig.level,
      short_description:
        typeof edits.short_description === 'string' ? edits.short_description.trim() : gig.short_description,
      overview: typeof edits.overview === 'string' ? edits.overview.trim() : gig.overview,
      responsibilities:
        edits.responsibilities !== undefined
          ? (typeof edits.responsibilities === 'string' && edits.responsibilities.trim() ? edits.responsibilities.trim() : null)
          : gig.responsibilities,
      deliverables:
        edits.deliverables !== undefined
          ? (typeof edits.deliverables === 'string' && edits.deliverables.trim() ? edits.deliverables.trim() : null)
          : gig.deliverables,
      requirements:
        edits.requirements !== undefined
          ? (typeof edits.requirements === 'string' && edits.requirements.trim() ? edits.requirements.trim() : null)
          : gig.requirements,
      proof_spec:
        edits.proof_spec !== undefined
          ? (typeof edits.proof_spec === 'string' && edits.proof_spec.trim() ? edits.proof_spec.trim() : null)
          : gig.proof_spec,
      updated_at: now,
    };

    // Update in-memory store if present
    const localGig = appStore.getGigById(gigId);
    if (localGig) {
      Object.assign(localGig, updatedFields);
    }

    // Persist directly to Supabase
    if (supabase) {
      const { error: updateErr } = await supabase
        .from('gigs')
        .update(updatedFields)
        .eq('id', gigId);

      if (updateErr) {
        return NextResponse.json(
          { success: false, error: `Failed to save changes to database: ${updateErr.message}` },
          { status: 500 }
        );
      }

      await supabase.from('audit_logs').insert({
        actor_id: effectiveAnalyzerId,
        actor_role: 'ANALYZER',
        action: 'EDIT_GIG_DETAILS',
        entity_type: 'gig',
        entity_id: gigId,
        details: {
          title: updatedFields.title,
          updated_fields: Object.keys(edits),
        },
      });
    }

    const refreshed = await fetchGigById(gigId);

    return NextResponse.json({
      success: true,
      gig: refreshed || { ...gig, ...updatedFields },
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to update gig details' },
      { status: 500 }
    );
  }
}
