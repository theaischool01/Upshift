// ============================================================================
// UPSHIFT PLATFORM: Supabase Auth Login API Route
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      return NextResponse.json(
        { success: false, error: 'Email and password are required.' },
        { status: 400 }
      );
    }

    const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

    if (!supabaseUrl || !supabaseAnonKey) {
      return NextResponse.json(
        { success: false, error: 'Supabase authentication is not configured.' },
        { status: 500 }
      );
    }

    // Authenticate email + password via Supabase Auth
    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await authClient.auth.signInWithPassword({ email, password });

    if (error || !data.session || !data.user) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Invalid email or password.' },
        { status: 401 }
      );
    }

    const accessToken = data.session.access_token;
    const authHeaders = {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };

    // 1. Lookup staff profile directly via authenticated PostgREST using the user's real JWT
    let profile: {
      id: string;
      auth_user_id: string | null;
      email: string;
      full_name: string;
      role: string;
      is_active: boolean;
    } | null = null;

    const byIdRes = await fetch(
      `${supabaseUrl}/rest/v1/profiles?auth_user_id=eq.${encodeURIComponent(data.user.id)}&select=id,auth_user_id,email,full_name,role,is_active&limit=1`,
      { headers: authHeaders, cache: 'no-store' }
    );

    if (byIdRes.ok) {
      const rows = await byIdRes.json();
      if (Array.isArray(rows) && rows.length > 0) {
        profile = rows[0];
      }
    } else {
      console.error('[Login] Profile lookup by auth_user_id failed:', byIdRes.status, await byIdRes.text());
    }

    // 2. Fallback case-insensitive email lookup if auth_user_id wasn't linked yet
    if (!profile && data.user.email) {
      const byEmailRes = await fetch(
        `${supabaseUrl}/rest/v1/profiles?email=ilike.${encodeURIComponent(data.user.email)}&select=id,auth_user_id,email,full_name,role,is_active&limit=1`,
        { headers: authHeaders, cache: 'no-store' }
      );

      if (byEmailRes.ok) {
        const rows = await byEmailRes.json();
        if (Array.isArray(rows) && rows.length > 0) {
          profile = rows[0];
          // Link auth_user_id automatically if different
          if (profile && profile.auth_user_id !== data.user.id) {
            await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(profile.id)}`, {
              method: 'PATCH',
              headers: authHeaders,
              body: JSON.stringify({
                auth_user_id: data.user.id,
                updated_at: new Date().toISOString(),
              }),
            });
            profile.auth_user_id = data.user.id;
          }
        }
      } else {
        console.error('[Login] Profile lookup by email failed:', byEmailRes.status, await byEmailRes.text());
      }
    }

    if (!profile || !profile.is_active) {
      console.warn(
        `[Login] User ${data.user.email} (uid: ${data.user.id}) authenticated in Supabase Auth, but no active matching row was found in public.profiles.`
      );
      return NextResponse.json(
        {
          success: false,
          error: `Account verified (${data.user.email}, UID: ${data.user.id}), but no active row was found in public.profiles for this UID. Please ensure public.profiles has auth_user_id = '${data.user.id}' and is_active = true.`,
        },
        { status: 403 }
      );
    }

    const isProd = process.env.NODE_ENV === 'production';
    const response = NextResponse.json({
      success: true,
      user: {
        id: profile.id,
        auth_user_id: data.user.id,
        email: profile.email,
        full_name: profile.full_name,
        role: profile.role,
      },
    });

    response.cookies.set(ACCESS_TOKEN_COOKIE, accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: data.session.expires_in || 3600,
    });

    response.cookies.set(REFRESH_TOKEN_COOKIE, data.session.refresh_token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7, // 7 days
    });

    return response;
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Authentication failed.' },
      { status: 500 }
    );
  }
}
