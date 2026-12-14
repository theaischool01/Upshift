'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { UserRole } from '@/types';

interface SessionUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
}

export default function BackofficeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => {
    let active = true;

    async function verifyUser() {
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        if (!res.ok) {
          if (active) {
            localStorage.removeItem('upshift_session');
            router.replace(`/login?next=${encodeURIComponent(pathname)}`);
          }
          return;
        }
        const data = await res.json();
        if (active && data.authenticated && data.user) {
          setUser(data.user);
          localStorage.setItem('upshift_session', JSON.stringify(data.user));
        } else if (active) {
          router.replace('/login');
        }
      } catch {
        if (active) router.replace('/login');
      } finally {
        if (active) setCheckingAuth(false);
      }
    }

    verifyUser();
    return () => {
      active = false;
    };
  }, [pathname, router]);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    if (typeof window !== 'undefined') {
      localStorage.removeItem('upshift_session');
    }
    router.replace('/login');
    router.refresh();
  };

  const navItemClass = (href: string) => {
    const active = pathname === href || pathname.startsWith(href + '/');
    return `flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition ${
      active
        ? 'bg-emerald-600 text-white shadow-sm'
        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
    }`;
  };

  if (checkingAuth || !user) {
    return (
      <div className="min-h-screen bg-[#0b132b] flex items-center justify-center text-slate-300 text-xs font-semibold">
        Verifying Back-Office Session...
      </div>
    );
  }

  const role = user.role;

  return (
    <div className="min-h-screen flex bg-[#f7f9f6]">
      {/* DEEP NAVY SIDEBAR */}
      <aside className="w-64 bg-[#0b132b] text-slate-200 flex flex-col flex-shrink-0 min-h-screen border-r border-slate-800">
        <div className="p-5 border-b border-slate-800/80">
          <Link href="/opportunities" className="inline-flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white font-black grid place-items-center text-sm">
              ↑
            </span>
            <div>
              <span className="font-extrabold text-base text-white tracking-tight block leading-tight">
                UpShift
              </span>
              <span className="text-[10px] text-slate-400 font-mono">BACK OFFICE</span>
            </div>
          </Link>
        </div>

        {/* AUTHENTICATED STAFF PROFILE BADGE */}
        <div className="p-4 mx-3 my-3 bg-slate-900/90 rounded-2xl border border-slate-800 text-xs">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
              Signed In As
            </span>
            <span
              className={`text-[10px] px-2 py-0.5 rounded-full font-bold capitalize ${
                role === 'analyzer'
                  ? 'bg-sky-900/80 text-sky-200 border border-sky-700'
                  : role === 'reviewer'
                  ? 'bg-purple-900/80 text-purple-200 border border-purple-700'
                  : 'bg-amber-900/80 text-amber-200 border border-amber-700'
              }`}
            >
              {role}
            </span>
          </div>
          <div className="font-bold text-white truncate">{user.full_name}</div>
          <div className="text-[11px] text-slate-400 truncate mt-0.5">{user.email}</div>
        </div>

        {/* NAVIGATION MENUS */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {/* Analyzer Section */}
          {(role === 'analyzer' || role === 'admin') && (
            <div className="mb-4">
              <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Analyzer Workflow
              </div>
              <Link href="/backoffice/analyzer" className={navItemClass('/backoffice/analyzer')}>
                <span>📊</span>
                <span>Analyzer Dashboard</span>
              </Link>
              <Link href="/backoffice/analyzer/queue" className={navItemClass('/backoffice/analyzer/queue')}>
                <span>📥</span>
                <span>Analyzer Queue</span>
              </Link>
            </div>
          )}

          {/* Reviewer Section */}
          {(role === 'reviewer' || role === 'admin') && (
            <div className="mb-4">
              <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Reviewer Workflow
              </div>
              <Link href="/backoffice/reviewer" className={navItemClass('/backoffice/reviewer')}>
                <span>📈</span>
                <span>Reviewer Dashboard</span>
              </Link>
              <Link href="/backoffice/reviewer/queue" className={navItemClass('/backoffice/reviewer/queue')}>
                <span>⚖️</span>
                <span>Review Queue</span>
              </Link>
            </div>
          )}

          {/* System & Operations Section (Admin Only) */}
          {role === 'admin' && (
            <div className="mb-4">
              <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                System &amp; Operations
              </div>
              <Link href="/backoffice/sources" className={navItemClass('/backoffice/sources')}>
                <span>🌐</span>
                <span>Job Sources (17)</span>
              </Link>
              <Link href="/backoffice/workflows" className={navItemClass('/backoffice/workflows')}>
                <span>⚡</span>
                <span>Automation &amp; Jobs</span>
              </Link>
              <Link href="/backoffice/audit" className={navItemClass('/backoffice/audit')}>
                <span>📋</span>
                <span>Audit Trail</span>
              </Link>
            </div>
          )}

          {/* Data Export (Admin Only) */}
          {role === 'admin' && (
            <div className="pt-2">
              <a
                href="/api/csv/export?scope=approved"
                download
                className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-emerald-300 hover:bg-slate-800 hover:text-white transition"
              >
                <span>💾</span>
                <span>Export 19-Col CSV</span>
              </a>
            </div>
          )}
        </nav>

        {/* FOOTER BAR */}
        <div className="p-4 border-t border-slate-800 text-xs text-slate-400 flex items-center justify-between">
          <Link href="/opportunities" className="hover:text-white flex items-center gap-1.5">
            <span>←</span>
            <span>Public Site</span>
          </Link>
          <button
            onClick={handleLogout}
            className="hover:text-rose-400 font-semibold"
          >
            Sign Out
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        <header className="bg-white border-b border-gray-200 px-8 py-4 flex items-center justify-between sticky top-0 z-30">
          <div>
            <div className="text-xs text-gray-500 font-medium">UpShift Production Back-Office</div>
            <div className="text-base font-bold text-gray-900">
              {role === 'analyzer'
                ? 'Human Analyzer Portal'
                : role === 'reviewer'
                ? 'Human Reviewer & Publisher Portal'
                : 'Administrator Control Center'}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
              <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse"></span>
              <span>Supabase Auth Active</span>
            </span>
            {role === 'admin' && (
              <a
                href="/api/csv/export?scope=live"
                className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 transition"
              >
                CSV Export (Live)
              </a>
            )}
          </div>
        </header>

        <div className="p-8 flex-1">{children}</div>
      </main>
    </div>
  );
}
