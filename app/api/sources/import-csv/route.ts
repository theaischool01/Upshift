// ============================================================================
// UPSHIFT PLATFORM: Source #6 — Google Sheets URL & CSV Import API Route
// Protected by middleware.ts strictly for 'admin' role (/api/sources/*)
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { appStore } from '@/lib/store';
import { supabase, fetchSources } from '@/lib/supabase';
import { aiStage1Service } from '@/services/ai/stage1';
import {
  normalizeGoogleSheetCsvUrl,
  parseSheetCsvToCandidates,
} from '@/services/sources/google_sheets';
import {
  evaluateSourceHealth,
  getStoredRecentLogs,
  SourceFetchLogSummary,
} from '@/services/sources/health';
import { Gig, Source } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const GOOGLE_SHEETS_SOURCE_ID = 'b0000000-0000-0000-0000-000000000006';

async function ensureGoogleSheetsSource(sheetUrl?: string) {
  const now = new Date().toISOString();
  const sources = await fetchSources();
  let src = sources.find((s) => s.slug === 'google_sheets');

  if (supabase) {
    if (!src) {
      const insertRow = {
        id: GOOGLE_SHEETS_SOURCE_ID,
        name: 'Google Sheets / CSV',
        slug: 'google_sheets',
        base_url: sheetUrl || 'https://docs.google.com/spreadsheets',
        source_type: 'admin_csv_sheet',
        access_method: 'public_page',
        referral_url: null,
        referral_terms: 'Admin-curated gigs imported via Google Sheets URL or CSV upload (Source 6).',
        enabled: true,
        source_status: 'healthy',
        rate_limit_per_min: 30,
        last_fetched_at: now,
        last_successful_run: now,
        created_at: now,
        updated_at: now,
      };
      const { data } = await supabase.from('sources').upsert(insertRow, { onConflict: 'slug' }).select('*').single();
      if (data) src = data as any;
    } else if (sheetUrl) {
      await supabase
        .from('sources')
        .update({
          base_url: sheetUrl,
          last_fetched_at: now,
          last_successful_run: now,
          source_status: 'healthy',
          updated_at: now,
        })
        .eq('id', src.id);
      src = { ...src, base_url: sheetUrl };
    } else {
      await supabase
        .from('sources')
        .update({
          last_fetched_at: now,
          last_successful_run: now,
          source_status: 'healthy',
          updated_at: now,
        })
        .eq('id', src.id);
    }
  }

  if (!src) {
    src = appStore.getSources().find((s) => s.slug === 'google_sheets');
  }
  return src;
}

async function recordGoogleSheetsHealth(
  source: Source | undefined,
  params: {
    success: boolean;
    recordsFetched: number;
    candidates?: any[];
    error?: string;
    httpStatus?: number | null;
    blockedReason?: string | null;
    durationMs: number;
    startedAt: string;
  }
) {
  if (!source) return;
  const now = new Date().toISOString();
  const runId =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `f6000000-0000-0000-0000-${Date.now().toString().slice(-12)}`;

  const health = evaluateSourceHealth(source, {
    source_id: source.id,
    success: params.success,
    candidates: params.candidates || [],
    records_fetched: params.recordsFetched,
    error: params.error,
    timestamp: now,
    layer_used: 'csv',
    http_status: params.httpStatus ?? 200,
    duration_ms: params.durationMs,
    blocked_reason: params.blockedReason ?? null,
  });

  const logErrorMessage =
    health.status === 'healthy' ? null : `[${health.anomaly_code}] ${health.anomaly_summary}`;

  const logSummary: SourceFetchLogSummary = {
    run_id: runId,
    status: health.log_status,
    source_status: health.status,
    anomaly_code: health.anomaly_code,
    records_fetched: health.records_fetched,
    layer_used: 'csv',
    duration_ms: params.durationMs,
    http_status: params.httpStatus ?? 200,
    error_message: logErrorMessage,
    started_at: params.startedAt,
    completed_at: now,
  };

  const nextSettingsJson: Record<string, unknown> = {
    ...(source.settings_json || {}),
    health,
    recent_logs: [logSummary, ...getStoredRecentLogs(source)].slice(0, 10),
  };

  const isWorkingRun = params.success && params.recordsFetched > 0;
  const nextErrorDetails = health.status === 'healthy' ? null : health.anomaly_summary;

  appStore.updateSourceHealth(source.id, {
    source_status: health.status,
    error_details: nextErrorDetails,
    last_fetched_at: now,
    ...(isWorkingRun ? { last_successful_run: now } : {}),
    settings_json: nextSettingsJson,
  });

  appStore.recordSourceFetchLog({
    source_id: source.id,
    run_id: runId,
    status: health.log_status,
    records_fetched: health.records_fetched,
    error_message: logErrorMessage,
    started_at: params.startedAt,
    completed_at: now,
  });

  if (supabase) {
    const updatePayload: Record<string, unknown> = {
      source_status: health.status,
      error_details: nextErrorDetails,
      last_fetched_at: now,
      settings_json: nextSettingsJson,
      updated_at: now,
    };
    if (isWorkingRun) updatePayload.last_successful_run = now;

    await supabase.from('sources').update(updatePayload).eq('id', source.id);
    await supabase.from('source_fetch_logs').insert({
      source_id: source.id,
      run_id: runId,
      status: health.log_status,
      records_fetched: health.records_fetched,
      error_message: logErrorMessage,
      started_at: params.startedAt,
      completed_at: now,
    });
  }
}

export async function POST(request: NextRequest) {
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();
  try {
    const body = await request.json().catch(() => ({}));
    const rawSheetUrl = typeof body.sheetUrl === 'string' ? body.sheetUrl.trim() : '';
    const rawCsvText = typeof body.csvText === 'string' ? body.csvText : '';
    const saveUrl = body.saveUrl !== false;

    if (!rawSheetUrl && !rawCsvText.trim()) {
      return NextResponse.json(
        { success: false, error: 'Please provide a Google Sheets URL or upload a CSV file.' },
        { status: 400 }
      );
    }

    let csvText = rawCsvText;
    let resolvedCsvUrl = '';
    let fetchHttpStatus: number | null = 200;

    // 1. If a Google Sheet URL was provided, fetch its live CSV export
    if (rawSheetUrl) {
      if (!/^https?:\/\//i.test(rawSheetUrl)) {
        return NextResponse.json(
          { success: false, error: 'Sheet URL must start with http:// or https://' },
          { status: 400 }
        );
      }

      resolvedCsvUrl = normalizeGoogleSheetCsvUrl(rawSheetUrl);
      const res = await fetch(resolvedCsvUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; UpShiftBot/2.0)',
          Accept: 'text/csv,text/plain,*/*',
        },
        redirect: 'follow',
      });
      fetchHttpStatus = res.status;

      if (!res.ok) {
        const errMsg = `Could not download Google Sheet CSV (HTTP ${res.status}). Make sure sharing is set to "Anyone with the link → Viewer" or published to web as CSV.`;
        const existingSrc = (await fetchSources()).find((s) => s.slug === 'google_sheets');
        await recordGoogleSheetsHealth(existingSrc, {
          success: false,
          recordsFetched: 0,
          error: errMsg,
          httpStatus: res.status,
          blockedReason: res.status === 401 || res.status === 403 ? `Google Sheet sharing blocked (HTTP ${res.status})` : null,
          durationMs: Date.now() - startedMs,
          startedAt,
        });
        return NextResponse.json({ success: false, error: errMsg }, { status: 422 });
      }

      const ct = res.headers.get('content-type') || '';
      csvText = await res.text();
      if (ct.includes('text/html') && csvText.toLowerCase().includes('<html')) {
        const errMsg =
          'Google returned a login HTML page instead of CSV data. Set the sheet to "Anyone with the link → Viewer" (or File → Share → Publish to web → CSV).';
        const existingSrc = (await fetchSources()).find((s) => s.slug === 'google_sheets');
        await recordGoogleSheetsHealth(existingSrc, {
          success: false,
          recordsFetched: 0,
          error: errMsg,
          httpStatus: res.status,
          blockedReason: 'Login wall detected (Google Sheet not publicly shared)',
          durationMs: Date.now() - startedMs,
          startedAt,
        });
        return NextResponse.json({ success: false, error: errMsg }, { status: 422 });
      }
    }

    // 2. Parse CSV rows into normalized SourceCandidate[]
    const { candidates, skippedRows, totalRows } = parseSheetCsvToCandidates(csvText);

    if (candidates.length === 0) {
      const errMsg =
        'No valid gig rows found. Make sure your sheet has header columns including "title" (or "Title") and "origin_url" (or "URL" / "Link") with valid https:// URLs.';
      const existingSrc = (await fetchSources()).find((s) => s.slug === 'google_sheets');
      await recordGoogleSheetsHealth(existingSrc, {
        success: true,
        recordsFetched: 0,
        error: errMsg,
        httpStatus: fetchHttpStatus,
        durationMs: Date.now() - startedMs,
        startedAt,
      });
      return NextResponse.json({ success: false, error: errMsg }, { status: 422 });
    }

    // 3. Ensure Source #6 (google_sheets) exists in Supabase and save Sheet URL if requested
    const source = await ensureGoogleSheetsSource(saveUrl && rawSheetUrl ? rawSheetUrl : undefined);
    await recordGoogleSheetsHealth(source, {
      success: true,
      recordsFetched: candidates.length,
      candidates,
      httpStatus: fetchHttpStatus,
      durationMs: Date.now() - startedMs,
      startedAt,
    });
    const sourceId = source?.id || GOOGLE_SHEETS_SOURCE_ID;
    const sourceName = source?.name || 'Google Sheets / CSV';
    const now = new Date().toISOString();

    // 4. Batch deduplication against existing gigs in Supabase (across ALL sources by origin_url + external_gig_id)
    const existingUrls = new Set<string>();
    const existingExternalIds = new Set<string>();

    if (supabase) {
      for (let page = 0; page < 5; page++) {
        const from = page * 1000;
        const { data: existingRows } = await supabase
          .from('gigs')
          .select('origin_url, external_gig_id')
          .range(from, from + 999);

        if (!Array.isArray(existingRows) || existingRows.length === 0) break;
        for (const row of existingRows) {
          if (row.origin_url) existingUrls.add(row.origin_url);
          if (row.external_gig_id) existingExternalIds.add(row.external_gig_id);
        }
        if (existingRows.length < 1000) break;
      }
    } else {
      for (const g of appStore.getGigs()) {
        if (g.origin_url) existingUrls.add(g.origin_url);
        if (g.external_gig_id) existingExternalIds.add(g.external_gig_id);
      }
    }

    const freshCandidates = [];
    let skippedDuplicates = 0;
    for (const candidate of candidates) {
      if (existingUrls.has(candidate.origin_url) || existingExternalIds.has(candidate.external_gig_id)) {
        skippedDuplicates++;
        continue;
      }
      existingUrls.add(candidate.origin_url);
      existingExternalIds.add(candidate.external_gig_id);
      freshCandidates.push(candidate);
    }

    // 5. Batched AI Stage 1 Normalization (batches of 20 -> Groq -> Gemini -> rubric rules fallback)
    const stage1Results = await aiStage1Service.processBatch(freshCandidates, 20);
    const aiProviderBreakdown = { groq: 0, gemini: 0, rules_fallback: 0 };
    const newGigsCreated: Gig[] = [];
    const dbGigRows: Array<Record<string, unknown>> = [];
    const dbAiRunRows: Array<Record<string, unknown>> = [];

    for (let idx = 0; idx < freshCandidates.length; idx++) {
      const candidate = freshCandidates[idx];
      const stage1Result = stage1Results[idx];
      aiProviderBreakdown[stage1Result.providerUsed] =
        (aiProviderBreakdown[stage1Result.providerUsed] || 0) + 1;

      const gigId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `c0000000-0000-0000-0000-${Date.now().toString().slice(-12)}`;

      const newGig: Gig = {
        id: gigId,
        source_id: sourceId,
        source_name: sourceName,
        ...stage1Result.csvFields,
        title: candidate.title,
        origin_url: candidate.origin_url,
        company: (candidate.source_data?.company as string) || stage1Result.company || sourceName,
        level: stage1Result.level,
        opportunity_door: 'Digital Gigs',
        internal_status: 'ANALYZER_PENDING',
        verification_status: stage1Result.verificationStatus,
        publication_status: 'UNPUBLISHED',
        canonical_url: candidate.origin_url,
        last_checked_at: now,
        created_at: now,
        updated_at: now,
      };

      const aiRunRecord = {
        gig_id: newGig.id,
        stage: 1 as const,
        status: stage1Result.verificationStatus === 'NEEDS_REVIEW' ? ('needs_review' as const) : ('passed' as const),
        confidence: stage1Result.confidence,
        evidence: stage1Result.evidence,
        result_json: {
          module: stage1Result.module,
          secondary_module: stage1Result.secondaryModule,
          reason: stage1Result.reason,
          codename_hint_used: stage1Result.codenameHintUsed,
          warnings: stage1Result.warnings,
          missing_fields: stage1Result.missingFields,
          provider: stage1Result.providerUsed,
          imported_via: rawSheetUrl ? 'google_sheet_url' : 'csv_upload',
        },
      };

      appStore.recordAiRun(aiRunRecord);
      appStore.getGigs().unshift(newGig);
      newGigsCreated.push(newGig);

      dbGigRows.push({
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
        posted_at: newGig.posted_at,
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

      dbAiRunRows.push({
        gig_id: newGig.id,
        stage: aiRunRecord.stage,
        status: aiRunRecord.status,
        confidence: aiRunRecord.confidence,
        evidence: aiRunRecord.evidence,
        result_json: aiRunRecord.result_json,
      });
    }

    // 6. Chunked batch inserts into Supabase (100/chunk)
    if (supabase && dbGigRows.length > 0) {
      const CHUNK_SIZE = 100;
      for (let i = 0; i < dbGigRows.length; i += CHUNK_SIZE) {
        const gigChunk = dbGigRows.slice(i, i + CHUNK_SIZE);
        const aiChunk = dbAiRunRows.slice(i, i + CHUNK_SIZE);

        const { error: insertErr } = await supabase.from('gigs').insert(gigChunk);
        if (insertErr) {
          console.warn(`Supabase Google Sheet gig insert error (chunk ${i}):`, insertErr.message);
        } else {
          await supabase.from('ai_validation_runs').insert(aiChunk);
        }
      }

      await supabase.from('audit_logs').insert({
        actor_role: 'ADMIN',
        action: 'IMPORT_GOOGLE_SHEET_CSV',
        entity_type: 'source',
        entity_id: sourceId,
        details: {
          source_slug: 'google_sheets',
          sheet_url: rawSheetUrl || 'direct_csv_upload',
          total_rows: totalRows,
          new_gigs_created: newGigsCreated.length,
          skipped_duplicates: skippedDuplicates,
          skipped_invalid_rows: skippedRows,
          ai_provider_breakdown: aiProviderBreakdown,
        },
      });
    }

    return NextResponse.json({
      success: true,
      source: 'google_sheets',
      totalRows,
      totalFetched: candidates.length,
      newGigsCreated: newGigsCreated.length,
      skippedDuplicates,
      skippedInvalidRows: skippedRows,
      aiProviderBreakdown,
      resolvedCsvUrl: resolvedCsvUrl || undefined,
      gigs: newGigsCreated.slice(0, 20).map((g) => ({
        id: g.id,
        title: g.title,
        origin_url: g.origin_url,
        source_name: g.source_name,
      })),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Google Sheets / CSV import failed' },
      { status: 500 }
    );
  }
}
