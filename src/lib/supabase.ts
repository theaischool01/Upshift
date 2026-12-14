// ============================================================================
// UPSHIFT PLATFORM: Supabase Client & Resilient Data Access Layer
// ============================================================================

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { appStore } from './store';
import { Gig, Source, SourceFetchLog, UserProfile, AuditLog, ReferralRecord } from '@/types';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl.trim().length > 0 &&
  supabaseAnonKey.trim().length > 0 &&
  !supabaseUrl.includes('your-supabase')
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

/**
 * Maps raw database rows (including joined foreign keys) into clean Gig domain models.
 */
function mapDatabaseGig(g: any): Gig {
  const sourceName = g.sources?.name || 'External Board';
  const aiRuns = Array.isArray(g.ai_validation_runs)
    ? [...g.ai_validation_runs].sort(
        (a: any, b: any) =>
          new Date(b?.created_at || 0).getTime() - new Date(a?.created_at || 0).getTime()
      )
    : [];
  const referrals = Array.isArray(g.referral_records) ? g.referral_records : [];

  return {
    ...g,
    source_name: sourceName,
    latest_ai_stage1: aiRuns.find((r: any) => r.stage === 1) || null,
    latest_ai_stage2: aiRuns.find((r: any) => r.stage === 2) || null,
    referral_record: referrals.length > 0 ? referrals[referrals.length - 1] : null,
  };
}

/**
 * Unified data access methods that query Supabase PostgreSQL when credentials exist,
 * and fall back to the in-memory persistent store in local/demo mode without crashing.
 */
export async function fetchAllGigs(): Promise<Gig[]> {
  if (supabase) {
    const PAGE_SIZE = 1000;
    const allRows: any[] = [];
    for (let page = 0; page < 10; page++) {
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data, error } = await supabase
        .from('gigs')
        .select('*, sources(id, name, slug), ai_validation_runs(*), referral_records(*)')
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error || !data) {
        if (allRows.length > 0) return allRows.map(mapDatabaseGig);
        break;
      }

      allRows.push(...data);
      if (data.length < PAGE_SIZE) {
        return allRows.map(mapDatabaseGig);
      }
    }
    if (allRows.length > 0) return allRows.map(mapDatabaseGig);
  }
  return appStore.getGigs();
}

export async function fetchLiveGigs(): Promise<Gig[]> {
  if (supabase) {
    const { data, error } = await supabase
      .from('gigs')
      .select('*, sources(id, name, slug), ai_validation_runs(*), referral_records(*)')
      .eq('publication_status', 'LIVE')
      .order('priority', { ascending: false });
    if (!error && data) return data.map(mapDatabaseGig);
  }
  return appStore.getLivePublicGigs();
}

export async function fetchRecentlyClosedGigs(): Promise<Gig[]> {
  if (supabase) {
    const { data, error } = await supabase
      .from('gigs')
      .select('*, sources(id, name, slug), ai_validation_runs(*), referral_records(*)')
      .eq('publication_status', 'RECENTLY_CLOSED')
      .order('updated_at', { ascending: false });
    if (!error && data) return data.map(mapDatabaseGig);
  }
  return appStore.getRecentlyClosedGigs();
}

export async function fetchGigById(id: string): Promise<Gig | undefined> {
  if (supabase) {
    const { data, error } = await supabase
      .from('gigs')
      .select('*, sources(id, name, slug), ai_validation_runs(*), referral_records(*)')
      .eq('id', id)
      .single();
    if (!error && data) return mapDatabaseGig(data);
  }
  return appStore.getGigById(id);
}

export async function fetchSources(): Promise<Source[]> {
  if (supabase) {
    const { data, error } = await supabase.from('sources').select('*').order('name');
    if (!error && data) return data as Source[];
  }
  return appStore.getSources();
}

export async function fetchSourceFetchLogs(limit = 50): Promise<SourceFetchLog[]> {
  if (supabase) {
    const { data, error } = await supabase
      .from('source_fetch_logs')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(limit);
    if (!error && data) return data as SourceFetchLog[];
  }
  return appStore.getSourceFetchLogs().slice(0, limit);
}

export async function fetchAuditLogs(): Promise<AuditLog[]> {
  if (supabase) {
    const { data, error } = await supabase.from('audit_logs').select('*').order('created_at', { ascending: false });
    if (!error && data) return data as AuditLog[];
  }
  return appStore.getAuditLogs();
}
