// ============================================================================
// UPSHIFT PLATFORM: Source Health & Crawl Anomaly Detection Engine
// Detects: HTTP 401/403/429/503 blocks, Cloudflare/CAPTCHA/Login walls,
// Silent-0 drops, >80% volume drops, Layer 1 -> Layer 2 Puppeteer fallbacks,
// and Schema/Field drift.
// ============================================================================

import { Source, SourceStatus } from '@/types';
import { FetchResult, SourceCandidate } from './base';

export type CrawlLayer = 'api' | 'puppeteer' | 'html' | 'csv' | 'none';

export type SourceAnomalyCode =
  | 'OK'
  | 'BLOCKED_HTTP_403_429'
  | 'BLOCKED_CAPTCHA_OR_LOGIN'
  | 'ZERO_RESULTS'
  | 'VOLUME_DROP'
  | 'API_FALLBACK_TO_PUPPETEER'
  | 'SCHEMA_DRIFT'
  | 'NETWORK_OR_TIMEOUT';

export interface SourceHealthSnapshot {
  status: SourceStatus;
  log_status: 'succeeded' | 'partial' | 'failed';
  anomaly_code: SourceAnomalyCode;
  anomaly_summary: string;
  layer_used: CrawlLayer;
  records_fetched: number;
  baseline_records: number | null;
  drop_percent: number | null;
  http_status: number | null;
  duration_ms: number;
  api_warning: string | null;
  checked_at: string;
  consecutive_failures: number;
}

export interface SourceFetchLogSummary {
  run_id: string;
  status: 'succeeded' | 'partial' | 'failed';
  source_status: SourceStatus;
  anomaly_code: SourceAnomalyCode;
  records_fetched: number;
  layer_used: CrawlLayer;
  duration_ms: number;
  http_status: number | null;
  error_message: string | null;
  started_at: string;
  completed_at: string;
}

const SECURITY_BLOCK_PATTERNS: Array<{ pattern: RegExp; code: SourceAnomalyCode; label: string }> = [
  {
    pattern: /just a moment\.\.\.|cf-browser-verification|cf-turnstile|cloudflare ray id|attention required! \| cloudflare/i,
    code: 'BLOCKED_CAPTCHA_OR_LOGIN',
    label: 'Cloudflare challenge / Turnstile',
  },
  {
    pattern: /verify you are human|are you a robot|recaptcha|hcaptcha|captcha/i,
    code: 'BLOCKED_CAPTCHA_OR_LOGIN',
    label: 'CAPTCHA / human verification challenge',
  },
  {
    pattern: /sign in to continue|log in to view|login required|authentication required/i,
    code: 'BLOCKED_CAPTCHA_OR_LOGIN',
    label: 'Login wall detected',
  },
  {
    pattern: /access denied|request blocked|bot detection|perimeterx|datadome|akamai/i,
    code: 'BLOCKED_HTTP_403_429',
    label: 'WAF / anti-bot access block',
  },
];

const GENERIC_FALLBACK_TITLES = new Set([
  'ai specialist gig',
  'mercor remote freelance gig',
  'turing remote ai gig',
  'alignerr ai trainer gig',
  'untitled',
  'unknown',
]);

/**
 * Inspects HTTP status codes and response/HTML snippets for anti-bot,
 * rate-limit, CAPTCHA, Cloudflare, or login-wall protection.
 */
export function detectSecurityBlock(
  httpStatus?: number | null,
  bodyOrErrorSnippet?: string | null
): { blocked: boolean; code?: SourceAnomalyCode; reason?: string } {
  const snippet = (bodyOrErrorSnippet || '').slice(0, 4000);

  for (const { pattern, code, label } of SECURITY_BLOCK_PATTERNS) {
    if (pattern.test(snippet)) {
      return {
        blocked: true,
        code,
        reason: `${label}${httpStatus ? ` (HTTP ${httpStatus})` : ''}`,
      };
    }
  }

  if (httpStatus === 401 || httpStatus === 403 || httpStatus === 429 || httpStatus === 503) {
    const statusLabel =
      httpStatus === 401
        ? 'HTTP 401 Unauthorized (login or API key now required)'
        : httpStatus === 403
        ? 'HTTP 403 Forbidden (blocked by WAF / Cloudflare / anti-bot rule)'
        : httpStatus === 429
        ? 'HTTP 429 Rate Limited (too many requests)'
        : 'HTTP 503 Service Unavailable (anti-bot challenge or outage)';
    return {
      blocked: true,
      code: 'BLOCKED_HTTP_403_429',
      reason: statusLabel,
    };
  }

  // Also catch HTTP status embedded in an error string (e.g. "Micro1 portal HTTP 403")
  const httpInMsg = snippet.match(/\bHTTP\s+(401|403|429|503)\b/i);
  if (httpInMsg) {
    const codeNum = Number(httpInMsg[1]);
    return detectSecurityBlock(codeNum, '');
  }

  return { blocked: false };
}

/**
 * Checks whether fetched candidates exhibit schema/layout drift
 * (e.g., invalid URLs or generic fallback titles across >= 50% of listings).
 */
function checkSchemaDrift(candidates: SourceCandidate[]): { drifted: boolean; reason?: string } {
  if (candidates.length < 3) return { drifted: false };

  let invalidUrlCount = 0;
  let genericTitleCount = 0;

  for (const c of candidates) {
    if (!c.origin_url || !/^https?:\/\/[^/\s]+/i.test(c.origin_url)) {
      invalidUrlCount++;
    }
    const normTitle = (c.title || '').trim().toLowerCase();
    if (!normTitle || normTitle.length < 4 || GENERIC_FALLBACK_TITLES.has(normTitle)) {
      genericTitleCount++;
    }
  }

  const badCount = Math.max(invalidUrlCount, genericTitleCount);
  const ratio = badCount / candidates.length;

  if (ratio >= 0.5) {
    const pct = Math.round(ratio * 100);
    const details: string[] = [];
    if (invalidUrlCount > 0) details.push(`${invalidUrlCount}/${candidates.length} invalid URLs`);
    if (genericTitleCount > 0) details.push(`${genericTitleCount}/${candidates.length} generic/empty titles`);
    return {
      drifted: true,
      reason: `Schema drift detected (${pct}% malformed: ${details.join(', ')}) — website layout or JSON field names may have changed.`,
    };
  }

  return { drifted: false };
}

/**
 * Extracts prior health telemetry stored in source.settings_json.
 */
export function getStoredSourceHealth(source: Source): SourceHealthSnapshot | null {
  const settings = source.settings_json as Record<string, unknown> | undefined;
  if (!settings || typeof settings !== 'object') return null;
  const health = settings.health as SourceHealthSnapshot | undefined;
  if (!health || typeof health !== 'object') return null;
  return health;
}

/**
 * Extracts recent fetch log summaries stored in source.settings_json.
 */
export function getStoredRecentLogs(source: Source): SourceFetchLogSummary[] {
  const settings = source.settings_json as Record<string, unknown> | undefined;
  if (!settings || typeof settings !== 'object') return [];
  const logs = settings.recent_logs;
  return Array.isArray(logs) ? (logs as SourceFetchLogSummary[]) : [];
}

/**
 * Evaluates a source fetch result against historical baselines and security signals
 * to produce an authoritative health snapshot.
 */
export function evaluateSourceHealth(source: Source, result: FetchResult): SourceHealthSnapshot {
  const now = result.timestamp || new Date().toISOString();
  const prevHealth = getStoredSourceHealth(source);
  const prevBaseline =
    typeof prevHealth?.baseline_records === 'number' && prevHealth.baseline_records > 0
      ? prevHealth.baseline_records
      : null;
  const prevFailures = typeof prevHealth?.consecutive_failures === 'number' ? prevHealth.consecutive_failures : 0;

  const layerUsed: CrawlLayer = result.layer_used || 'api';
  const httpStatus = typeof result.http_status === 'number' ? result.http_status : null;
  const durationMs = typeof result.duration_ms === 'number' ? result.duration_ms : 0;
  const apiWarning = result.api_warning || null;
  const fetched = result.records_fetched ?? result.candidates.length ?? 0;

  // 1. Security / Anti-bot / Login wall detection
  const blockSignal = result.blocked_reason
    ? {
        blocked: true,
        code: (
          /captcha|cloudflare|turnstile|login|human/i.test(result.blocked_reason)
            ? 'BLOCKED_CAPTCHA_OR_LOGIN'
            : 'BLOCKED_HTTP_403_429'
        ) as SourceAnomalyCode,
        reason: result.blocked_reason,
      }
    : detectSecurityBlock(httpStatus, result.error);

  if (!result.success && blockSignal.blocked) {
    return {
      status: 'unavailable',
      log_status: 'failed',
      anomaly_code: blockSignal.code || 'BLOCKED_HTTP_403_429',
      anomaly_summary: `Blocked: ${blockSignal.reason || result.error || 'Access denied by source website'}.`,
      layer_used: layerUsed,
      records_fetched: fetched,
      baseline_records: prevBaseline,
      drop_percent: prevBaseline ? 100 : null,
      http_status: httpStatus,
      duration_ms: durationMs,
      api_warning: apiWarning,
      checked_at: now,
      consecutive_failures: prevFailures + 1,
    };
  }

  // 2. Hard fetch failure (network error, DNS, timeout, 404, crash)
  if (!result.success) {
    return {
      status: 'unavailable',
      log_status: 'failed',
      anomaly_code: 'NETWORK_OR_TIMEOUT',
      anomaly_summary: result.error || 'Crawler failed to fetch listings from source.',
      layer_used: layerUsed,
      records_fetched: fetched,
      baseline_records: prevBaseline,
      drop_percent: prevBaseline ? 100 : null,
      http_status: httpStatus,
      duration_ms: durationMs,
      api_warning: apiWarning,
      checked_at: now,
      consecutive_failures: prevFailures + 1,
    };
  }

  // 3. Silent Zero (200 OK / no throw, but 0 gigs extracted -> likely layout/schema change)
  if (fetched === 0) {
    return {
      status: 'unavailable',
      log_status: 'failed',
      anomaly_code: 'ZERO_RESULTS',
      anomaly_summary: `0 gigs returned${httpStatus ? ` (HTTP ${httpStatus})` : ''} — possible website format change, renamed JSON key, or empty feed.`,
      layer_used: layerUsed,
      records_fetched: 0,
      baseline_records: prevBaseline,
      drop_percent: prevBaseline ? 100 : null,
      http_status: httpStatus,
      duration_ms: durationMs,
      api_warning: apiWarning,
      checked_at: now,
      consecutive_failures: prevFailures + 1,
    };
  }

  // 4. Sudden Volume Drop (>80% drop compared to baseline when baseline >= 10)
  const dropPercent =
    prevBaseline && prevBaseline > 0
      ? Math.max(0, Math.round(((prevBaseline - fetched) / prevBaseline) * 100))
      : null;

  if (prevBaseline && prevBaseline >= 10 && fetched < prevBaseline * 0.2) {
    return {
      status: 'degraded',
      log_status: 'partial',
      anomaly_code: 'VOLUME_DROP',
      anomaly_summary: `Volume dropped ${dropPercent}% (${fetched} gigs vs baseline ${prevBaseline}) — possible pagination, API, or layout change.${apiWarning ? ` API warning: ${apiWarning}` : ''}`,
      layer_used: layerUsed,
      records_fetched: fetched,
      baseline_records: prevBaseline,
      drop_percent: dropPercent,
      http_status: httpStatus,
      duration_ms: durationMs,
      api_warning: apiWarning,
      checked_at: now,
      consecutive_failures: 0,
    };
  }

  // 5. Schema / Field Drift (>= 50% generic fallback titles or invalid URLs)
  const drift = checkSchemaDrift(result.candidates);
  if (drift.drifted) {
    return {
      status: 'degraded',
      log_status: 'partial',
      anomaly_code: 'SCHEMA_DRIFT',
      anomaly_summary: drift.reason || 'Schema drift detected in extracted listings.',
      layer_used: layerUsed,
      records_fetched: fetched,
      baseline_records: prevBaseline,
      drop_percent: dropPercent,
      http_status: httpStatus,
      duration_ms: durationMs,
      api_warning: apiWarning,
      checked_at: now,
      consecutive_failures: 0,
    };
  }

  // 6. Layer 1 -> Layer 2 Fallback Fired (early warning that JSON API changed)
  if (layerUsed === 'puppeteer' && apiWarning) {
    return {
      status: 'degraded',
      log_status: 'partial',
      anomaly_code: 'API_FALLBACK_TO_PUPPETEER',
      anomaly_summary: `Layer 1 API failed (${apiWarning}); succeeded via Layer 2 Puppeteer fallback (${fetched} gigs). Website JS API may have changed.`,
      layer_used: layerUsed,
      records_fetched: fetched,
      baseline_records: prevBaseline || fetched,
      drop_percent: dropPercent,
      http_status: httpStatus,
      duration_ms: durationMs,
      api_warning: apiWarning,
      checked_at: now,
      consecutive_failures: 0,
    };
  }

  // 7. Healthy! Update rolling baseline smoothly
  const nextBaseline =
    prevBaseline && prevBaseline > 0
      ? Math.max(fetched, Math.round(prevBaseline * 0.3 + fetched * 0.7))
      : fetched;

  return {
    status: 'healthy',
    log_status: 'succeeded',
    anomaly_code: 'OK',
    anomaly_summary: `Healthy — ${fetched} gigs fetched via ${layerUsed.toUpperCase()} in ${(durationMs / 1000).toFixed(1)}s.`,
    layer_used: layerUsed,
    records_fetched: fetched,
    baseline_records: nextBaseline,
    drop_percent: dropPercent,
    http_status: httpStatus,
    duration_ms: durationMs,
    api_warning: null,
    checked_at: now,
    consecutive_failures: 0,
  };
}
