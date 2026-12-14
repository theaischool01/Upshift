// ============================================================================
// UPSHIFT PLATFORM: Source Enable / Disable API Route
// Protected by middleware.ts strictly for 'admin' role (/api/sources/*)
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { appStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    const enabled = typeof body.enabled === 'boolean' ? body.enabled : null;

    if (!id || enabled === null) {
      return NextResponse.json(
        { success: false, error: 'Source id and boolean enabled flag are required.' },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    appStore.toggleSourceEnabled(id, enabled);

    let updatedSource: Record<string, unknown> | null = null;

    if (supabase) {
      const { data, error } = await supabase
        .from('sources')
        .update({ enabled, updated_at: now })
        .eq('id', id)
        .select('*')
        .single();

      if (error) {
        return NextResponse.json(
          { success: false, error: `Failed to update source in database: ${error.message}` },
          { status: 500 }
        );
      }

      updatedSource = data;

      await supabase.from('audit_logs').insert({
        actor_role: 'ADMIN',
        action: enabled ? 'ENABLE_SOURCE' : 'DISABLE_SOURCE',
        entity_type: 'source',
        entity_id: id,
        details: {
          name: data?.name || id,
          slug: data?.slug || null,
          enabled,
        },
      });
    }

    return NextResponse.json({
      success: true,
      id,
      enabled,
      source: updatedSource,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to toggle source' },
      { status: 500 }
    );
  }
}
