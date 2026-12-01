'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { Navbar, Footer } from '@/components/Navbar';
import { TRACK_MODULES, TrackModuleId, OpportunityDoor, ExperienceLevel, Gig } from '@/types';
import { fetchLiveGigs } from '@/lib/supabase';

export default function OpportunitiesPage() {
  const [selectedDoor, setSelectedDoor] = useState<OpportunityDoor>('Digital Gigs');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTrack, setSelectedTrack] = useState<string>('all');
  const [selectedLevel, setSelectedLevel] = useState<string>('all');
  const [selectedCompType, setSelectedCompType] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'priority' | 'recent'>('priority');
  const [liveGigs, setLiveGigs] = useState<Gig[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchLiveGigs()
      .then(gigs => setLiveGigs(gigs || []))
      .catch(() => setLiveGigs([]))
      .finally(() => setLoading(false));
  }, []);

  const filteredGigs = useMemo(() => {
    if (selectedDoor !== 'Digital Gigs') {
      return [];
    }

    return liveGigs.filter(gig => {
      // 0. Strictly match Digital Gigs door
      if (gig.opportunity_door && gig.opportunity_door !== 'Digital Gigs') {
        return false;
      }

      // 1. Search filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesTitle = gig.title.toLowerCase().includes(query);
        const matchesDesc = gig.short_description.toLowerCase().includes(query);
        if (!matchesTitle && !matchesDesc) return false;
      }

      // 2. Track filter
      if (selectedTrack !== 'all' && gig.track_id !== selectedTrack) {
        return false;
      }

      // 3. Level filter
      if (selectedLevel !== 'all' && gig.level !== selectedLevel) {
        return false;
      }

      // 4. Compensation type filter
      if (selectedCompType !== 'all') {
        if (selectedCompType === 'disclosed' && !gig.payment_amount) return false;
        if (selectedCompType === 'undisclosed' && gig.payment_amount) return false;
        if (['hourly', 'fixed'].includes(selectedCompType) && gig.compensation_type !== selectedCompType) return false;
      }

      return true;
    }).sort((a, b) => {
      if (sortBy === 'priority') {
        return (b.priority ?? 0) - (a.priority ?? 0);
      }
      return new Date(b.posted_at || 0).getTime() - new Date(a.posted_at || 0).getTime();
    });
  }, [liveGigs, selectedDoor, searchQuery, selectedTrack, selectedLevel, selectedCompType, sortBy]);

  return (
    <>
      <Navbar />
      <main>
        <div className="page-shell">
          {/* HERO SECTION */}
          <section className="hero">
            <div className="hero-copy">
              <p className="eyebrow">OPPORTUNITY BOARD</p>
              <h1>
                Find work that moves you <span>forward.</span>
              </h1>
              <p className="hero-description">
                Explore verified opportunities across AI video, brand design, data evaluation, vibe coding, growth marketing and autonomous agents. Multi-stage evidence verification ensures every opportunity is genuine and active.
              </p>
            </div>
            <div className="hero-stat">
              <span className="stat-number">{liveGigs.length}</span>
              <span className="stat-caption">Live Verified Gigs</span>
            </div>
          </section>

          {/* 4 OPPORTUNITY DOORS */}
          <div className="mt-8 flex flex-wrap items-center gap-2 border-b border-gray-200 pb-4">
            {(['Digital Gigs', 'Startups', 'Local Businesses', 'Ideas'] as OpportunityDoor[]).map(door => (
              <button
                key={door}
                onClick={() => setSelectedDoor(door)}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                  selectedDoor === door
                    ? 'bg-emerald-800 text-white shadow-sm'
                    : 'bg-white text-gray-700 hover:bg-gray-100 border border-gray-200'
                }`}
              >
                <span>{door}</span>
                {door === 'Digital Gigs' && (
                  <span className="bg-emerald-600 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                    Primary
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* BROWSE LAYOUT */}
          <div className="browse-layout">
            {/* SIDEBAR FILTERS */}
            <aside className="filters-panel">
              <div className="filters-heading">
                <div>
                  <p className="eyebrow">FILTERS</p>
                  <h2>Refine Search</h2>
                </div>
                {(searchQuery || selectedTrack !== 'all' || selectedLevel !== 'all' || selectedCompType !== 'all') && (
                  <button
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedTrack('all');
                      setSelectedLevel('all');
                      setSelectedCompType('all');
                    }}
                    className="text-xs text-emerald-800 font-bold hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className="space-y-4 text-xs font-semibold text-gray-700">
                {/* Search */}
                <div>
                  <label className="block mb-1.5 font-bold text-gray-900">Search Keywords</label>
                  <input
                    type="search"
                    placeholder="Search by title, skill..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>

                {/* Modules M1 - M6 */}
                <div>
                  <label className="block mb-1.5 font-bold text-gray-900">Module Category</label>
                  <select
                    value={selectedTrack}
                    onChange={e => setSelectedTrack(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-emerald-600 bg-white"
                  >
                    <option value="all">All Modules (M1–M6)</option>
                    {Object.values(TRACK_MODULES).map(mod => (
                      <option key={mod.id} value={mod.id}>
                        {mod.id} · {mod.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Experience Level */}
                <div>
                  <label className="block mb-1.5 font-bold text-gray-900">Experience Level</label>
                  <select
                    value={selectedLevel}
                    onChange={e => setSelectedLevel(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-emerald-600 bg-white"
                  >
                    <option value="all">All Levels</option>
                    <option value="Beginner">Beginner</option>
                    <option value="Intermediate">Intermediate</option>
                    <option value="Expert">Expert</option>
                  </select>
                </div>

                {/* Compensation */}
                <div>
                  <label className="block mb-1.5 font-bold text-gray-900">Compensation</label>
                  <select
                    value={selectedCompType}
                    onChange={e => setSelectedCompType(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-emerald-600 bg-white"
                  >
                    <option value="all">Any Compensation</option>
                    <option value="hourly">Hourly Rate</option>
                    <option value="fixed">Fixed Price</option>
                    <option value="disclosed">Disclosed Only</option>
                    <option value="undisclosed">Not Disclosed Only</option>
                  </select>
                </div>

                {/* Sort */}
                <div>
                  <label className="block mb-1.5 font-bold text-gray-900">Sort By</label>
                  <select
                    value={sortBy}
                    onChange={e => setSortBy(e.target.value as 'priority' | 'recent')}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-emerald-600 bg-white"
                  >
                    <option value="priority">Recommended & Priority</option>
                    <option value="recent">Most Recently Posted</option>
                  </select>
                </div>
              </div>

              {/* Module Alert Subscription Box */}
              <div className="mt-8 pt-6 border-t border-gray-200">
                <p className="font-bold text-xs text-gray-900 mb-1">Get Module Alerts</p>
                <p className="text-[11px] text-gray-500 mb-3">
                  Receive instant notifications when new gigs in your module are published.
                </p>
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    alert('Subscription saved! You will receive verified gig alerts.');
                  }}
                  className="space-y-2"
                >
                  <input
                    type="email"
                    required
                    placeholder="Enter your email"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                  <button
                    type="submit"
                    className="w-full button button-primary text-xs py-2"
                  >
                    Subscribe to Alerts
                  </button>
                </form>
              </div>
            </aside>

            {/* RESULTS GRID */}
            <div className="results-area">
              <div className="results-heading flex items-center justify-between mb-4">
                <div>
                  <p className="eyebrow">VERIFIED OPPORTUNITIES</p>
                  <h2>{selectedDoor}</h2>
                </div>
                <div className="text-xs text-gray-500 font-semibold">
                  {selectedDoor === 'Digital Gigs'
                    ? `Showing ${filteredGigs.length} ${filteredGigs.length === 1 ? 'opportunity' : 'opportunities'}`
                    : 'Coming Soon'}
                </div>
              </div>

              {selectedDoor !== 'Digital Gigs' ? (
                <div className="bg-white border border-gray-200 rounded-2xl p-14 text-center shadow-sm">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 text-2xl mb-4 border border-emerald-100">
                    🚀
                  </div>
                  <h3 className="text-xl font-extrabold text-gray-900 tracking-tight">
                    {selectedDoor} — Coming Soon
                  </h3>
                  <p className="text-xs text-gray-500 max-w-md mx-auto mt-2 mb-6 leading-relaxed">
                    We&apos;re curating verified opportunities for <strong>{selectedDoor}</strong>. In the meantime, explore our active freelance opportunities under Digital Gigs.
                  </p>
                  <button
                    onClick={() => setSelectedDoor('Digital Gigs')}
                    className="button button-primary text-xs px-5 py-2.5 font-bold"
                  >
                    Browse Digital Gigs →
                  </button>
                </div>
              ) : loading ? (
                <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center text-xs text-gray-500 font-semibold">
                  <div className="text-2xl mb-2 animate-spin inline-block">↻</div>
                  <div>Loading live verified opportunities...</div>
                </div>
              ) : liveGigs.length === 0 ? (
                <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center">
                  <div className="text-4xl mb-3">⚡</div>
                  <h3 className="text-lg font-bold text-gray-800">No opportunities published yet</h3>
                  <p className="text-xs text-gray-500 max-w-md mx-auto mt-2 mb-4">
                    Sample data has been cleared! The system is ready for live discovery. Head to the Back-office to fetch gigs from the 5 sources, review them through the AI and human pipelines, and publish them live.
                  </p>
                  <a
                    href="/backoffice/sources"
                    className="button button-primary text-xs inline-flex items-center gap-1.5"
                  >
                    <span>Run Live Discovery Across 5 Sources</span>
                    <span>→</span>
                  </a>
                </div>
              ) : filteredGigs.length === 0 ? (
                <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center">
                  <div className="text-3xl mb-3">🔍</div>
                  <h3 className="text-lg font-bold text-gray-800">No opportunities match your filter</h3>
                  <p className="text-xs text-gray-500 max-w-sm mx-auto mt-2 mb-4">
                    Try clearing some filters or searching for broader terms like "AI", "Video", or "Next.js".
                  </p>
                  <button
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedTrack('all');
                      setSelectedLevel('all');
                      setSelectedCompType('all');
                    }}
                    className="button button-secondary text-xs"
                  >
                    Reset all filters
                  </button>
                </div>
              ) : (
                <div className="gig-grid">
                  {filteredGigs.map(gig => {
                    const moduleInfo = gig.track_id ? TRACK_MODULES[gig.track_id] : null;

                    return (
                      <article key={gig.id} className="gig-card">
                        <div className="card-topline">
                          <span className="module-pill">
                            {gig.track_id} · {moduleInfo?.name || 'Digital Opportunity'}
                          </span>
                          <span className="status-pill status-active">
                            Active
                          </span>
                        </div>

                        <div className="gig-title-row">
                          <h2>
                            <Link href={`/opportunities/${gig.id}`}>
                              {gig.title}
                            </Link>
                          </h2>
                          {gig.is_featured && (
                            <span className="featured-label">Featured</span>
                          )}
                        </div>

                        <p className="gig-description">
                          {gig.short_description}
                        </p>

                        <div className="gig-meta">
                          <div>
                            <span className="meta-label">Compensation</span>
                            <strong>
                              {gig.payment_amount || 'Not disclosed'}
                            </strong>
                          </div>
                          <div>
                            <span className="meta-label">Experience Level</span>
                            <strong>{gig.level}</strong>
                          </div>
                        </div>

                        <div className="card-tags">
                          <span className="tag">{gig.level}</span>
                          {gig.compensation_type && (
                            <span className="tag">{gig.compensation_type}</span>
                          )}
                          <span className="tag text-gray-400">
                            Posted: {gig.posted_at || 'Recently'}
                          </span>
                        </div>

                        <div className="card-actions">
                          <Link
                            href={`/opportunities/${gig.id}`}
                            className="button button-secondary"
                          >
                            View details
                          </Link>
                          <a
                            href={`/go/${gig.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="button button-primary"
                          >
                            Apply ↗
                          </a>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
