'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { appStore } from '@/lib/store';
import { fetchAllGigs } from '@/lib/supabase';
import { Gig } from '@/types';

export default function ReviewerDashboard() {
  const [gigs, setGigs] = useState<Gig[]>([]);

  useEffect(() => {
    fetchAllGigs().then(setGigs);
  }, []);

  const isReviewerEligible = (g: Gig) =>
    g.publication_status !== 'RECENTLY_CLOSED' &&
    !['ANALYZER_PENDING', 'DRAFT', 'NEW_DISCOVERED', 'IN_ANALYSIS', 'CHANGES_REQUESTED', 'ARCHIVED', 'REJECTED'].includes(g.internal_status);

  const totalReviewPending = gigs.filter(g => isReviewerEligible(g) && ['REVIEW_PENDING', 'ANALYZER_SUBMITTED'].includes(g.internal_status)).length;
  const analyzerSubmitted = gigs.filter(g => isReviewerEligible(g) && Boolean(g.referral_record)).length;
  const needsManualReview = gigs.filter(g => isReviewerEligible(g) && g.verification_status === 'NEEDS_REVIEW').length;
  const approved = gigs.filter(g => isReviewerEligible(g) && (g.internal_status === 'APPROVED' || g.publication_status === 'PUBLISH_READY')).length;
  const publishedLive = gigs.filter(g => g.publication_status === 'LIVE').length;
  const rejected = gigs.filter(g => g.internal_status === 'REJECTED').length;
  const paused = gigs.filter(g => g.publication_status !== 'RECENTLY_CLOSED' && g.verification_status === 'PAUSED').length;
  const stopped = gigs.filter(g => g.verification_status === 'STOPPED' || g.publication_status === 'RECENTLY_CLOSED').length;

  const queuePreview = gigs.filter(
    g =>
      isReviewerEligible(g) &&
      (['REVIEW_PENDING', 'APPROVED', 'NEEDS_REVIEW', 'ANALYZER_SUBMITTED'].includes(g.internal_status) ||
        (g.publication_status === 'LIVE' && g.verification_status === 'NEEDS_REVIEW'))
  ).slice(0, 5);

  return (
    <div className="space-y-8">
      {/* HEADER WITH CONTEXT */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black text-gray-950 tracking-tight">Reviewer & Publisher Dashboard</h1>
          <p className="text-xs text-gray-500 mt-1">
            Independent human review stage: verify AI Stage 1 extraction, inspect analyzer-entered referral data, approve, and execute publishing gate.
          </p>
        </div>
        <Link
          href="/backoffice/reviewer/queue"
          className="button button-primary text-xs px-5 py-2.5"
        >
          Open Review Queue ({totalReviewPending}) →
        </Link>
      </div>

      {/* METRIC CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
        <div className="p-3.5 bg-white border border-purple-200 rounded-2xl bg-purple-50/20">
          <div className="text-[11px] text-purple-700 font-semibold mb-1">Review Pending</div>
          <div className="text-xl font-black text-purple-900">{totalReviewPending}</div>
          <div className="text-[10px] text-purple-600 mt-1">From Analyzer</div>
        </div>

        <div className="p-3.5 bg-white border border-emerald-200 rounded-2xl bg-emerald-50/20">
          <div className="text-[11px] text-emerald-700 font-semibold mb-1">Referrals Logged</div>
          <div className="text-xl font-black text-emerald-900">{analyzerSubmitted}</div>
          <div className="text-[10px] text-emerald-600 mt-1">Ready for review</div>
        </div>

        <div className="p-3.5 bg-white border border-amber-200 rounded-2xl bg-amber-50/20">
          <div className="text-[11px] text-amber-700 font-semibold mb-1">Needs Review</div>
          <div className="text-xl font-black text-amber-900">{needsManualReview}</div>
          <div className="text-[10px] text-amber-600 mt-1">Flagged anomalies</div>
        </div>

        <div className="p-3.5 bg-white border border-sky-200 rounded-2xl bg-sky-50/20">
          <div className="text-[11px] text-sky-700 font-semibold mb-1">Approved Gigs</div>
          <div className="text-xl font-black text-sky-900">{approved}</div>
          <div className="text-[10px] text-sky-600 mt-1">Ready to publish</div>
        </div>

        <div className="p-3.5 bg-white border border-emerald-300 rounded-2xl bg-emerald-100/30">
          <div className="text-[11px] text-emerald-800 font-semibold mb-1">Live Published</div>
          <div className="text-xl font-black text-emerald-950">{publishedLive}</div>
          <div className="text-[10px] text-emerald-700 mt-1">On public portal</div>
        </div>

        <div className="p-3.5 bg-white border border-rose-200 rounded-2xl bg-rose-50/20">
          <div className="text-[11px] text-rose-700 font-semibold mb-1">Rejected</div>
          <div className="text-xl font-black text-rose-900">{rejected}</div>
          <div className="text-[10px] text-rose-600 mt-1">Disapproved</div>
        </div>

        <div className="p-3.5 bg-white border border-yellow-200 rounded-2xl bg-yellow-50/20">
          <div className="text-[11px] text-yellow-700 font-semibold mb-1">Paused</div>
          <div className="text-xl font-black text-yellow-900">{paused}</div>
          <div className="text-[10px] text-yellow-600 mt-1">Intake paused</div>
        </div>

        <div className="p-3.5 bg-white border border-gray-200 rounded-2xl bg-gray-50">
          <div className="text-[11px] text-gray-500 font-semibold mb-1">Stopped / Closed</div>
          <div className="text-xl font-black text-gray-800">{stopped}</div>
          <div className="text-[10px] text-gray-400 mt-1">Application ended</div>
        </div>
      </div>

      {/* PENDING REVIEW PREVIEW */}
      <div className="bg-white border border-gray-200 rounded-3xl p-6 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base font-bold text-gray-950">Review Queue (Lowest Confidence First)</h2>
            <p className="text-xs text-gray-500">Gigs verified and submitted directly by Human Analyzers.</p>
          </div>
          <Link
            href="/backoffice/reviewer/queue"
            className="text-xs font-bold text-emerald-800 hover:underline"
          >
            Open Full Review Queue ({totalReviewPending}) →
          </Link>
        </div>

        {queuePreview.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-400">
            No gigs awaiting review. Check Analyzer queue to submit new records.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-gray-400 font-semibold">
                  <th className="pb-3">Title & Company</th>
                  <th className="pb-3">Source Portal</th>
                  <th className="pb-3">Module</th>
                  <th className="pb-3">Stage 1 AI</th>
                  <th className="pb-3">Referral Status</th>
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
                    <td className="py-3">
                      <span className="font-bold text-emerald-700">
                        {((gig.latest_ai_stage1?.confidence ?? 0.95) * 100).toFixed(0)}%
                      </span>
                    </td>
                    <td className="py-3">
                      <span className="text-emerald-700 font-bold text-[11px]">
                        ✓ {gig.referral_record?.referral_id || 'Recorded'}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <Link
                        href={`/backoffice/reviewer/gig/${gig.id}`}
                        className="px-3.5 py-1.5 bg-purple-700 text-white rounded-lg font-bold hover:bg-purple-800 transition"
                      >
                        Inspect & Review →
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
