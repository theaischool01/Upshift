'use client';

import { useState } from 'react';
import Link from 'next/link';

interface PipelineCard {
  id: string;
  name: string;
  badge: string;
  badgeStyle: string;
  schedule: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
  planned?: boolean;
}

const PIPELINES: PipelineCard[] = [
  {
    id: 'wf1_source_fetch',
    name: '1. Multi-Source Gig Discovery & Option-B Auto-Close',
    badge: 'LIVE · Daily Cron + Manual',
    badgeStyle: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    schedule: 'Daily 06:00–06:30 AM IST / 00:30–01:00 UTC (16 Marketplaces via Vercel Cron /api/sources/fetch) + Manual on Sources page',
    description:
      'Crawls all 17 configured sources (16 live marketplaces via Layer 1 JSON/RSS/SSR APIs + Layer 2 Puppeteer fallback, plus Source #6 Google Sheets / CSV), tracks source health anomalies, and batch-moves disappeared gigs to Recently Closed.',
    actionLabel: 'Inspect Source Health',
    actionHref: '/backoffice/sources',
  },
  {
    id: 'wf2_stage1_dedup',
    name: '2. Stage 1 Normalization & Deduplication Engine',
    badge: 'LIVE · Inline Automatic',
    badgeStyle: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    schedule: 'Runs inline during every source fetch & Google Sheet / CSV import',
    description:
      'Deduplicates against Supabase by external_gig_id and origin_url, extracts the immutable 19-column CSV contract, classifies M1–M6 modules in 20-gig batches (Groq → Gemini AI rubric with weighted rules fallback), and stages into the Analyzer Queue.',
    actionLabel: 'Inspect Live Stats',
  },
  {
    id: 'wf3_human_publish_gate',
    name: '3. Human Verification & 10-Point Pre-Publish Gate',
    badge: 'LIVE · Event-Driven',
    badgeStyle: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    schedule: 'Triggered on Analyzer Submit (/api/analyzer/submit) & Reviewer Publish (/api/reviewer/action)',
    description:
      'Direct Human Analyzer → Human Reviewer handoff after deterministic mandatory-referral validation (AI Stage 2 removed). Enforces the 10-point server-side Pre-Publish Gate before any gig goes LIVE on /opportunities.',
    actionLabel: 'Inspect Queue Stats',
  },
  {
    id: 'wf4_live_gig_health',
    name: '4. Daily AI Live-Gig Health Check & Closed Sweep',
    badge: 'LIVE · Daily Cron (05:30 AM IST)',
    badgeStyle: 'bg-sky-50 text-sky-800 border-sky-200',
    schedule: 'Daily at 05:30 AM IST / 00:00 UTC (Vercel Cron /api/gigs/health-check) + Manual Trigger',
    description:
      'Visits every published LIVE gig URL across all 17 sources (HTTP + Puppeteer SPA fallback), runs Groq → Gemini availability classification (ACTIVE / PAUSED / STOPPED / NEEDS_REVIEW), logs evidence to verification_checks, and auto-moves STOPPED gigs to Recently Closed.',
    actionLabel: 'Run Live Health Check Now 🩺',
  },
  {
    id: 'wf5_notifications',
    name: '5. Email / Webhook Alerts & Subscriber Notifications',
    badge: 'PLANNED · Not Connected Yet',
    badgeStyle: 'bg-slate-100 text-slate-600 border-slate-200',
    schedule: 'Future event-driven alert dispatcher',
    description:
      'Planned automated email/webhook alerts to notify Admins when a source degrades or a LIVE gig auto-closes, and notify subscribed learners when new gigs publish in their selected M1–M6 module.',
    planned: true,
  },
];

export default function WorkflowsPage() {
  const [runningId, setRunningId] = useState<string | null>(null);
  const [executionLog, setExecutionLog] = useState<any>(null);

  const handleRunPipeline = async (workflowId: string) => {
    setRunningId(workflowId);
    setExecutionLog(null);

    try {
      const res = await fetch('/api/workflows/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflowId }),
      });
      const data = await res.json();
      setExecutionLog(data);
    } catch (err: unknown) {
      setExecutionLog({ success: false, error: err instanceof Error ? err.message : 'Execution error' });
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <h1 className="text-2xl font-black text-gray-950 tracking-tight">
            Automation &amp; Scheduled Jobs
          </h1>
          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
            Native Next.js + Vercel Crons (No n8n Required)
          </span>
        </div>
        <p className="text-xs text-gray-500">
          Live status and on-demand triggers for UpShift’s end-to-end automated pipeline — querying real Supabase data and running live AI gig health checks.
        </p>
      </div>

      {executionLog && (
        <div className="p-5 bg-slate-900 text-slate-100 rounded-3xl border border-slate-800 font-mono text-xs shadow-xl space-y-2">
          <div className="flex items-center justify-between pb-2 border-b border-slate-800 text-emerald-400 font-bold">
            <span>⚡ Live Pipeline Output (Supabase)</span>
            <span className="text-slate-400 text-[10px] font-normal">{new Date().toLocaleTimeString()}</span>
          </div>
          <pre className="overflow-x-auto text-[11px] leading-relaxed text-slate-300 max-h-96">
            {JSON.stringify(executionLog, null, 2)}
          </pre>
        </div>
      )}

      {/* LIVE PIPELINE CARDS */}
      <div className="grid grid-cols-1 gap-4">
        {PIPELINES.map((wf) => (
          <div
            key={wf.id}
            className={`p-6 bg-white border rounded-3xl shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4 ${
              wf.planned ? 'border-gray-200 opacity-75' : 'border-gray-200'
            }`}
          >
            <div className="space-y-1.5 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-black text-gray-950">{wf.name}</h2>
                <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${wf.badgeStyle}`}>
                  {wf.badge}
                </span>
              </div>
              <p className="text-xs text-gray-600 leading-relaxed">{wf.description}</p>
              <div className="pt-0.5 text-[11px] text-gray-400 font-mono">
                Trigger: {wf.schedule}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {wf.actionHref && (
                <Link
                  href={wf.actionHref}
                  className="button button-secondary text-xs px-3.5 py-2 font-bold"
                >
                  Open Sources →
                </Link>
              )}
              {wf.planned ? (
                <span className="text-[11px] font-bold px-3.5 py-2 rounded-xl bg-slate-100 text-slate-500 border border-slate-200">
                  Coming Soon
                </span>
              ) : (
                <button
                  onClick={() => handleRunPipeline(wf.id)}
                  disabled={runningId !== null}
                  className="button button-primary text-xs px-4 py-2 font-bold shadow-sm"
                >
                  {runningId === wf.id ? 'Running...' : wf.actionLabel}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
