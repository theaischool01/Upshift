import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Navbar, Footer } from '@/components/Navbar';
import { TRACK_MODULES } from '@/types';
import { fetchGigById } from '@/lib/supabase';

export default async function GigDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const gig = await fetchGigById(id);

  if (!gig || gig.publication_status !== 'LIVE') {
    notFound();
  }

  const moduleInfo = gig.track_id ? TRACK_MODULES[gig.track_id] : null;
  const responsibilities = gig.responsibilities ? gig.responsibilities.split(' | ') : [];
  const deliverables = gig.deliverables ? gig.deliverables.split(' | ') : [];
  const requirements = gig.requirements ? gig.requirements.split(' | ') : [];

  return (
    <>
      <Navbar />
      <main className="py-10 bg-[#f7f9f6] min-h-screen">
        <div className="max-w-4xl mx-auto px-4">
          <Link
            href="/opportunities"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 hover:underline mb-6"
          >
            ← Back to all opportunities
          </Link>

          <article className="bg-white border border-gray-200 rounded-3xl overflow-hidden shadow-sm">
            {/* TOP HEADER */}
            <div className="p-8 border-b border-gray-200 bg-gradient-to-br from-white via-emerald-50/20 to-emerald-50/40">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <span className="module-pill">
                  {gig.track_id} · {moduleInfo?.name || 'Digital Opportunity'}
                </span>
                <span className="status-pill status-active">
                  Active Verified Opportunity
                </span>
              </div>

              <h1 className="text-3xl font-extrabold text-gray-950 tracking-tight mb-3">
                {gig.title}
              </h1>

              <p className="text-gray-600 text-sm leading-relaxed mb-6">
                {gig.short_description}
              </p>

              {/* META INFO GRID */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 bg-white rounded-2xl border border-gray-200 text-xs">
                <div>
                  <span className="text-gray-400 block mb-1 font-medium">Compensation</span>
                  <strong className="text-gray-900 text-sm">
                    {gig.payment_amount || 'Not disclosed'}
                  </strong>
                </div>
                <div>
                  <span className="text-gray-400 block mb-1 font-medium">Experience Level</span>
                  <strong className="text-gray-900 text-sm">{gig.level}</strong>
                </div>
                <div>
                  <span className="text-gray-400 block mb-1 font-medium">Posted Date</span>
                  <strong className="text-gray-900 text-sm">{gig.posted_at || 'Recently'}</strong>
                </div>
              </div>

              {/* PRIMARY ACTION BAR */}
              <div className="mt-6 flex items-center justify-between gap-4">
                <a
                  href={`/go/${gig.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="button button-primary px-8 py-3 text-sm font-bold shadow-md hover:shadow-lg transition"
                >
                  Apply for this Gig ↗
                </a>
                <span className="text-xs text-gray-500 font-medium">
                  Last verified: {new Date(gig.last_checked_at).toLocaleDateString()}
                </span>
              </div>
            </div>

            {/* BODY SECTIONS */}
            <div className="p-8 space-y-8 text-sm text-gray-700">
              {/* Overview */}
              <section>
                <h2 className="text-base font-bold text-gray-950 mb-2">Opportunity Overview</h2>
                <p className="leading-relaxed text-gray-600">{gig.overview}</p>
              </section>

              {/* Responsibilities */}
              {responsibilities.length > 0 && (
                <section>
                  <h2 className="text-base font-bold text-gray-950 mb-3">Key Responsibilities</h2>
                  <ul className="space-y-2 list-disc list-inside text-gray-600">
                    {responsibilities.map((resp, i) => (
                      <li key={i}>{resp}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Deliverables */}
              {deliverables.length > 0 && (
                <section>
                  <h2 className="text-base font-bold text-gray-950 mb-3">Expected Deliverables</h2>
                  <ul className="space-y-2 list-disc list-inside text-gray-600">
                    {deliverables.map((deliv, i) => (
                      <li key={i}>{deliv}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Requirements */}
              {requirements.length > 0 && (
                <section>
                  <h2 className="text-base font-bold text-gray-950 mb-3">Requirements & Skills</h2>
                  <ul className="space-y-2 list-disc list-inside text-gray-600">
                    {requirements.map((req, i) => (
                      <li key={i}>{req}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Proof Specification */}
              {gig.proof_spec && (
                <section className="p-4 bg-emerald-50/50 border border-emerald-100 rounded-xl">
                  <h2 className="text-xs font-bold text-emerald-900 mb-1 uppercase tracking-wide">
                    Proof of Work Specification
                  </h2>
                  <p className="text-xs text-emerald-800 leading-relaxed">{gig.proof_spec}</p>
                </section>
              )}

              {/* BOTTOM APPLY BAR */}
              <div className="pt-6 border-t border-gray-200 flex items-center justify-between">
                <div>
                  <span className="text-xs text-gray-500 block">Ready to submit your application?</span>
                  <span className="text-xs font-semibold text-gray-800">You will be redirected to the verified external job portal.</span>
                </div>
                <a
                  href={`/go/${gig.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="button button-primary px-6 py-2.5 text-xs font-bold"
                >
                  Apply Now ↗
                </a>
              </div>
            </div>
          </article>
        </div>
      </main>
      <Footer />
    </>
  );
}
