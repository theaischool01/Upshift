'use client';

import { useState, useEffect, useRef } from 'react';
import { appStore } from '@/lib/store';
import { fetchSources, fetchSourceFetchLogs } from '@/lib/supabase';
import {
  getStoredSourceHealth,
  getStoredRecentLogs,
  SourceFetchLogSummary,
  SourceHealthSnapshot,
} from '@/services/sources/health';
import { Source, SourceFetchLog, SourceStatus } from '@/types';

const SAMPLE_CSV_TEMPLATE = `title,origin_url,payment_amount,company,track_id,level,short_description,overview,requirements,responsibilities,deliverables,proof_spec,posted_at
"AI Prompt Evaluation Specialist","https://example.com/gigs/ai-prompt-eval","$40 - $65 / hr","Partner AI Lab","M3","Intermediate","Evaluate LLM prompt responses for accuracy and safety.","Remote freelance role evaluating frontier AI outputs across real-world reasoning tasks.","Strong English writing | Attention to detail | Experience with AI tools","Review prompt-response pairs | Grade factuality and safety | Provide structured feedback","Daily evaluated prompt batches | Quality rubric scorecards","Screenshot of submitted application","2026-12-08"
"Full-Stack Next.js AI Workflow Builder","https://example.com/gigs/nextjs-ai-builder","$75 / hr","Studio Client","M4","Expert","Build interactive AI web apps using Next.js and Supabase.","Build production-ready web tools powered by modern LLM APIs for end-users.","Next.js & TypeScript | Supabase | REST APIs","Build responsive UI components | Integrate AI APIs | Deploy on Vercel","Working web application | GitHub repository","Live demo URL or GitHub link","2026-12-08"`;

function getHealthBadgeStyle(status: SourceStatus): { className: string; label: string } {
  switch (status) {
    case 'healthy':
      return {
        className: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
        label: '● Healthy',
      };
    case 'degraded':
      return {
        className: 'bg-amber-50 text-amber-800 border border-amber-300',
        label: '▲ Degraded',
      };
    case 'unavailable':
      return {
        className: 'bg-rose-50 text-rose-800 border border-rose-300',
        label: '✕ Unavailable',
      };
    case 'manual_only':
      return {
        className: 'bg-slate-100 text-slate-700 border border-slate-300',
        label: 'Manual Only',
      };
    default:
      return {
        className: 'bg-gray-100 text-gray-700 border border-gray-200',
        label: String(status),
      };
  }
}

function getLayerLabel(layer?: string): string {
  switch (layer) {
    case 'api':
      return 'Layer 1 · JSON API';
    case 'puppeteer':
      return 'Layer 2 · Puppeteer Fallback';
    case 'html':
      return 'Layer 1 · HTML Check';
    case 'csv':
      return 'Google Sheet / CSV';
    case 'none':
      return 'Failed / Blocked';
    default:
      return 'Not Run Yet';
  }
}

function getAnomalyLabel(code?: string): string {
  switch (code) {
    case 'BLOCKED_HTTP_403_429':
      return 'HTTP 401/403/429 Block';
    case 'BLOCKED_CAPTCHA_OR_LOGIN':
      return 'CAPTCHA / Login Wall';
    case 'ZERO_RESULTS':
      return 'Silent 0 Gigs (Layout Change)';
    case 'VOLUME_DROP':
      return '>80% Volume Drop';
    case 'API_FALLBACK_TO_PUPPETEER':
      return 'API → Puppeteer Fallback';
    case 'SCHEMA_DRIFT':
      return 'Schema / Field Drift';
    case 'NETWORK_OR_TIMEOUT':
      return 'Network / Timeout Error';
    default:
      return 'Anomaly';
  }
}

function formatTimestamp(iso?: string | null): string {
  if (!iso) return 'Never';
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function SourcesPage() {
  const [sources, setSources] = useState<Source[]>([]);
  const [dbFetchLogs, setDbFetchLogs] = useState<SourceFetchLog[]>([]);
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);
  const [activeSourceLabel, setActiveSourceLabel] = useState<string>('');
  const [fetchResult, setFetchResult] = useState<any>(null);

  // Daily AI Live-Gig Health Check state
  const [checkingLiveGigs, setCheckingLiveGigs] = useState(false);
  const [gigHealthReport, setGigHealthReport] = useState<any>(null);

  // Source #6: Google Sheets / CSV Import state
  const [sheetUrl, setSheetUrl] = useState('');
  const [importingSheet, setImportingSheet] = useState(false);
  const [csvFileName, setCsvFileName] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadSources = async () => {
    const [list, logs] = await Promise.all([fetchSources(), fetchSourceFetchLogs(60)]);
    setSources(list);
    setDbFetchLogs(logs);
    const gs = list.find((s) => s.slug === 'google_sheets');
    if (gs?.base_url && gs.base_url !== 'https://docs.google.com/spreadsheets' && !sheetUrl) {
      setSheetUrl(gs.base_url);
    }
  };

  useEffect(() => {
    loadSources();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleSource = async (id: string, currentEnabled: boolean) => {
    const nextEnabled = !currentEnabled;
    setTogglingId(id);
    // Optimistic UI update
    setSources((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: nextEnabled } : s)));
    try {
      const res = await fetch('/api/sources/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, enabled: nextEnabled }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        // Roll back on failure
        setSources((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: currentEnabled } : s)));
        setFetchResult({ success: false, error: data.error || 'Failed to update source status' });
      } else {
        await loadSources();
      }
    } catch (err: unknown) {
      setSources((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: currentEnabled } : s)));
      setFetchResult({
        success: false,
        error: err instanceof Error ? err.message : 'Failed to toggle source',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const toggleLogsDrawer = (sourceId: string) => {
    setExpandedLogs((prev) => ({ ...prev, [sourceId]: !prev[sourceId] }));
  };

  /**
   * Executes Single-Source Fetch requests one at a time.
   * Ensures each source runs in its own isolated serverless invocation on Vercel.
   */
  const handleRunDiscovery = async (slug?: string) => {
    setFetching(true);
    setFetchResult(null);

    try {
      const targetList = slug
        ? sources.filter((s) => s.slug === slug)
        : sources.filter(
            (s) =>
              s.enabled &&
              !(s.slug === 'google_sheets' && (!s.base_url || s.base_url === 'https://docs.google.com/spreadsheets'))
          );

      if (targetList.length === 0) {
        setFetchResult({ success: false, error: 'No enabled sources selected for discovery.' });
        return;
      }

      let totalFetched = 0;
      let newGigsCreated = 0;
      let skippedDuplicates = 0;
      let updatedGigsCount = 0;
      let flaggedChangedCount = 0;
      let autoClosedCount = 0;
      const aiProviderBreakdown = { groq: 0, gemini: 0, rules_fallback: 0 };
      const autoClosedGigs: Array<{ id: string; title: string; source_name: string }> = [];
      const failures: Array<{ sourceName: string; error: string }> = [];
      const healthWarnings: Array<{ sourceName: string; status: string; anomaly: string; summary: string }> = [];

      for (let i = 0; i < targetList.length; i++) {
        const src = targetList[i];
        setActiveSourceLabel(
          targetList.length > 1
            ? `Syncing ${src.name} (${i + 1}/${targetList.length})...`
            : `Syncing ${src.name}...`
        );

        try {
          const res = await fetch(`/api/sources/fetch?slug=${encodeURIComponent(src.slug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slug: src.slug }),
          });
          const data = await res.json();
          if (data.success) {
            totalFetched += data.totalFetched || 0;
            newGigsCreated += data.newGigsCreated || 0;
            skippedDuplicates += data.skippedDuplicates || 0;
            updatedGigsCount += data.updatedGigsCount || 0;
            flaggedChangedCount += data.flaggedChangedCount || 0;
            autoClosedCount += data.autoClosedCount || 0;
            if (data.aiProviderBreakdown) {
              aiProviderBreakdown.groq += data.aiProviderBreakdown.groq || 0;
              aiProviderBreakdown.gemini += data.aiProviderBreakdown.gemini || 0;
              aiProviderBreakdown.rules_fallback += data.aiProviderBreakdown.rules_fallback || 0;
            }
            if (Array.isArray(data.autoClosedGigs)) {
              autoClosedGigs.push(...data.autoClosedGigs);
            }
            if (Array.isArray(data.failures)) {
              failures.push(...data.failures);
            }
            if (Array.isArray(data.healthReports)) {
              for (const report of data.healthReports) {
                if (report.status && report.status !== 'healthy') {
                  healthWarnings.push({
                    sourceName: report.source_name || src.name,
                    status: report.status,
                    anomaly: report.anomaly_code,
                    summary: report.anomaly_summary,
                  });
                }
              }
            }
          } else {
            failures.push({ sourceName: src.name, error: data.error || 'Fetch failed' });
          }
        } catch (err: unknown) {
          failures.push({
            sourceName: src.name,
            error: err instanceof Error ? err.message : 'Network error',
          });
        }
      }

      setFetchResult({
        success: failures.length < targetList.length,
        totalFetched,
        newGigsCreated,
        skippedDuplicates,
        updatedGigsCount,
        flaggedChangedCount,
        autoClosedCount,
        autoClosedGigs,
        aiProviderBreakdown,
        failures,
        healthWarnings,
      });
      await loadSources();
    } catch (err: unknown) {
      setFetchResult({ success: false, error: err instanceof Error ? err.message : 'Fetch error' });
    } finally {
      setFetching(false);
      setActiveSourceLabel('');
    }
  };

  /**
   * Source #6: Import gigs from a Google Sheet URL
   */
  const handleImportGoogleSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sheetUrl.trim()) return;

    setImportingSheet(true);
    setFetchResult(null);

    try {
      const res = await fetch('/api/sources/import-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetUrl: sheetUrl.trim(), saveUrl: true }),
      });
      const data = await res.json();
      setFetchResult(data);
      await loadSources();
    } catch (err: unknown) {
      setFetchResult({
        success: false,
        error: err instanceof Error ? err.message : 'Google Sheet import failed',
      });
    } finally {
      setImportingSheet(false);
    }
  };

  /**
   * Source #6: Import gigs directly from a local .csv file upload
   */
  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setCsvFileName(file.name);
    setImportingSheet(true);
    setFetchResult(null);

    try {
      const csvText = await file.text();
      const res = await fetch('/api/sources/import-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csvText }),
      });
      const data = await res.json();
      setFetchResult(data);
      await loadSources();
    } catch (err: unknown) {
      setFetchResult({
        success: false,
        error: err instanceof Error ? err.message : 'CSV upload import failed',
      });
    } finally {
      setImportingSheet(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRunLiveGigHealthCheck = async () => {
    setCheckingLiveGigs(true);
    setGigHealthReport(null);
    try {
      const res = await fetch('/api/gigs/health-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 25, useAi: true }),
      });
      const data = await res.json();
      setGigHealthReport(data);
    } catch (err: unknown) {
      setGigHealthReport({
        success: false,
        error: err instanceof Error ? err.message : 'Live gig health check failed',
      });
    } finally {
      setCheckingLiveGigs(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'upshift_google_sheet_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Compute global health alerts across enabled sources
  const unhealthySources = sources.filter(
    (s) => s.enabled && (s.source_status === 'unavailable' || s.source_status === 'degraded')
  );
  const hasCriticalOutage = unhealthySources.some((s) => s.source_status === 'unavailable');

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-950 tracking-tight">
            Job Sources ({sources.length > 0 ? `${sources.length - 1} Live Marketplaces + Google Sheets / CSV` : '16 Live Marketplaces + Google Sheets / CSV'})
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            Full-board single-source discovery with automatic anomaly detection (HTTP 403/CAPTCHA blocks, 0-gig layout changes, volume drops, and Puppeteer fallback tracking).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleRunLiveGigHealthCheck}
            disabled={checkingLiveGigs || fetching || importingSheet}
            className="button button-secondary px-4 py-2.5 text-xs font-bold border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 transition flex items-center gap-2"
          >
            <span>{checkingLiveGigs ? 'Checking LIVE Gigs with AI...' : 'Run AI Live-Gig Health Check 🩺'}</span>
          </button>

          <button
            onClick={() => handleRunDiscovery()}
            disabled={fetching || importingSheet || checkingLiveGigs}
            className="button button-primary px-5 py-2.5 text-xs font-bold shadow-md hover:shadow-lg transition flex items-center gap-2"
          >
            <span>{fetching ? activeSourceLabel || 'Syncing...' : 'Run Discovery Across All Sources ⚡'}</span>
          </button>
        </div>
      </div>

      {/* DAILY AI LIVE-GIG HEALTH CHECK REPORT */}
      {gigHealthReport && (
        <div
          className={`p-5 rounded-3xl border-2 text-xs space-y-4 ${
            gigHealthReport.success
              ? 'bg-white border-emerald-300 text-gray-900 shadow-sm'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          {gigHealthReport.success ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-gray-950">
                    🩺 AI Live-Gig Health Check Complete
                  </h2>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Checked {gigHealthReport.checkedCount} of {gigHealthReport.totalLiveGigs} published LIVE gigs via HTTP + Groq/Gemini verification.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                    ✓ Active: {gigHealthReport.activeCount}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                    ⏸ Paused: {gigHealthReport.pausedCount}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-800 border border-rose-200">
                    ✕ Closed: {gigHealthReport.stoppedClosedCount}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                    ? Needs Review: {gigHealthReport.needsReviewCount}
                  </span>
                </div>
              </div>

              {gigHealthReport.results?.length === 0 ? (
                <p className="text-gray-500 italic">No published LIVE gigs to check yet.</p>
              ) : (
                <div className="overflow-x-auto border border-gray-200 rounded-2xl">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-gray-50 text-gray-500 uppercase font-mono text-[10px] border-b border-gray-200">
                      <tr>
                        <th className="px-3 py-2">Gig Title</th>
                        <th className="px-3 py-2">Verdict</th>
                        <th className="px-3 py-2">Action</th>
                        <th className="px-3 py-2">AI / Engine</th>
                        <th className="px-3 py-2">Evidence</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {gigHealthReport.results.map((r: any) => (
                        <tr key={r.gig_id} className="hover:bg-gray-50/70">
                          <td className="px-3 py-2 font-bold text-gray-900 max-w-[220px] truncate" title={r.title}>
                            <a
                              href={r.origin_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:text-emerald-700 hover:underline"
                            >
                              {r.title} ↗
                            </a>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                r.action_taken === 'KEPT_LIVE'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : r.action_taken === 'MOVED_TO_RECENTLY_CLOSED'
                                  ? 'bg-rose-50 text-rose-700'
                                  : r.action_taken === 'PAUSED_FOR_REVIEW'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {r.new_verification_status}
                            </span>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap font-mono text-[10px] text-gray-700">
                            {r.action_taken.replace(/_/g, ' ')}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap font-mono text-[10px] text-gray-600">
                            {r.provider_used} ({Math.round((r.confidence || 0) * 100)}%)
                          </td>
                          <td className="px-3 py-2 text-gray-600 max-w-sm truncate" title={r.evidence}>
                            {r.evidence}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <div className="font-bold">AI Live-Gig Health Check Error: {gigHealthReport.error}</div>
          )}
        </div>
      )}

      {/* GLOBAL SOURCE HEALTH WARNING BANNER */}
      {unhealthySources.length > 0 && (
        <div
          className={`p-4 rounded-2xl border-2 text-xs space-y-2 ${
            hasCriticalOutage
              ? 'bg-rose-50 border-rose-300 text-rose-950'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-black text-sm flex items-center gap-2">
              <span>{hasCriticalOutage ? '🚨 Crawler Attention Needed' : '⚠️ Crawler Degradation Detected'}</span>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${
                  hasCriticalOutage ? 'bg-rose-200 text-rose-900' : 'bg-amber-200 text-amber-900'
                }`}
              >
                {unhealthySources.length} {unhealthySources.length === 1 ? 'source' : 'sources'} affected
              </span>
            </div>
          </div>
          <ul className="space-y-1.5 pl-1">
            {unhealthySources.map((src) => {
              const health = getStoredSourceHealth(src);
              return (
                <li key={src.id} className="flex flex-wrap items-baseline gap-2">
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                      src.source_status === 'unavailable'
                        ? 'bg-rose-200 text-rose-900'
                        : 'bg-amber-200 text-amber-900'
                    }`}
                  >
                    {src.source_status}
                  </span>
                  <strong className="font-bold">{src.name}:</strong>
                  {health?.anomaly_code && health.anomaly_code !== 'OK' && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/80 border border-black/10">
                      {getAnomalyLabel(health.anomaly_code)}
                    </span>
                  )}
                  <span className="text-gray-800">
                    {src.error_details || health?.anomaly_summary || 'Source returned an anomaly on its last crawl.'}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {fetchResult && (
        <div
          className={`p-4 rounded-2xl text-xs font-semibold border ${
            fetchResult.success
              ? fetchResult.healthWarnings?.length > 0
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {fetchResult.success ? (
            <div>
              <div className="font-bold flex items-center gap-2">
                <span>
                  {fetchResult.healthWarnings?.length > 0
                    ? '⚠ Discovery Completed with Health Warnings'
                    : '✓ Discovery / Import Completed!'}
                </span>
              </div>
              <div className="mt-1 text-gray-700">
                Fetched {fetchResult.totalFetched} listings · Staged{' '}
                <strong>{fetchResult.newGigsCreated}</strong> new opportunities into the Analyzer Queue
                {fetchResult.skippedDuplicates > 0
                  ? ` · ${fetchResult.skippedDuplicates} already in database`
                  : ''}
                {fetchResult.updatedGigsCount > 0
                  ? ` · ${fetchResult.updatedGigsCount} pending ${fetchResult.updatedGigsCount === 1 ? 'gig' : 'gigs'} auto-updated (pay/details changed)`
                  : ''}
                {fetchResult.flaggedChangedCount > 0
                  ? ` · ${fetchResult.flaggedChangedCount} verified/live ${fetchResult.flaggedChangedCount === 1 ? 'gig' : 'gigs'} flagged for review (upstream edit)`
                  : ''}
                {fetchResult.autoClosedCount > 0
                  ? ` · ${fetchResult.autoClosedCount} disappeared ${fetchResult.autoClosedCount === 1 ? 'gig' : 'gigs'} moved to Recently Closed`
                  : ''}
                {fetchResult.skippedInvalidRows > 0
                  ? ` · ${fetchResult.skippedInvalidRows} rows skipped (missing title or valid https:// URL)`
                  : ''}
                .
              </div>
              {fetchResult.newGigsCreated > 0 && fetchResult.aiProviderBreakdown && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-bold text-gray-700">AI Classifier Engine:</span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200 font-bold">
                    Groq AI: {fetchResult.aiProviderBreakdown.groq || 0}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 border border-sky-200 font-bold">
                    Gemini AI: {fetchResult.aiProviderBreakdown.gemini || 0}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full border font-bold ${
                      (fetchResult.aiProviderBreakdown.rules_fallback || 0) > 0
                        ? 'bg-amber-100 text-amber-950 border-amber-300'
                        : 'bg-gray-100 text-gray-600 border-gray-200'
                    }`}
                  >
                    Rules Fallback: {fetchResult.aiProviderBreakdown.rules_fallback || 0}
                  </span>
                  {(fetchResult.aiProviderBreakdown.rules_fallback || 0) > 0 && (
                    <span className="text-amber-800 font-medium">
                      (LLM rate-limited on some batches — you can re-classify these in the Analyzer Queue once quota resets.)
                    </span>
                  )}
                </div>
              )}
              {fetchResult.autoClosedGigs?.length > 0 && (
                <div className="mt-2 text-slate-700">
                  Auto-closed:{' '}
                  {fetchResult.autoClosedGigs
                    .slice(0, 5)
                    .map((g: any) => `"${g.title}" (${g.source_name})`)
                    .join(', ')}
                  {fetchResult.autoClosedGigs.length > 5
                    ? ` +${fetchResult.autoClosedGigs.length - 5} more`
                    : ''}
                </div>
              )}
              {fetchResult.healthWarnings?.length > 0 && (
                <div className="mt-2 space-y-1 text-amber-900">
                  {fetchResult.healthWarnings.map((w: any, idx: number) => (
                    <div key={idx}>
                      <strong>{w.sourceName}</strong> ({getAnomalyLabel(w.anomaly)}): {w.summary}
                    </div>
                  ))}
                </div>
              )}
              {fetchResult.failures?.length > 0 && (
                <div className="mt-2 text-rose-800">
                  Errors: {fetchResult.failures.map((f: any) => `${f.sourceName}: ${f.error}`).join(' | ')}
                </div>
              )}
            </div>
          ) : (
            <div>
              Error:{' '}
              {fetchResult.error ||
                fetchResult.failures?.map((f: any) => `${f.sourceName}: ${f.error}`).join(' | ')}
            </div>
          )}
        </div>
      )}

      {/* SOURCE #6: GOOGLE SHEETS / CSV IMPORT CARD */}
      <div className="p-6 bg-white border-2 border-emerald-200 rounded-3xl shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[10px] uppercase font-mono px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold">
                SOURCE 6
              </span>
              <h2 className="text-base font-black text-gray-950">
                Import Gigs from Google Sheet or CSV
              </h2>
            </div>
            <p className="text-xs text-gray-500">
              Paste a shared Google Sheets link (automatically converted to live CSV) or upload a{' '}
              <code>.csv</code> file. Imported gigs go straight through Stage 1 normalization → Analyzer Queue → Reviewer → Public Board.
            </p>
          </div>

          <button
            type="button"
            onClick={handleDownloadSampleCsv}
            className="px-3 py-1.5 rounded-xl border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-50 transition"
          >
            ⬇ Sample CSV Template
          </button>
        </div>

        <form onSubmit={handleImportGoogleSheet} className="flex flex-wrap items-center gap-2.5">
          <input
            type="url"
            required
            value={sheetUrl}
            onChange={(e) => setSheetUrl(e.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/YOUR_SHEET_ID/edit?usp=sharing"
            className="flex-1 min-w-[280px] px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs font-mono text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
          <button
            type="submit"
            disabled={importingSheet || fetching || !sheetUrl.trim()}
            className="button button-primary px-5 py-2.5 text-xs font-bold shadow-sm"
          >
            {importingSheet ? 'Importing Sheet...' : 'Save & Import Google Sheet →'}
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100 text-[11px] text-gray-500">
          <div>
            <strong>Tip:</strong> Set Google Sheet sharing to{' '}
            <span className="font-semibold text-gray-700">Anyone with the link → Viewer</span> (required columns:{' '}
            <code>title</code> &amp; <code>origin_url</code> or <code>URL</code>; optional:{' '}
            <code>payment_amount</code>, <code>company</code>, <code>track_id</code>, <code>description</code>,{' '}
            <code>requirements</code>).
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvFileUpload}
              disabled={importingSheet || fetching}
              className="hidden"
              id="upshift-csv-upload"
            />
            <label
              htmlFor="upshift-csv-upload"
              className="cursor-pointer px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold transition"
            >
              {csvFileName && importingSheet ? `Uploading ${csvFileName}...` : '📄 Or Upload .CSV File'}
            </label>
          </div>
        </div>
      </div>

      {/* ALL CONFIGURED SOURCE CARDS */}
      <div className="grid grid-cols-1 gap-4">
        {sources.map((source) => {
          const health: SourceHealthSnapshot | null = getStoredSourceHealth(source);
          const storedLogs: SourceFetchLogSummary[] = getStoredRecentLogs(source);
          const fallbackDbLogs = dbFetchLogs.filter((l) => l.source_id === source.id);
          const badge = getHealthBadgeStyle(source.source_status);
          const isStaleSuccess =
            Boolean(source.last_fetched_at) &&
            (!source.last_successful_run ||
              new Date(source.last_fetched_at!).getTime() - new Date(source.last_successful_run).getTime() > 60_000);

          const cardBorderClass = !source.enabled
            ? 'border-gray-200 bg-gray-50/50 opacity-70'
            : source.source_status === 'unavailable'
            ? 'border-rose-300 bg-rose-50/20'
            : source.source_status === 'degraded'
            ? 'border-amber-300 bg-amber-50/20'
            : 'border-gray-200 bg-white';

          const totalLogCount = storedLogs.length > 0 ? storedLogs.length : fallbackDbLogs.length;

          return (
            <div key={source.id} className={`p-6 border rounded-3xl shadow-sm transition ${cardBorderClass}`}>
              <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <h2 className="text-lg font-black text-gray-950">{source.name}</h2>
                    <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                      {source.slug === 'google_sheets' ? 'google sheet / csv' : source.access_method.replace('_', ' ')}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        source.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      {source.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                    <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${badge.className}`}>
                      {badge.label}
                    </span>
                    {health?.layer_used && (
                      <span
                        className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                          health.layer_used === 'puppeteer'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : health.layer_used === 'none'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {getLayerLabel(health.layer_used)}
                      </span>
                    )}
                  </div>
                  <a
                    href={source.base_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-emerald-700 hover:underline font-mono break-all"
                  >
                    {source.base_url} ↗
                  </a>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleRunDiscovery(source.slug)}
                    disabled={fetching || importingSheet || !source.enabled}
                    className="button button-secondary text-xs px-3 py-1.5 font-bold"
                  >
                    Fetch Now ↻
                  </button>
                  <button
                    onClick={() => handleToggleSource(source.id, source.enabled)}
                    disabled={togglingId === source.id || fetching}
                    className={`button text-xs px-3 py-1.5 font-bold ${
                      source.enabled
                        ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
                        : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                    }`}
                  >
                    {togglingId === source.id ? 'Saving...' : source.enabled ? 'Disable' : 'Enable'}
                  </button>
                </div>
              </div>

              {/* PER-SOURCE DIAGNOSTIC WARNING BOX */}
              {(source.source_status === 'unavailable' ||
                source.source_status === 'degraded' ||
                Boolean(source.error_details)) && (
                <div
                  className={`mb-4 p-3.5 rounded-2xl border text-xs ${
                    source.source_status === 'unavailable'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold mb-1">
                    <div className="flex items-center gap-2">
                      <span>{source.source_status === 'unavailable' ? '✕ Source Blocked / Failing' : '▲ Source Degraded'}</span>
                      {health?.anomaly_code && health.anomaly_code !== 'OK' && (
                        <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-white/80 border border-black/10">
                          {getAnomalyLabel(health.anomaly_code)}
                        </span>
                      )}
                    </div>
                    {health && health.consecutive_failures > 0 && (
                      <span className="text-[10px] font-mono">
                        {health.consecutive_failures} consecutive {health.consecutive_failures === 1 ? 'failure' : 'failures'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    {source.error_details || health?.anomaly_summary || 'Check crawl logs below for details.'}
                  </p>
                </div>
              )}

              {/* HEALTH & TELEMETRY METRICS ROW */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-3 bg-gray-50 rounded-xl text-xs">
                <div>
                  <span className="text-gray-400 block font-medium">Last Crawl Volume</span>
                  <strong className="text-gray-900">
                    {health ? (
                      <>
                        {health.records_fetched} gigs
                        {health.baseline_records && health.drop_percent && health.drop_percent >= 50 ? (
                          <span className="ml-1 text-[10px] text-amber-700">
                            (−{health.drop_percent}% vs {health.baseline_records})
                          </span>
                        ) : health.duration_ms > 0 ? (
                          <span className="ml-1 text-[10px] text-gray-500 font-normal">
                            · {(health.duration_ms / 1000).toFixed(1)}s
                          </span>
                        ) : null}
                      </>
                    ) : (
                      'Pending first sync'
                    )}
                  </strong>
                </div>
                <div>
                  <span className="text-gray-400 block font-medium">Crawl Layer / HTTP</span>
                  <strong className="text-gray-900">
                    {health ? (
                      <>
                        {getLayerLabel(health.layer_used)}
                        {health.http_status ? ` (${health.http_status})` : ''}
                      </>
                    ) : (
                      `${source.rate_limit_per_min} req / min`
                    )}
                  </strong>
                </div>
                <div>
                  <span className="text-gray-400 block font-medium">Last Checked</span>
                  <strong className="text-gray-900">{formatTimestamp(source.last_fetched_at)}</strong>
                </div>
                <div>
                  <span className="text-gray-400 block font-medium">Last Successful Run</span>
                  <strong className={isStaleSuccess ? 'text-rose-700' : 'text-gray-900'}>
                    {formatTimestamp(source.last_successful_run)}
                    {isStaleSuccess && <span className="ml-1 text-[10px]">(Stale)</span>}
                  </strong>
                </div>
              </div>

              {/* FOOTER: REFERRAL TERMS + EXPANDABLE FETCH LOGS */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                {source.referral_terms ? (
                  <p className="text-[11px] text-gray-500 italic">&ldquo;{source.referral_terms}&rdquo;</p>
                ) : (
                  <span />
                )}

                {totalLogCount > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleLogsDrawer(source.id)}
                    className="text-[11px] font-bold text-slate-600 hover:text-slate-950 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 transition"
                  >
                    {expandedLogs[source.id] ? `Hide Fetch Logs (${totalLogCount}) ▴` : `Recent Fetch Logs (${totalLogCount}) ▾`}
                  </button>
                )}
              </div>

              {expandedLogs[source.id] && totalLogCount > 0 && (
                <div className="mt-3 border border-gray-200 rounded-2xl overflow-hidden bg-white">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-gray-50 text-gray-500 uppercase font-mono text-[10px] border-b border-gray-200">
                        <tr>
                          <th className="px-3 py-2">Time</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Layer</th>
                          <th className="px-3 py-2">Gigs</th>
                          <th className="px-3 py-2">Duration</th>
                          <th className="px-3 py-2">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {storedLogs.length > 0
                          ? storedLogs.slice(0, 8).map((log, idx) => (
                              <tr key={`${log.run_id}-${idx}`} className="hover:bg-gray-50/70">
                                <td className="px-3 py-2 whitespace-nowrap text-gray-600">
                                  {formatTimestamp(log.completed_at || log.started_at)}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap">
                                  <span
                                    className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                      log.status === 'succeeded'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : log.status === 'partial'
                                        ? 'bg-amber-50 text-amber-800'
                                        : 'bg-rose-50 text-rose-700'
                                    }`}
                                  >
                                    {log.status}
                                  </span>
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap font-mono text-gray-700">
                                  {log.layer_used}
                                  {log.http_status ? ` (${log.http_status})` : ''}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap font-bold text-gray-900">
                                  {log.records_fetched}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap text-gray-500">
                                  {log.duration_ms > 0 ? `${(log.duration_ms / 1000).toFixed(1)}s` : '—'}
                                </td>
                                <td className="px-3 py-2 text-gray-600 max-w-xs truncate" title={log.error_message || 'OK'}>
                                  {log.error_message || 'Healthy crawl'}
                                </td>
                              </tr>
                            ))
                          : fallbackDbLogs.slice(0, 8).map((log) => (
                              <tr key={log.id} className="hover:bg-gray-50/70">
                                <td className="px-3 py-2 whitespace-nowrap text-gray-600">
                                  {formatTimestamp(log.completed_at || log.started_at)}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap">
                                  <span
                                    className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                      log.status === 'succeeded'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : log.status === 'partial'
                                        ? 'bg-amber-50 text-amber-800'
                                        : 'bg-rose-50 text-rose-700'
                                    }`}
                                  >
                                    {log.status}
                                  </span>
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap font-mono text-gray-500">—</td>
                                <td className="px-3 py-2 whitespace-nowrap font-bold text-gray-900">
                                  {log.records_fetched}
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap text-gray-500">—</td>
                                <td className="px-3 py-2 text-gray-600 max-w-xs truncate" title={log.error_message || 'OK'}>
                                  {log.error_message || 'Healthy crawl'}
                                </td>
                              </tr>
                            ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
