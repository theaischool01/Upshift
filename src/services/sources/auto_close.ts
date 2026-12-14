// ============================================================================
// UPSHIFT PLATFORM: Safe Auto-Close Reconciliation Engine
// Moves LIVE gigs to RECENTLY_CLOSED when they disappear from a healthy
// full-board marketplace sync, with strict guards against partial/degraded runs.
// ============================================================================

import { Gig } from '@/types';
import { SourceCandidate } from './base';
import { SourceHealthSnapshot } from './health';

export interface AutoCloseEligibility {
  eligible: boolean;
  mode: 'full_board' | 'verify_url' | 'skip';
  reason: string;
}

export interface AutoClosedGigSummary {
  id: string;
  title: string;
  external_gig_id: string;
  source_name: string;
  source_slug: string;
  previous_publication_status?: string;
  previous_internal_status?: string;
  reason: string;
}

const FULL_BOARD_MIN_FLOORS: Record<string, number> = {
  micro1: 50,
  mercor: 50,
  turing: 50,
  trainplex: 1,
  braintrust: 30,
  dribbble: 10,
  oneforma: 5,
  problogger: 3,
};

const WINDOWED_VERIFY_SOURCES = new Set([
  'freelancer',
  'remoteok',
  'weworkremotely',
  'peopleperhour',
  'arcdev',
  'wellfound',
  'internshala',
]);

/**
 * Normalizes a gig URL for safe comparison across crawls.
 * Preserves identifying query params like `?jobId=` while stripping trailing slashes & UTM noise.
 */
export function normalizeComparisonUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl.trim());
    const params = new URLSearchParams(parsed.search);
    for (const key of Array.from(params.keys())) {
      if (key.toLowerCase().startsWith('utm_') || key.toLowerCase() === 'ref') {
        params.delete(key);
      }
    }
    const cleanQuery = params.toString();
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin.toLowerCase()}${cleanPath}${cleanQuery ? `?${cleanQuery}` : ''}`;
  } catch {
    return rawUrl.trim().replace(/\/+$/, '').toLowerCase();
  }
}

/**
 * Determines whether a crawl result is safe to use for auto-closing missing LIVE gigs.
 * NEVER auto-closes if the source is degraded, unavailable, fell back to Puppeteer,
 * is curated/append-only (google_sheets), or returned fewer records than the safety floor.
 */
export function checkAutoCloseEligibility(
  sourceSlug: string,
  health: SourceHealthSnapshot,
  recordsFetched: number
): AutoCloseEligibility {
  if (sourceSlug === 'google_sheets') {
    return {
      eligible: false,
      mode: 'skip',
      reason: 'Google Sheets / CSV imports are additive batches, not full-board mirrors.',
    };
  }

  if (health.status !== 'healthy' || health.anomaly_code !== 'OK') {
    return {
      eligible: false,
      mode: 'skip',
      reason: `Skipped auto-close because source health is "${health.status}" (${health.anomaly_code}).`,
    };
  }

  if (health.layer_used !== 'api' && health.layer_used !== 'html') {
    return {
      eligible: false,
      mode: 'skip',
      reason: `Skipped auto-close because crawl used fallback layer "${health.layer_used}" (may be partial).`,
    };
  }

  // Alignerr pulls the 480 newest listings: if < 480 we have the full board;
  // if >= 480 we must verify each missing LIVE gig URL individually before closing.
  if (sourceSlug === 'aligner') {
    if (recordsFetched === 0) {
      return { eligible: false, mode: 'skip', reason: 'Alignerr returned 0 listings.' };
    }
    if (recordsFetched < 480) {
      return {
        eligible: true,
        mode: 'full_board',
        reason: `Alignerr returned full board (${recordsFetched} < 480 cap).`,
      };
    }
    return {
      eligible: true,
      mode: 'verify_url',
      reason: 'Alignerr hit 480-gig window; verifying missing LIVE gig URLs individually before closing.',
    };
  }

  const floor = FULL_BOARD_MIN_FLOORS[sourceSlug];
  if (typeof floor === 'number') {
    if (recordsFetched < floor) {
      return {
        eligible: false,
        mode: 'skip',
        reason: `Safety floor triggered: ${sourceSlug} returned ${recordsFetched} gigs (minimum ${floor} required for auto-close).`,
      };
    }
    return {
      eligible: true,
      mode: 'full_board',
      reason: `${sourceSlug} returned healthy full-board snapshot (${recordsFetched} gigs).`,
    };
  }

  if (WINDOWED_VERIFY_SOURCES.has(sourceSlug)) {
    return {
      eligible: recordsFetched > 0,
      mode: 'verify_url',
      reason: `${sourceSlug} is a rolling feed; verifying missing gig URLs individually before closing.`,
    };
  }

  return {
    eligible: false,
    mode: 'skip',
    reason: `Source "${sourceSlug}" is not configured for full-board auto-close.`,
  };
}

/**
 * Returns ALL active (non-closed, non-archived, non-rejected) gigs for a source
 * — both published LIVE gigs AND unpublished Analyzer/Reviewer queue gigs —
 * whose external_gig_id AND origin_url are absent from the fresh full-board crawl.
 */
export function findMissingActiveGigs<
  T extends Pick<Gig, 'id' | 'title' | 'external_gig_id' | 'origin_url' | 'publication_status'> & {
    internal_status?: Gig['internal_status'];
  }
>(activeGigsForSource: T[], freshCandidates: SourceCandidate[]): T[] {
  const freshIds = new Set<string>();
  const freshUrls = new Set<string>();

  for (const c of freshCandidates) {
    if (c.external_gig_id) freshIds.add(c.external_gig_id.trim());
    const normUrl = normalizeComparisonUrl(c.origin_url);
    if (normUrl) freshUrls.add(normUrl);
  }

  return activeGigsForSource.filter((gig) => {
    if (gig.publication_status === 'RECENTLY_CLOSED' || gig.publication_status === 'ARCHIVED') {
      return false;
    }
    if (gig.internal_status === 'ARCHIVED' || gig.internal_status === 'REJECTED') {
      return false;
    }
    const hasId = gig.external_gig_id ? freshIds.has(gig.external_gig_id.trim()) : false;
    const hasUrl = gig.origin_url ? freshUrls.has(normalizeComparisonUrl(gig.origin_url)) : false;
    return !hasId && !hasUrl;
  });
}

/**
 * Backward-compatible alias for finding disappeared active gigs.
 */
export const findMissingLiveGigs = findMissingActiveGigs;

/**
 * Directly checks a single gig URL to confirm it is genuinely closed/removed (404/410 or closed text).
 * Used for windowed sources like Alignerr (480 newest cap) before auto-closing an older LIVE gig.
 */
export async function verifyListingUrlClosed(originUrl: string): Promise<{ closed: boolean; reason: string }> {
  try {
    const res = await fetch(originUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
    });

    if (res.status === 404 || res.status === 410) {
      return { closed: true, reason: `Direct URL returned HTTP ${res.status} (listing removed).` };
    }

    if (res.ok) {
      const html = (await res.text()).slice(0, 12000).toLowerCase();
      if (
        /job not found|role has been filled|no longer accepting applications|position is closed|this job has expired/i.test(
          html
        )
      ) {
        return { closed: true, reason: 'Listing page explicitly states applications are closed.' };
      }
      return { closed: false, reason: 'Listing URL still returns HTTP 200 and appears active.' };
    }

    // For 403/429/5xx, fail safe — do NOT auto-close
    return { closed: false, reason: `Inconclusive HTTP ${res.status}; keeping LIVE to avoid false closure.` };
  } catch (err) {
    return {
      closed: false,
      reason: `Network check failed (${err instanceof Error ? err.message : 'error'}); keeping LIVE.`,
    };
  }
}
