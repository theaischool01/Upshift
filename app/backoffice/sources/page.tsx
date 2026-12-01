'use client';

import { useState, useEffect } from 'react';
import { appStore } from '@/lib/store';
import { fetchSources } from '@/lib/supabase';
import { Source } from '@/types';

export default function SourcesPage() {
  const [sources, setSources] = useState<Source[]>([]);
  const [fetching, setFetching] = useState(false);
  const [activeSourceLabel, setActiveSourceLabel] = useState<string>('');
  const [fetchResult, setFetchResult] = useState<any>(null);

  useEffect(() => {
    fetchSources().then(setSources);
  }, []);

  const handleToggleSource = (id: string, currentEnabled: boolean) => {
    appStore.toggleSourceEnabled(id, !currentEnabled);
    fetchSources().then(setSources);
  };

  /**
   * Executes Single-Source Fetch requests one at a time.
   * This ensures each headless Puppeteer crawl runs in its own isolated serverless invocation
   * on Vercel without ever hitting function execution timeouts.
   */
  const handleRunDiscovery = async (slug?: string) => {
    setFetching(true);
    setFetchResult(null);

    try {
      const targetList = slug
        ? sources.filter(s => s.slug === slug)
        : sources.filter(s => s.enabled);

      if (targetList.length === 0) {
        setFetchResult({ success: false, error: 'No enabled sources selected for discovery.' });
        return;
      }

      let totalFetched = 0;
      let newGigsCreated = 0;
      let skippedDuplicates = 0;
      const failures: Array<{ sourceName: string; error: string }> = [];

      for (let i = 0; i < targetList.length; i++) {
        const src = targetList[i];
        setActiveSourceLabel(
          targetList.length > 1
            ? `Crawling ${src.name} (${i + 1}/${targetList.length})...`
            : `Crawling ${src.name}...`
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
            if (Array.isArray(data.failures)) {
              failures.push(...data.failures);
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
        failures,
      });
      fetchSources().then(setSources);
    } catch (err: unknown) {
      setFetchResult({ success: false, error: err instanceof Error ? err.message : 'Fetch error' });
    } finally {
      setFetching(false);
      setActiveSourceLabel('');
    }
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-950 tracking-tight">Five External Job Sources</h1>
          <p className="text-xs text-gray-500 mt-1">
            Vercel-ready Single-Source Puppeteer &amp; ATS Crawler. Each source runs in an isolated serverless request to guarantee direct application URLs without timeouts.
          </p>
        </div>

        <button
          onClick={() => handleRunDiscovery()}
          disabled={fetching}
          className="button button-primary px-5 py-2.5 text-xs font-bold shadow-md hover:shadow-lg transition flex items-center gap-2"
        >
          <span>{fetching ? activeSourceLabel || 'Crawling...' : 'Run Discovery Across All 5 Sources ⚡'}</span>
        </button>
      </div>

      {fetchResult && (
        <div className={`p-4 rounded-2xl text-xs font-semibold border ${
          fetchResult.success
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-rose-50 border-rose-200 text-rose-900'
        }`}>
          {fetchResult.success ? (
            <div>
              <div className="font-bold flex items-center gap-2">
                <span>✓ Discovery Run Completed!</span>
              </div>
              <div className="mt-1 text-gray-600">
                Fetched {fetchResult.totalFetched} listings · Staged {fetchResult.newGigsCreated} new opportunities into the Analyzer Queue
                {fetchResult.skippedDuplicates > 0 ? ` · ${fetchResult.skippedDuplicates} already in database` : ''}.
              </div>
              {fetchResult.failures?.length > 0 && (
                <div className="mt-2 text-amber-700">
                  Warnings: {fetchResult.failures.map((f: any) => `${f.sourceName}: ${f.error}`).join(' | ')}
                </div>
              )}
            </div>
          ) : (
            <div>Error: {fetchResult.error || fetchResult.failures?.map((f: any) => f.error).join(', ')}</div>
          )}
        </div>
      )}

      {/* 5 SOURCE CARDS */}
      <div className="grid grid-cols-1 gap-4">
        {sources.map(source => (
          <div
            key={source.id}
            className={`p-6 bg-white border rounded-3xl shadow-sm transition ${
              source.enabled ? 'border-gray-200' : 'border-gray-200 bg-gray-50/50 opacity-70'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <h2 className="text-lg font-black text-gray-950">{source.name}</h2>
                  <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                    {source.access_method.replace('_', ' ')}
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    source.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-600'
                  }`}>
                    {source.enabled ? 'Enabled' : 'Disabled'}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Health: {source.source_status}
                  </span>
                </div>
                <a
                  href={source.base_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-emerald-700 hover:underline font-mono"
                >
                  {source.base_url} ↗
                </a>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleRunDiscovery(source.slug)}
                  disabled={fetching || !source.enabled}
                  className="button button-secondary text-xs px-3 py-1.5 font-bold"
                >
                  Fetch Now ↻
                </button>
                <button
                  onClick={() => handleToggleSource(source.id, source.enabled)}
                  className={`button text-xs px-3 py-1.5 font-bold ${
                    source.enabled
                      ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
                      : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                  }`}
                >
                  {source.enabled ? 'Disable' : 'Enable'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-3 bg-gray-50 rounded-xl text-xs">
              <div>
                <span className="text-gray-400 block font-medium">Rate Limit</span>
                <strong className="text-gray-900">{source.rate_limit_per_min} req / min</strong>
              </div>
              <div>
                <span className="text-gray-400 block font-medium">Referral Scheme</span>
                <strong className="text-gray-900">{source.referral_url ? 'Configured' : 'Direct Link'}</strong>
              </div>
              <div>
                <span className="text-gray-400 block font-medium">Last Successful Run</span>
                <strong className="text-gray-900">
                  {source.last_successful_run ? new Date(source.last_successful_run).toLocaleTimeString() : 'Pending'}
                </strong>
              </div>
              <div>
                <span className="text-gray-400 block font-medium">Attribution Policy</span>
                <strong className="text-gray-900">Compliant (No automated submissions)</strong>
              </div>
            </div>

            {source.referral_terms && (
              <p className="mt-3 text-[11px] text-gray-500 italic">
                &ldquo;{source.referral_terms}&rdquo;
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
