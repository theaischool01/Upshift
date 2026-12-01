// ============================================================================
// UPSHIFT PLATFORM: Public Navbar
// ============================================================================

import Link from 'next/link';

export function Navbar() {
  return (
    <header className="site-header">
      <div className="header-inner">
        <Link href="/opportunities" className="brand">
          <div className="brand-mark">↑</div>
          <div>
            UpShift <span className="brand-light">Opportunities</span>
          </div>
        </Link>
        <div className="flex items-center gap-4">
          <Link
            href="/opportunities/closed"
            className="text-xs font-semibold text-gray-500 hover:text-emerald-700 transition"
          >
            Recently Closed
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 hover:bg-emerald-50 text-gray-700 hover:text-emerald-800 border border-gray-200 transition"
          >
            <span>Staff Back Office</span>
            <span className="text-[10px] bg-emerald-600 text-white px-1.5 py-0.5 rounded">Login</span>
          </Link>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-gray-200 bg-white py-8 mt-16 text-center text-xs text-gray-500">
      <div className="header-inner flex flex-col md:flex-row items-center justify-between gap-4">
        <div>
          <span className="font-bold text-gray-800">UpShift Opportunities</span> · Verified Gig Discovery & Publishing Platform
        </div>
        <div className="flex items-center gap-6">
          <Link href="/opportunities" className="hover:text-emerald-700">Explore Gigs</Link>
          <Link href="/opportunities/closed" className="hover:text-emerald-700">Closed Archive</Link>
          <Link href="/login" className="hover:text-emerald-700">Back Office</Link>
        </div>
      </div>
    </footer>
  );
}
