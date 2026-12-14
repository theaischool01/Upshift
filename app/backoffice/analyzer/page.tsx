'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { appStore } from '@/lib/store';
import { fetchAllGigs } from '@/lib/supabase';
import { Gig } from '@/types';

export default function AnalyzerDashboard() {
  const [gigs, setGigs] = useState<Gig[]>([]);

  useEffect(() => {
    fetchAllGigs().then(setGigs);
  }, []);

  const activeGigs = gigs.filter(g => g.publication_status !== 'RECENTLY_CLOSED' && g.internal_status !== 'ARCHIVED');
  const totalDiscovered = activeGigs.length;
  const pendingTasks = activeGigs.filter(g =>
    ['ANALYZER_PENDING', 'ANALYZER_IN_PROGRESS', 'DISCOVERED', 'AI_STAGE_1_FAILED'].includes(g.internal_status)
  ).length;
  const stage1Passed = activeGigs.filter(g => g.latest_ai_stage1?.status === 'passed').length;
  const stage1NeedsReview = activeGigs.filter(
    g => g.latest_ai_stage1?.status === 'needs_review' || g.verification_status === 'NEEDS_REVIEW'
  ).length;
  const submittedToReviewer = activeGigs.filter(g =>
    ['ANALYZER_SUBMITTED', 'REVIEW_PENDING', 'APPROVED', 'PUBLISHED'].includes(g.internal_status)
  ).length;
  const closedOrBlockedTasks = gigs.filter(
    g =>
      g.publication_status === 'RECENTLY_CLOSED' ||
      g.internal_status === 'ARCHIVED' ||
      g.internal_status === 'BLOCKED' ||
      g.internal_status === 'REJECTED'
  ).length;

  const queuePreview = activeGigs
    .filter(g => ['ANALYZER_PENDING', 'ANALYZER_IN_PROGRESS', 'DISCOVERED', 'AI_STAGE_1_FAILED'].includes(g.internal_status))
    .slice(0, 5);

  return (
    <div className="space-y-8">
      {/* HEADER WITH CONTEXT */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black text-gray-950 tracking-tight">Analyzer Dashboard</h1>
          <p className="text-xs text-gray-500 mt-1">
            Human-controlled stage: inspect external portals, verify opportunity availability, and submit affiliate/referral credentials.
          </p>
        </div>
        <Link
          href="/backoffice/analyzer/queue"
          className="button button-primary text-xs px-5 py-2.5"
        >
          Open Analyzer Queue ({pendingTasks}) →
        </Link>
      </div>

      {/* METRIC CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="p-4 bg-white border border-gray-200 rounded-2xl">
          <div className="text-xs text-gray-400 font-semibold mb-1">Active Discovered</div>
          <div className="text-2xl font-black text-gray-900">{totalDiscovered}</div>
          <div className="text-[11px] text-gray-500 mt-1">Across 17 sources</div>
        </div>

        <div className="p-4 bg-white border border-amber-200 rounded-2xl bg-amber-50/20">
          <div className="text-xs text-amber-700 font-semibold mb-1">Pending Analyzer</div>
          <div className="text-2xl font-black text-amber-800">{pendingTasks}</div>
          <div className="text-[11px] text-amber-600 mt-1">Requires human review</div>
        </div>

        <div className="p-4 bg-white border border-emerald-200 rounded-2xl bg-emerald-50/20">
          <div className="text-xs text-emerald-700 font-semibold mb-1">AI Stage 1 Passed</div>
          <div className="text-2xl font-black text-emerald-800">{stage1Passed}</div>
          <div className="text-[11px] text-emerald-600 mt-1">19 fields extracted</div>
        </div>

        <div className="p-4 bg-white border border-gray-200 rounded-2xl">
          <div className="text-xs text-gray-400 font-semibold mb-1">Needs AI Review</div>
          <div className="text-2xl font-black text-gray-700">{stage1NeedsReview}</div>
          <div className="text-[11px] text-gray-500 mt-1">Low confidence</div>
        </div>

        <div className="p-4 bg-white border border-sky-200 rounded-2xl bg-sky-50/20">
          <div className="text-xs text-sky-700 font-semibold mb-1">Sent to Reviewer</div>
          <div className="text-2xl font-black text-sky-800">{submittedToReviewer}</div>
          <div className="text-[11px] text-sky-600 mt-1">Referral entered</div>
        </div>

        <div className="p-4 bg-white border border-rose-200 rounded-2xl bg-rose-50/20">
          <div className="text-xs text-rose-700 font-semibold mb-1">Closed / Archived</div>
          <div className="text-2xl font-black text-rose-800">{closedOrBlockedTasks}</div>
          <div className="text-[11px] text-rose-600 mt-1">Recently closed or blocked</div>
        </div>
      </div>

      {/* PENDING TASKS PREVIEW */}
      <div className="bg-white border border-gray-200 rounded-3xl p-6 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base font-bold text-gray-950">Pending Analyzer Queue</h2>
            <p className="text-xs text-gray-500">Newly discovered gigs that require human verification on external source portal.</p>
          </div>
          <Link
            href="/backoffice/analyzer/queue"
            className="text-xs font-bold text-emerald-800 hover:underline"
          >
            View all {pendingTasks} tasks →
          </Link>
        </div>

        {queuePreview.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-400">
            No pending tasks right now. Run source discovery from the Sources page to fetch new gigs.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-gray-400 font-semibold">
                  <th className="pb-3">Title & Company</th>
                  <th className="pb-3">Source Portal</th>
                  <th className="pb-3">Module</th>
                  <th className="pb-3">Compensation</th>
                  <th className="pb-3">AI Stage 1</th>
                  <th className="pb-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {queuePreview.map(gig => (
                  <tr key={gig.id} className="hover:bg-gray-50/80 transition">
                    <td className="py-3">
                      <div className="font-bold text-gray-900">{gig.title}</div>
                      <div className="text-[11px] text-gray-500">{gig.company} · ID: {gig.external_gig_id}</div>
                    </td>
                    <td className="py-3 font-semibold text-gray-700">{gig.source_name}</td>
                    <td className="py-3">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {gig.track_id}
                      </span>
                    </td>
                    <td className="py-3 font-semibold text-gray-700">{gig.payment_amount || 'Not disclosed'}</td>
                    <td className="py-3">
                      <span className="text-emerald-700 font-bold">Passed</span>
                      <span className="text-gray-400 text-[10px] ml-1">
                        ({((gig.latest_ai_stage1?.confidence ?? 0.95) * 100).toFixed(0)}%)
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <Link
                        href={`/backoffice/analyzer/gig/${gig.id}`}
                        className="px-3 py-1.5 bg-emerald-700 text-white rounded-lg font-bold hover:bg-emerald-800 transition"
                      >
                        Analyze & Enter Referral →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
