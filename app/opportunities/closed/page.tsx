import Link from 'next/link';
import { Navbar, Footer } from '@/components/Navbar';
import { TRACK_MODULES } from '@/types';
import { fetchRecentlyClosedGigs } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export default async function RecentlyClosedPage() {
  const closedGigs = await fetchRecentlyClosedGigs();

  return (
    <>
      <Navbar />
      <main className="py-10 bg-[#f7f9f6] min-h-screen">
        <div className="page-shell">
          <div className="mb-8">
            <Link
              href="/opportunities"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 hover:underline mb-4"
            >
              ← Back to active opportunities
            </Link>
            <h1 className="text-3xl font-extrabold text-gray-950 tracking-tight">
              Recently Closed Opportunities
            </h1>
            <p className="text-gray-500 text-xs mt-1 max-w-xl">
              These gigs were previously tracked on UpShift, but are no longer accepting applications or have been removed from the client portal. Retained for 30 days for reference.
            </p>
          </div>

          {closedGigs.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-12 text-center">
              <div className="text-3xl mb-2">📁</div>
              <h3 className="text-base font-bold text-gray-800">No recently closed gigs</h3>
              <p className="text-xs text-gray-500 mt-1">
                All currently tracked opportunities are active or pending review.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {closedGigs.map(gig => {
                const moduleInfo = gig.track_id ? TRACK_MODULES[gig.track_id] : null;

                return (
                  <article
                    key={gig.id}
                    className="p-6 bg-white border border-gray-200 rounded-2xl opacity-80 hover:opacity-100 transition"
                  >
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <span className="text-[11px] font-bold text-gray-500 bg-gray-100 px-2.5 py-1 rounded-md">
                        {gig.track_id} · {moduleInfo?.name || 'Archive'}
                      </span>
                      <span className="text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-200">
                        Applications Closed
                      </span>
                    </div>

                    <h2 className="text-base font-bold text-gray-900 mb-1">{gig.title}</h2>
                    <p className="text-xs text-gray-500 line-clamp-2 mb-4">{gig.short_description}</p>

                    <div className="flex items-center justify-between text-xs text-gray-500 pt-3 border-t border-gray-100">
                      <span>Level: {gig.level}</span>
                      <span>Compensation: {gig.payment_amount || 'Not disclosed'}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
