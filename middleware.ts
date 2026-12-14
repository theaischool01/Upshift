// ============================================================================
// UPSHIFT PLATFORM: Edge Middleware — Strict Back-Office & API RBAC Protection
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  verifySessionTokens,
  canAccessPath,
  getRoleHomePath,
} from '@/lib/auth';

function isAuthorizedCronRequest(request: NextRequest, pathname: string): boolean {
  if (pathname !== '/api/sources/fetch' && pathname !== '/api/gigs/health-check') return false;

  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');

  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return true;
  }

  // Vercel automated cron header (when CRON_SECRET is not explicitly configured)
  if (!cronSecret && request.headers.get('x-vercel-cron') === '1') {
    return true;
  }

  return false;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApiRoute = pathname.startsWith('/api/');

  // Allow authenticated Vercel Cron jobs on /api/sources/fetch
  if (isAuthorizedCronRequest(request, pathname)) {
    return NextResponse.next();
  }

  const accessToken = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;

  const { user, refreshedTokens } = await verifySessionTokens(accessToken, refreshToken);

  // 1. Unauthenticated -> block API (401) or redirect page to /login
  if (!user) {
    if (isApiRoute) {
      return NextResponse.json(
        { success: false, error: 'Authentication required. Please sign in.' },
        { status: 401 }
      );
    }

    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    const redirectRes = NextResponse.redirect(loginUrl);
    redirectRes.cookies.delete(ACCESS_TOKEN_COOKIE);
    redirectRes.cookies.delete(REFRESH_TOKEN_COOKIE);
    return redirectRes;
  }

  // 2. Authenticated on /backoffice root -> route to role dashboard
  if (pathname === '/backoffice' || pathname === '/backoffice/') {
    const homeUrl = new URL(getRoleHomePath(user.role), request.url);
    return NextResponse.redirect(homeUrl);
  }

  // 3. Role-based authorization check
  if (!canAccessPath(user.role, pathname)) {
    if (isApiRoute) {
      return NextResponse.json(
        { success: false, error: `Forbidden: "${user.role}" role is not authorized for this action.` },
        { status: 403 }
      );
    }

    const homeUrl = new URL(getRoleHomePath(user.role), request.url);
    homeUrl.searchParams.set('unauthorized', '1');
    return NextResponse.redirect(homeUrl);
  }

  // 4. Allowed -> forward request and persist refreshed JWT cookies if rotated
  const response = NextResponse.next();
  if (refreshedTokens) {
    const isProd = process.env.NODE_ENV === 'production';
    response.cookies.set(ACCESS_TOKEN_COOKIE, refreshedTokens.access_token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: refreshedTokens.expires_in || 3600,
    });
    response.cookies.set(REFRESH_TOKEN_COOKIE, refreshedTokens.refresh_token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });
  }

  return response;
}

export const config = {
  matcher: [
    '/backoffice/:path*',
    '/api/sources/:path*',
    '/api/gigs/:path*',
    '/api/ai/:path*',
    '/api/analyzer/:path*',
    '/api/reviewer/:path*',
    '/api/workflows/:path*',
    '/api/csv/:path*',
  ],
};
