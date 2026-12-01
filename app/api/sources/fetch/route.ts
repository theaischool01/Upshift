// ============================================================================
// UPSHIFT PLATFORM: Source Fetch API Route (Vercel Serverless Single-Source)
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { appStore } from '@/lib/store';
import { sourceRegistry } from '@/services/sources';
import { aiStage1Service } from '@/services/ai/stage1';
import { supabase, fetchSources } from '@/lib/supabase';
import { Gig } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function handleFetch(slug?: string) {
  const allSources = await fetchSources();
  let sourcesToFetch = allSources;
  if (slug) {
    sourcesToFetch = sourcesToFetch.filter(s => s.slug === slug);
  }

  const { results, totalFetched, failures } = await sourceRegistry.runMultiSourceDiscovery(sourcesToFetch);

  const newGigsCreated: Gig[] = [];
  let skippedDuplicates = 0;

  for (const result of results) {
    if (!result.success) continue;

    const source = allSources.find(s => s.id === result.source_id);

    // Update source timestamps in Supabase
    if (supabase && source) {
      const now = new Date().toISOString();
      await supabase
        .from('sources')
        .update({
          last_fetched_at: now,
          last_successful_run: now,
          source_status: 'healthy',
          updated_at: now,
        })
        .eq('id', source.id);
    }

    for (const candidate of result.candidates) {
      // Deduplication check: Supabase is the single source of truth when configured
      let isDuplicate = false;
      if (supabase) {
        const { data: dbExisting } = await supabase
          .from('gigs')
          .select('id')
          .or(`origin_url.eq.${candidate.origin_url},external_gig_id.eq.${candidate.external_gig_id}`)
          .limit(1)
          .maybeSingle();

        if (dbExisting) {
          isDuplicate = true;
        }
      } else {
        const localExisting = appStore.getGigs().find(
          g => g.external_gig_id === candidate.external_gig_id || g.origin_url === candidate.origin_url
        );
        if (localExisting) isDuplicate = true;
      }

      if (isDuplicate) {
        skippedDuplicates++;
        appStore.logAudit(null, 'SYSTEM', 'DEDUP_SKIPPED', 'gig', candidate.external_gig_id, {
          external_id: candidate.external_gig_id,
          origin_url: candidate.origin_url,
        });
        continue;
      }

      // Run AI Stage 1 extraction & classification
      const stage1Result = await aiStage1Service.processListing(candidate);

      const gigId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `c0000000-0000-0000-0000-${Date.now().toString().slice(-12)}`;

      const now = new Date().toISOString();
      const newGig: Gig = {
        id: gigId,
        source_id: result.source_id,
        source_name: source?.name || 'External Board',
        ...stage1Result.csvFields,
        title: candidate.title,
        origin_url: candidate.origin_url,
        company: (candidate.source_data?.company as string) || stage1Result.company || source?.name || 'Client',
        level: stage1Result.level,
        opportunity_door: 'Digital Gigs',
        internal_status: stage1Result.verificationStatus === 'NEEDS_REVIEW' ? 'AI_STAGE_1_FAILED' : 'ANALYZER_PENDING',
        verification_status: stage1Result.verificationStatus,
        publication_status: 'UNPUBLISHED',
        canonical_url: candidate.origin_url,
        last_checked_at: now,
        created_at: now,
        updated_at: now,
      };

      // Record AI Stage 1 run
      const aiRunRecord = {
        gig_id: newGig.id,
        stage: 1 as const,
        status: stage1Result.verificationStatus === 'NEEDS_REVIEW' ? ('needs_review' as const) : ('passed' as const),
        confidence: stage1Result.confidence,
        evidence: stage1Result.evidence,
        result_json: {
          module: stage1Result.module,
          warnings: stage1Result.warnings,
          missing_fields: stage1Result.missingFields,
        },
      };
      appStore.recordAiRun(aiRunRecord);

      // Sync to Supabase if configured
      if (supabase) {
        try {
          const { error: insertErr } = await supabase.from('gigs').insert({
            id: newGig.id,
            source_id: newGig.source_id,
            external_gig_id: newGig.external_gig_id,
            title: newGig.title,
            track_id: newGig.track_id,
            payment_amount: newGig.payment_amount,
            compensation_type: newGig.compensation_type,
            min_amount: newGig.min_amount,
            max_amount: newGig.max_amount,
            currency: newGig.currency,
            priority: newGig.priority,
            is_featured: newGig.is_featured,
            is_local_business: newGig.is_local_business,
            company: newGig.company,
            origin_url: newGig.origin_url,
            canonical_url: newGig.canonical_url,
            opportunity_door: newGig.opportunity_door,
            level: newGig.level,
            short_description: newGig.short_description,
            overview: newGig.overview,
            responsibilities: newGig.responsibilities,
            deliverables: newGig.deliverables,
            requirements: newGig.requirements,
            proof_spec: newGig.proof_spec,
            internal_status: newGig.internal_status,
            verification_status: newGig.verification_status,
            publication_status: newGig.publication_status,
            last_checked_at: newGig.last_checked_at,
            created_at: newGig.created_at,
            updated_at: newGig.updated_at,
          });

          if (insertErr) {
            console.warn('Supabase gig insert error:', insertErr.message);
          } else {
            await supabase.from('ai_validation_runs').insert({
              gig_id: newGig.id,
              stage: aiRunRecord.stage,
              status: aiRunRecord.status,
              confidence: aiRunRecord.confidence,
              evidence: aiRunRecord.evidence,
              result_json: aiRunRecord.result_json,
            });
          }
        } catch (err) {
          console.warn('Supabase sync warning during fetch:', err);
        }
      }

      // Insert gig into local store
      appStore.getGigs().unshift(newGig);
      newGigsCreated.push(newGig);

      appStore.logAudit(null, 'SYSTEM', 'INGEST_GIG', 'gig', newGig.id, {
        title: newGig.title,
        module: newGig.track_id,
        confidence: stage1Result.confidence,
      });
    }
  }

  return {
    success: true,
    source: slug || 'all',
    totalFetched,
    newGigsCreated: newGigsCreated.length,
    skippedDuplicates,
    gigs: newGigsCreated.map(g => ({
      id: g.id,
      title: g.title,
      origin_url: g.origin_url,
      company: g.company,
      source_name: g.source_name,
    })),
    failures,
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const slug = (body.slug as string | undefined) || request.nextUrl.searchParams.get('slug') || undefined;
    const result = await handleFetch(slug);
    return NextResponse.json(result);
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Unknown error during fetch' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const slug = request.nextUrl.searchParams.get('slug') || undefined;
    const result = await handleFetch(slug);
    return NextResponse.json(result);
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Unknown error during fetch' },
      { status: 500 }
    );
  }
}
