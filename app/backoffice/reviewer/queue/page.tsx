'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { appStore } from '@/lib/store';
import { fetchAllGigs, fetchSources } from '@/lib/supabase';
import { Gig, Source } from '@/types';

export default function ReviewerQueuePage() {
  const [gigs, setGigs] = useState<Gig[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [search, setSearch] = useState('');
  const [selectedSource, setSelectedSource] = useState('all');
  const [selectedModule, setSelectedModule] = useState('all');
  const [selectedLevel, setSelectedLevel] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [sortBy, setSortBy] = useState<'confidence_asc' | 'older_first'>('confidence_asc');
  const [checkingLive, setCheckingLive] = useState(false);
  const [healthSummary, setHealthSummary] = useState<any>(null);

  const loadGigs = () => {
    fetchAllGigs().then(setGigs);
    fetchSources().then(setSources);
  };

  useEffect(() => {
    loadGigs();
  }, []);

  const handleRunLiveHealthCheck = async () => {
    setCheckingLive(true);
    setHealthSummary(null);
    try {
      const res = await fetch('/api/gigs/health-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 25, useAi: true }),
      });
      const data = await res.json();
      setHealthSummary(data);
      loadGigs();
    } catch (err: unknown) {
      setHealthSummary({
        success: false,
        error: err instanceof Error ? err.message : 'Health check failed',
      });
    } finally {
      setCheckingLive(false);
    }
  };

  const queue = useMemo(() => {
    return gigs.filter(g => {
      // Never leak Analyzer-stage, Closed, Archived, or Rejected gigs into Reviewer Queue
      if (
        g.publication_status === 'RECENTLY_CLOSED' ||
        ['ANALYZER_PENDING', 'DRAFT', 'NEW_DISCOVERED', 'IN_ANALYSIS', 'CHANGES_REQUESTED', 'ARCHIVED', 'REJECTED'].includes(g.internal_status)
      ) {
        return false;
      }

      // Reviewer queue shows Analyzer-submitted records pending approval, or LIVE gigs flagged NEEDS_REVIEW by health check
      const inReviewWorkflow =
        [
          'REVIEW_PENDING',
          'APPROVED',
          'NEEDS_REVIEW',
          'ANALYZER_SUBMITTED',
        ].includes(g.internal_status) ||
        (g.publication_status === 'LIVE' && g.verification_status === 'NEEDS_REVIEW');
      if (!inReviewWorkflow) return false;

      if (search.trim()) {
        const q = search.toLowerCase();
        if (!g.title.toLowerCase().includes(q) && !g.company.toLowerCase().includes(q) && !g.external_gig_id.toLowerCase().includes(q)) {
          return false;
        }
      }

      if (selectedSource !== 'all' && g.source_name !== selectedSource) return false;
      if (selectedModule !== 'all' && g.track_id !== selectedModule) return false;
      if (selectedLevel !== 'all' && g.level !== selectedLevel) return false;
      if (selectedStatus !== 'all' && g.internal_status !== selectedStatus && g.verification_status !== selectedStatus) return false;

      return true;
    }).sort((a, b) => {
      if (sortBy === 'confidence_asc') {
        const confA = a.latest_ai_stage1?.confidence ?? 1;
        const confB = b.latest_ai_stage1?.confidence ?? 1;
        return confA - confB;
      }
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });
  }, [gigs, search, selectedSource, selectedModule, selectedLevel, selectedStatus, sortBy]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-950 tracking-tight">Reviewer Approval & Publish Queue</h1>
          <p className="text-xs text-gray-500 mt-1">
            Gigs verified by Human Analyzers awaiting final approval and publishing. Sorted by lowest Stage 1 confidence first.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleRunLiveHealthCheck}
            disabled={checkingLive}
            className="text-xs font-bold px-3.5 py-2 rounded-xl bg-emerald-50 text-emerald-900 border border-emerald-300 hover:bg-emerald-100 transition"
          >
            {checkingLive ? 'Checking LIVE Gigs...' : 'Run AI Live-Gig Health Check 🩺'}
          </button>
          <div className="text-xs font-bold text-gray-500 bg-white border border-gray-200 px-3 py-1.5 rounded-lg shadow-sm">
            {queue.length} Queue Items
          </div>
        </div>
      </div>

      {healthSummary && (
        <div
          className={`p-4 rounded-2xl border text-xs ${
            healthSummary.success
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {healthSummary.success ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong>🩺 AI Live-Gig Health Check:</strong> Checked {healthSummary.checkedCount} of{' '}
                {healthSummary.totalLiveGigs} LIVE gigs · <strong>{healthSummary.activeCount}</strong> Active ·{' '}
                <strong>{healthSummary.pausedCount}</strong> Paused ·{' '}
                <strong>{healthSummary.stoppedClosedCount}</strong> Moved to Recently Closed ·{' '}
                <strong>{healthSummary.needsReviewCount}</strong> Needs Review.
              </div>
            </div>
          ) : (
            <div>Health Check Error: {healthSummary.error}</div>
          )}
        </div>
      )}

      {/* FILTERS & SORTING */}
      <div className="p-4 bg-white border border-gray-200 rounded-2xl flex flex-wrap items-center gap-3 text-xs">
        <input
          type="search"
          placeholder="Search by title, ID, company..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="flex-1 min-w-[200px] px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-purple-600"
        />

        <select
          value={selectedSource}
          onChange={e => setSelectedSource(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none"
        >
          <option value="all">All Sources ({sources.length || 17})</option>
          {sources.map((s) => (
            <option key={s.id} value={s.name}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          value={selectedModule}
          onChange={e => setSelectedModule(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none"
        >
          <option value="all">All Modules</option>
          <option value="M1">M1 · ReelRush</option>
          <option value="M2">M2 · Visual Forge</option>
          <option value="M3">M3 · Deep Annotator</option>
          <option value="M4">M4 · Vibe Coding</option>
          <option value="M5">M5 · Brand Buzz</option>
          <option value="M6">M6 · Agentic Handle</option>
        </select>

        <select
          value={selectedLevel}
          onChange={e => setSelectedLevel(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none"
        >
          <option value="all">All Levels (Toughness)</option>
          <option value="Beginner">Beginner</option>
          <option value="Intermediate">Intermediate</option>
          <option value="Expert">Expert</option>
        </select>

        <select
          value={selectedStatus}
          onChange={e => setSelectedStatus(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none"
        >
          <option value="all">All Workflow Statuses</option>
          <option value="REVIEW_PENDING">REVIEW_PENDING</option>
          <option value="APPROVED">APPROVED</option>
          <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
        </select>

        <select
          value={sortBy}
          onChange={e => setSortBy(e.target.value as 'confidence_asc' | 'older_first')}
          className="px-3 py-2 border border-purple-300 bg-purple-50 text-purple-900 font-bold rounded-lg focus:outline-none"
        >
          <option value="confidence_asc">Lowest Confidence First</option>
          <option value="older_first">Older Pending Next</option>
        </select>

        {(search || selectedSource !== 'all' || selectedModule !== 'all' || selectedLevel !== 'all' || selectedStatus !== 'all') && (
          <button
            onClick={() => {
              setSearch('');
              setSelectedSource('all');
              setSelectedModule('all');
              setSelectedLevel('all');
              setSelectedStatus('all');
            }}
            className="text-purple-800 font-bold hover:underline"
          >
            Reset
          </button>
        )}
      </div>

      {/* TABLE */}
      <div className="bg-white border border-gray-200 rounded-3xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50/80 border-b border-gray-200 text-gray-500 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-3.5 px-4">Opportunity</th>
                <th className="py-3.5 px-4">Source</th>
                <th className="py-3.5 px-4">Module</th>
                <th className="py-3.5 px-4">Compensation</th>
                <th className="py-3.5 px-4">Stage 1 AI</th>
                <th className="py-3.5 px-4">Referral Info</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {queue.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-gray-400">
                    No gigs currently pending reviewer approval.
                  </td>
                </tr>
              ) : (
                queue.map(gig => (
                  <tr key={gig.id} className="hover:bg-gray-50/60 transition">
                    <td className="py-3.5 px-4">
                      <Link
                        href={`/backoffice/reviewer/gig/${gig.id}`}
                        className="font-bold text-gray-900 hover:text-purple-700 block text-xs"
                      >
                        {gig.title}
                      </Link>
                      <div className="text-[11px] text-gray-400 mt-0.5">
                        {gig.company} · ID: {gig.external_gig_id}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 font-semibold text-gray-700">{gig.source_name}</td>

                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap items-center gap-1">
                        {gig.track_id ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            {gig.track_id}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            Unclassified
                          </span>
                        )}
                        {gig.level && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                              gig.level === 'Beginner'
                                ? 'bg-teal-50 text-teal-800 border-teal-200'
                                : gig.level === 'Expert'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-sky-50 text-sky-800 border-sky-200'
                            }`}
                          >
                            {gig.level}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 font-semibold text-gray-700">
                      {gig.payment_amount || <span className="text-gray-400 italic">Not disclosed</span>}
                    </td>

                    <td className="py-3.5 px-4">
                      <span className="font-bold text-emerald-700">
                        {((gig.latest_ai_stage1?.confidence ?? 0.95) * 100).toFixed(0)}%
                      </span>
                    </td>

                    <td className="py-3.5 px-4">
                      {gig.referral_record ? (
                        <div className="text-[11px]">
                          <span className="text-emerald-700 font-bold">✓ {gig.referral_record.referral_id || 'Recorded'}</span>
                          <span className="text-[10px] text-gray-400 block">{gig.referral_record.referral_requirement}</span>
                        </div>
                      ) : (
                        <span className="text-rose-600 font-bold text-[10px]">Missing</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        gig.internal_status === 'APPROVED' ? 'bg-sky-100 text-sky-800' :
                        gig.internal_status === 'REVIEW_PENDING' ? 'bg-purple-100 text-purple-800' :
                        'bg-amber-100 text-amber-800'
                      }`}>
                        {gig.internal_status}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <Link
                        href={`/backoffice/reviewer/gig/${gig.id}`}
                        className="px-3 py-1.5 bg-purple-700 text-white rounded-lg font-bold text-xs hover:bg-purple-800 transition inline-flex items-center gap-1 shadow-sm"
                      >
                        <span>Review</span>
                        <span>→</span>
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
