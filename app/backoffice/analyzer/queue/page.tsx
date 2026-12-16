'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { appStore } from '@/lib/store';
import { fetchAllGigs, fetchSources } from '@/lib/supabase';
import { Gig, Source } from '@/types';

function getGigAiProvider(gig: Gig): 'groq' | 'gemini' | 'rules_fallback' | 'unknown' {
  const p = (gig.latest_ai_stage1?.result_json as any)?.provider;
  if (p === 'groq' || p === 'gemini' || p === 'rules_fallback') return p;
  const ev = gig.latest_ai_stage1?.evidence || '';
  if (ev.startsWith('[Groq AI]')) return 'groq';
  if (ev.startsWith('[Gemini AI]')) return 'gemini';
  if (ev.startsWith('[Rubric Rules]')) return 'rules_fallback';
  return 'unknown';
}

export default function AnalyzerQueuePage() {
  const [gigs, setGigs] = useState<Gig[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [search, setSearch] = useState('');
  const [selectedSource, setSelectedSource] = useState('all');
  const [selectedModule, setSelectedModule] = useState('all');
  const [selectedLevel, setSelectedLevel] = useState('all');
  const [selectedProvider, setSelectedProvider] = useState('all');
  const [reclassifying, setReclassifying] = useState(false);
  const [reclassifyProgress, setReclassifyProgress] = useState('');
  const [reclassifyReport, setReclassifyReport] = useState<any>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 50;

  const loadData = () => {
    fetchAllGigs().then(setGigs);
    fetchSources().then(setSources);
  };

  useEffect(() => {
    loadData();
  }, []);

  const analyzerGigs = useMemo(() => {
    return gigs.filter(g =>
      [
        'ANALYZER_PENDING',
        'ANALYZER_IN_PROGRESS',
        'DISCOVERED',
        'ANALYZER_SUBMITTED',
        'AI_STAGE_1_FAILED',
      ].includes(g.internal_status)
    );
  }, [gigs]);

  const fallbackGigs = useMemo(() => {
    return analyzerGigs.filter(g => {
      if (selectedSource !== 'all' && g.source_name !== selectedSource) return false;
      return getGigAiProvider(g) === 'rules_fallback';
    });
  }, [analyzerGigs, selectedSource]);

  const fallbackCount = fallbackGigs.length;

  const handleReclassifyFallback = async () => {
    if (fallbackGigs.length === 0) return;
    setReclassifying(true);
    setReclassifyReport(null);

    const BATCH_SIZE = 20;
    const MAX_BATCHES_PER_CLICK = 3; // Up to 60 gigs per click, sent as fast 20-gig waves
    const targetIds = fallbackGigs.slice(0, BATCH_SIZE * MAX_BATCHES_PER_CLICK).map((g) => g.id);
    const totalWaves = Math.ceil(targetIds.length / BATCH_SIZE);

    let processedCount = 0;
    let upgradedCount = 0;
    let stillFallbackCount = 0;
    const aiProviderBreakdown = { groq: 0, gemini: 0, rules_fallback: 0 };
    let errorMessage = '';

    try {
      for (let wave = 0; wave < totalWaves; wave++) {
        const chunkIds = targetIds.slice(wave * BATCH_SIZE, (wave + 1) * BATCH_SIZE);
        setReclassifyProgress(`Batch ${wave + 1}/${totalWaves} (${chunkIds.length} gigs)...`);

        const res = await fetch('/api/ai/reclassify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gigIds: chunkIds,
            limit: chunkIds.length,
            sourceName: selectedSource !== 'all' ? selectedSource : undefined,
          }),
        });

        const rawText = await res.text();
        let data: any = null;
        try {
          data = JSON.parse(rawText);
        } catch {
          errorMessage = `Server returned HTTP ${res.status} (${rawText.slice(0, 120) || 'Gateway timeout'}). Please retry in a moment.`;
          break;
        }

        if (!res.ok || !data?.success) {
          errorMessage = data?.error || `Re-classification failed (HTTP ${res.status})`;
          break;
        }

        processedCount += data.processedCount || 0;
        upgradedCount += data.upgradedCount || 0;
        stillFallbackCount += data.stillFallbackCount || 0;
        if (data.aiProviderBreakdown) {
          aiProviderBreakdown.groq += data.aiProviderBreakdown.groq || 0;
          aiProviderBreakdown.gemini += data.aiProviderBreakdown.gemini || 0;
          aiProviderBreakdown.rules_fallback += data.aiProviderBreakdown.rules_fallback || 0;
        }

        // Stop early if Groq & Gemini are currently rate-limited so we don't spam remaining waves
        if ((data.upgradedCount || 0) === 0 && (data.stillFallbackCount || 0) > 0) {
          break;
        }
      }

      const remainingFallbackCount = Math.max(0, fallbackCount - upgradedCount);
      setReclassifyReport({
        success: !errorMessage || upgradedCount > 0,
        error: errorMessage || undefined,
        processedCount,
        upgradedCount,
        stillFallbackCount,
        remainingFallbackCount,
        aiProviderBreakdown,
      });
      loadData();
    } catch (err: unknown) {
      setReclassifyReport({
        success: false,
        error: err instanceof Error ? err.message : 'Failed to re-classify gigs',
      });
    } finally {
      setReclassifying(false);
      setReclassifyProgress('');
    }
  };

  const queue = useMemo(() => {
    return analyzerGigs.filter(g => {
      if (search.trim()) {
        const q = search.toLowerCase();
        if (!g.title.toLowerCase().includes(q) && !g.company.toLowerCase().includes(q) && !g.external_gig_id.toLowerCase().includes(q)) {
          return false;
        }
      }

      if (selectedSource !== 'all' && g.source_name !== selectedSource) return false;
      if (selectedModule === 'UNCLASSIFIED') {
        if (g.track_id) return false;
      } else if (selectedModule !== 'all' && g.track_id !== selectedModule) {
        return false;
      }
      if (selectedLevel !== 'all' && g.level !== selectedLevel) {
        return false;
      }
      if (selectedProvider !== 'all' && getGigAiProvider(g) !== selectedProvider) {
        return false;
      }

      return true;
    });
  }, [analyzerGigs, search, selectedSource, selectedModule, selectedLevel, selectedProvider]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, selectedSource, selectedModule, selectedLevel, selectedProvider]);

  const totalPages = Math.max(1, Math.ceil(queue.length / PAGE_SIZE));
  const startIdx = (currentPage - 1) * PAGE_SIZE;
  const paginatedQueue = queue.slice(startIdx, startIdx + PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-950 tracking-tight">Analyzer Initial Review Queue</h1>
          <p className="text-xs text-gray-500 mt-1">
            Gigs discovered from external boards that passed Stage 1 AI extraction. Open external portal and record affiliate/referral attribution.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {fallbackCount > 0 && (
            <button
              type="button"
              onClick={handleReclassifyFallback}
              disabled={reclassifying}
              className="text-xs font-bold px-3.5 py-2 rounded-xl bg-amber-50 text-amber-950 border border-amber-300 hover:bg-amber-100 disabled:opacity-50 transition shadow-sm"
            >
              {reclassifying
                ? reclassifyProgress || 'Re-classifying with Groq / Gemini...'
                : `Re-classify Fallback with AI (${fallbackCount}) ✨`}
            </button>
          )}
          <div className="text-xs font-bold text-gray-500 bg-white border border-gray-200 px-3 py-1.5 rounded-lg shadow-sm">
            {queue.length} Queue Items
          </div>
        </div>
      </div>

      {reclassifyReport && (
        <div
          className={`p-4 rounded-2xl border text-xs ${
            reclassifyReport.success
              ? reclassifyReport.upgradedCount > 0
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {reclassifyReport.success ? (
            <div className="flex flex-wrap items-center gap-2">
              <strong>✨ AI Re-classification:</strong>
              <span>
                Processed {reclassifyReport.processedCount} gigs · Upgraded{' '}
                <strong>{reclassifyReport.upgradedCount}</strong> with live AI (Groq:{' '}
                <strong>{reclassifyReport.aiProviderBreakdown?.groq || 0}</strong>, Gemini:{' '}
                <strong>{reclassifyReport.aiProviderBreakdown?.gemini || 0}</strong>)
                {reclassifyReport.stillFallbackCount > 0
                  ? ` · ${reclassifyReport.stillFallbackCount} still rate-limited (try again in 1–2 min)`
                  : ''}
                {reclassifyReport.remainingFallbackCount > 0
                  ? ` · ${reclassifyReport.remainingFallbackCount} fallback gigs remaining`
                  : ' · All fallback gigs upgraded!'}
              </span>
            </div>
          ) : (
            <div>Re-classification Error: {reclassifyReport.error}</div>
          )}
        </div>
      )}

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
          <option value="all">All Modules (M1–M6)</option>
          <option value="M1">M1 · ReelRush</option>
          <option value="M2">M2 · Visual Forge</option>
          <option value="M3">M3 · Deep Annotator</option>
          <option value="M4">M4 · Vibe Coding</option>
          <option value="M5">M5 · Brand Buzz</option>
          <option value="M6">M6 · Agentic Handle</option>
          <option value="UNCLASSIFIED">Unclassified (Needs Review)</option>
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
          value={selectedProvider}
          onChange={e => setSelectedProvider(e.target.value)}
          className="px-3 py-2 border border-gray-300 rounded-lg bg-white focus:outline-none"
        >
          <option value="all">All AI Engines</option>
          <option value="groq">Groq AI</option>
          <option value="gemini">Gemini AI</option>
          <option value="rules_fallback">Rules Fallback</option>
        </select>

        {(search || selectedSource !== 'all' || selectedModule !== 'all' || selectedLevel !== 'all' || selectedProvider !== 'all') && (
          <button
            onClick={() => {
              setSearch('');
              setSelectedSource('all');
              setSelectedModule('all');
              setSelectedLevel('all');
              setSelectedProvider('all');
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
              {paginatedQueue.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-gray-400">
                    No gigs match current filter criteria.
                  </td>
                </tr>
              ) : (
                paginatedQueue.map(gig => {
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
                          {Boolean((gig.latest_ai_stage1?.result_json as any)?.secondary_module) && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                              +{(gig.latest_ai_stage1?.result_json as any).secondary_module}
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
                        {gig.latest_ai_stage1?.status === 'needs_review' || !gig.track_id ? (
                          <div className="flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                            <span className="font-bold text-amber-800">Needs Review</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                            <span className="font-bold text-emerald-800">Passed</span>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="text-[10px] text-gray-400">
                            {((gig.latest_ai_stage1?.confidence ?? 0.85) * 100).toFixed(0)}%
                          </span>
                          {(() => {
                            const provider = getGigAiProvider(gig);
                            if (provider === 'groq') {
                              return (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  Groq AI
                                </span>
                              );
                            }
                            if (provider === 'gemini') {
                              return (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
                                  Gemini AI
                                </span>
                              );
                            }
                            if (provider === 'rules_fallback') {
                              return (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                  Rules Fallback
                                </span>
                              );
                            }
                            return null;
                          })()}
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

        {/* PAGINATION CONTROLS */}
        {queue.length > PAGE_SIZE && (
          <div className="px-6 py-4 bg-gray-50/70 border-t border-gray-200 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="text-gray-500 font-semibold">
              Showing <strong>{startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, queue.length)}</strong> of <strong>{queue.length}</strong> queue items
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-40 transition"
              >
                ← Previous
              </button>
              <span className="px-2.5 py-1 font-bold text-gray-700">
                Page {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-40 transition"
              >
                Next →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
