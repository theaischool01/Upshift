'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { appStore } from '@/lib/store';
import { fetchAllGigs } from '@/lib/supabase';
import { Gig } from '@/types';

export default function AnalyzerQueuePage() {
  const [gigs, setGigs] = useState<Gig[]>([]);
  const [search, setSearch] = useState('');
  const [selectedSource, setSelectedSource] = useState('all');
  const [selectedModule, setSelectedModule] = useState('all');

  useEffect(() => {
    fetchAllGigs().then(setGigs);
  }, []);

  const queue = useMemo(() => {
    return gigs.filter(g => {
      // Analyzer sees discovered, pending, and in-progress gigs
      const isAnalyzerQueue = ['ANALYZER_PENDING', 'ANALYZER_IN_PROGRESS', 'DISCOVERED', 'ANALYZER_SUBMITTED'].includes(g.internal_status);
      if (!isAnalyzerQueue) return false;

      if (search.trim()) {
        const q = search.toLowerCase();
        if (!g.title.toLowerCase().includes(q) && !g.company.toLowerCase().includes(q) && !g.external_gig_id.toLowerCase().includes(q)) {
          return false;
        }
      }

      if (selectedSource !== 'all' && g.source_name !== selectedSource) return false;
      if (selectedModule !== 'all' && g.track_id !== selectedModule) return false;

      return true;
    });
  }, [gigs, search, selectedSource, selectedModule]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-950 tracking-tight">Analyzer Initial Review Queue</h1>
          <p className="text-xs text-gray-500 mt-1">
            Gigs discovered from external boards that passed Stage 1 AI extraction. Open external portal and record affiliate/referral attribution.
          </p>
        </div>
        <div className="text-xs font-bold text-gray-500 bg-white border border-gray-200 px-3 py-1.5 rounded-lg shadow-sm">
          {queue.length} Queue Items
        </div>
      </div>

      {/* FILTER BAR */}
      <div className="p-4 bg-white border border-gray-200 rounded-2xl flex flex-wrap items-center gap-3 text-xs">
        <input
          type="search"
          placeholder="Search by title, ID, company..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="flex-1 min-w-[220px] px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-emerald-600"
        />

        <select
          value={selectedSource}
          onChange={e => setSelectedSource(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none"
        >
          <option value="all">All Sources (5)</option>
          <option value="Micro1">Micro1</option>
          <option value="Mercor">Mercor</option>
          <option value="Aligner">Aligner</option>
          <option value="Trainplex">Trainplex</option>
          <option value="Turing">Turing</option>
        </select>

        <select
          value={selectedModule}
          onChange={e => setSelectedModule(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none"
        >
          <option value="all">All Modules (M1–M6)</option>
          <option value="M1">M1 · ReelRush</option>
          <option value="M2">M2 · Visual Forge</option>
          <option value="M3">M3 · Deep Annotator</option>
          <option value="M4">M4 · Vibe Coding</option>
          <option value="M5">M5 · Brand Buzz</option>
          <option value="M6">M6 · Agentic Handle</option>
        </select>

        {(search || selectedSource !== 'all' || selectedModule !== 'all') && (
          <button
            onClick={() => {
              setSearch('');
              setSelectedSource('all');
              setSelectedModule('all');
            }}
            className="text-emerald-800 font-bold hover:underline"
          >
            Reset
          </button>
        )}
      </div>

      {/* QUEUE TABLE */}
      <div className="bg-white border border-gray-200 rounded-3xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50/80 border-b border-gray-200 text-gray-500 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-3.5 px-4">Opportunity</th>
                <th className="py-3.5 px-4">Source Board</th>
                <th className="py-3.5 px-4">Module</th>
                <th className="py-3.5 px-4">Compensation</th>
                <th className="py-3.5 px-4">Stage 1 AI</th>
                <th className="py-3.5 px-4">Referral Info</th>
                <th className="py-3.5 px-4">Workflow Status</th>
                <th className="py-3.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {queue.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-gray-400">
                    No gigs match current filter criteria.
                  </td>
                </tr>
              ) : (
                queue.map(gig => {
                  const isSubmitted = gig.internal_status === 'ANALYZER_SUBMITTED';

                  return (
                    <tr key={gig.id} className="hover:bg-gray-50/60 transition">
                      <td className="py-3.5 px-4">
                        <Link
                          href={`/backoffice/analyzer/gig/${gig.id}`}
                          className="font-bold text-gray-900 hover:text-emerald-700 block text-xs"
                        >
                          {gig.title}
                        </Link>
                        <div className="text-[11px] text-gray-400 mt-0.5">
                          {gig.company} · ID: {gig.external_gig_id}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-semibold text-gray-700">
                        {gig.source_name}
                      </td>

                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {gig.track_id}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 font-semibold text-gray-700">
                        {gig.payment_amount || <span className="text-gray-400 italic">Not disclosed</span>}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                          <span className="font-bold text-emerald-800">Passed</span>
                        </div>
                        <div className="text-[10px] text-gray-400">
                          Confidence: {((gig.latest_ai_stage1?.confidence ?? 0.95) * 100).toFixed(0)}%
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        {gig.referral_record ? (
                          <span className="text-emerald-700 font-bold text-[11px] flex items-center gap-1">
                            <span>✓</span>
                            <span>{gig.referral_record.referral_id || 'Recorded'}</span>
                          </span>
                        ) : (
                          <span className="text-amber-600 font-semibold text-[11px]">
                            Pending Entry
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          isSubmitted ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {gig.internal_status}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <Link
                          href={`/backoffice/analyzer/gig/${gig.id}`}
                          className={`px-3 py-1.5 rounded-lg font-bold text-xs transition inline-flex items-center gap-1 ${
                            isSubmitted
                              ? 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                              : 'bg-emerald-700 text-white hover:bg-emerald-800 shadow-sm'
                          }`}
                        >
                          <span>{isSubmitted ? 'View Details' : 'Analyze'}</span>
                          <span>→</span>
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
