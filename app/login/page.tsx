'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { UserRole } from '@/types';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get('next');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const data = await res.json();

      if (!res.ok || !data.success || !data.user) {
        setError(data.error || 'Invalid credentials. Please try again.');
        return;
      }

      const user = data.user as {
        id: string;
        email: string;
        full_name: string;
        role: UserRole;
      };

      if (typeof window !== 'undefined') {
        localStorage.setItem('upshift_session', JSON.stringify(user));
      }

      // Redirect to requested backoffice page if valid, otherwise role home
      if (nextPath && nextPath.startsWith('/backoffice')) {
        router.push(nextPath);
      } else if (user.role === 'admin') {
        router.push('/backoffice/sources');
      } else if (user.role === 'reviewer') {
        router.push('/backoffice/reviewer');
      } else {
        router.push('/backoffice/analyzer');
      }
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Check your connection.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col justify-center items-center p-4">
      <div className="max-w-md w-full bg-white rounded-3xl p-8 shadow-2xl border border-slate-800">
        <div className="text-center mb-7">
          <Link href="/opportunities" className="inline-flex items-center gap-2 mb-3">
            <span className="w-8 h-8 rounded-lg bg-emerald-700 text-white font-black grid place-items-center text-lg">
              ↑
            </span>
            <span className="font-extrabold text-xl text-gray-900 tracking-tight">UpShift</span>
          </Link>
          <h1 className="text-xl font-bold text-gray-900">Staff Back-Office Sign In</h1>
          <p className="text-xs text-gray-500 mt-1">
            Restricted access for authorized Admin, Reviewer, and Analyzer accounts
          </p>
        </div>

        {error && (
          <div className="mb-5 p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-bold text-gray-700 mb-1.5">
              Work Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@upshift.ai"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-bold text-gray-700 mb-1.5">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold text-sm shadow-md transition mt-2"
          >
            {loading ? 'Verifying Credentials...' : 'Sign In to Back-Office →'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-gray-100 text-center space-y-2">
          <p className="text-[11px] text-gray-400">
            Protected by Supabase Auth &amp; Server-Side Role Verification
          </p>
          <Link
            href="/opportunities"
            className="inline-block text-xs text-gray-500 hover:text-emerald-800 font-medium"
          >
            ← Return to Public Opportunities Board
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 flex items-center justify-center text-white text-sm">
          Loading sign-in portal...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
