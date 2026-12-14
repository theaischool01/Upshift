// ============================================================================
// UPSHIFT PLATFORM: Supabase Auth & RBAC Verification Helper (Edge & Node Safe)
// ============================================================================

import { UserRole } from '@/types';

export const ACCESS_TOKEN_COOKIE = 'upshift_access_token';
export const REFRESH_TOKEN_COOKIE = 'upshift_refresh_token';

export interface AuthenticatedUser {
  id: string;
  auth_user_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
}

export interface VerifySessionResult {
  user: AuthenticatedUser | null;
  refreshedTokens?: {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };
}

function getSupabaseEnv() {
  return {
    url: (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, ''),
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
  };
}

async function fetchAuthUser(accessToken: string): Promise<{ id: string; email?: string } | null> {
  const { url, anonKey } = getSupabaseEnv();
  if (!url || !anonKey || !accessToken) return null;

  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      cache: 'no-store',
    });

    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.id) return null;
    return { id: data.id, email: data.email };
  } catch {
    return null;
  }
}

async function refreshAccessToken(refreshToken: string): Promise<{
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user?: { id: string; email?: string };
} | null> {
  const { url, anonKey } = getSupabaseEnv();
  if (!url || !anonKey || !refreshToken) return null;

  try {
    const res = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: 'no-store',
    });

    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.access_token) return null;
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token || refreshToken,
      expires_in: data.expires_in || 3600,
      user: data.user ? { id: data.user.id, email: data.user.email } : undefined,
    };
  } catch {
    return null;
  }
}

async function fetchProfileForAuthUser(
  accessToken: string,
  authUserId: string,
  email?: string
): Promise<AuthenticatedUser | null> {
  const { url, anonKey } = getSupabaseEnv();
  if (!url || !anonKey) return null;

  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
  };

  try {
    // 1. Primary lookup by auth_user_id
    const byAuthIdRes = await fetch(
      `${url}/rest/v1/profiles?auth_user_id=eq.${encodeURIComponent(authUserId)}&is_active=eq.true&select=id,auth_user_id,email,full_name,role,is_active&limit=1`,
      { headers, cache: 'no-store' }
    );

    if (byAuthIdRes.ok) {
      const rows = await byAuthIdRes.json();
      if (Array.isArray(rows) && rows.length > 0) {
        return rows[0] as AuthenticatedUser;
      }
    }

    // 2. Fallback lookup by email (case-insensitive)
    if (email) {
      const byEmailRes = await fetch(
        `${url}/rest/v1/profiles?email=ilike.${encodeURIComponent(email)}&is_active=eq.true&select=id,auth_user_id,email,full_name,role,is_active&limit=1`,
        { headers, cache: 'no-store' }
      );

      if (byEmailRes.ok) {
        const rows = await byEmailRes.json();
        if (Array.isArray(rows) && rows.length > 0) {
          return rows[0] as AuthenticatedUser;
        }
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Verifies a Supabase JWT session from cookies, refreshing if needed,
 * and returns the authoritative staff profile & role from public.profiles.
 */
export async function verifySessionTokens(
  accessToken?: string,
  refreshToken?: string
): Promise<VerifySessionResult> {
  if (!accessToken && !refreshToken) {
    return { user: null };
  }

  let activeToken = accessToken || '';
  let authUser = activeToken ? await fetchAuthUser(activeToken) : null;
  let refreshedTokens: VerifySessionResult['refreshedTokens'];

  if (!authUser && refreshToken) {
    const refreshed = await refreshAccessToken(refreshToken);
    if (refreshed) {
      activeToken = refreshed.access_token;
      refreshedTokens = {
        access_token: refreshed.access_token,
        refresh_token: refreshed.refresh_token,
        expires_in: refreshed.expires_in,
      };
      authUser = refreshed.user || (await fetchAuthUser(activeToken));
    }
  }

  if (!authUser) {
    return { user: null };
  }

  const profile = await fetchProfileForAuthUser(activeToken, authUser.id, authUser.email);
  if (!profile || !profile.is_active) {
    return { user: null };
  }

  return { user: profile, refreshedTokens };
}

/**
 * Default landing page for each back-office role.
 */
export function getRoleHomePath(role: UserRole): string {
  if (role === 'admin') return '/backoffice/sources';
  if (role === 'reviewer') return '/backoffice/reviewer';
  return '/backoffice/analyzer';
}

/**
 * Strict RBAC path authorization check for backoffice pages and internal APIs.
 */
export function canAccessPath(role: UserRole, pathname: string): boolean {
  if (role === 'admin') return true;

  // Back-office page routes
  if (pathname === '/backoffice' || pathname === '/backoffice/') {
    return true; // redirects to role home
  }

  if (role === 'analyzer') {
    if (pathname.startsWith('/backoffice/analyzer')) return true;
    if (pathname.startsWith('/api/analyzer')) return true;
    if (pathname.startsWith('/api/ai')) return true;
    return false;
  }

  if (role === 'reviewer') {
    if (pathname.startsWith('/backoffice/reviewer')) return true;
    if (pathname.startsWith('/api/reviewer')) return true;
    if (pathname.startsWith('/api/gigs/health-check')) return true;
    return false;
  }

  return false;
}
