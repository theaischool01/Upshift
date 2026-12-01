// ============================================================================
// UPSHIFT PLATFORM: Current Authenticated Session API Route
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  verifySessionTokens,
} from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;

  const { user, refreshedTokens } = await verifySessionTokens(accessToken, refreshToken);

  if (!user) {
    return NextResponse.json({ authenticated: false, user: null }, { status: 401 });
  }

  const response = NextResponse.json({
    authenticated: true,
    user: {
      id: user.id,
      auth_user_id: user.auth_user_id,
      email: user.email,
      full_name: user.full_name,
      role: user.role,
    },
  });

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
