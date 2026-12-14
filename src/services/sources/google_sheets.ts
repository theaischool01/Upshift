// ============================================================================
// UPSHIFT PLATFORM: Source #6 — Google Sheets / CSV Import Adapter
// Supports any shared Google Sheet URL (auto-converted to CSV export) or raw CSV
// ============================================================================

import { BaseSourceAdapter, FetchResult, SourceCandidate } from './base';
import { Source } from '@/types';

/**
 * Converts a standard Google Sheets URL into a direct CSV download URL.
 * Supports:
 * - https://docs.google.com/spreadsheets/d/<ID>/edit?usp=sharing#gid=0
 * - https://docs.google.com/spreadsheets/d/<ID>/edit?gid=12345
 * - https://docs.google.com/spreadsheets/d/e/<PUB_ID>/pubhtml
 * - Already-formatted export?format=csv or pub?output=csv URLs
 * - Any direct HTTP(S) CSV URL
 */
export function normalizeGoogleSheetCsvUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  // Already a direct CSV export or published CSV link
  if (/[?&](format|output)=csv\b/i.test(trimmed)) {
    return trimmed;
  }

  // Published Google Sheet HTML link (/d/e/<PUB_ID>/pubhtml) -> /pub?output=csv
  const pubMatch = trimmed.match(
    /^https?:\/\/docs\.google\.com\/spreadsheets\/d\/e\/([a-zA-Z0-9_-]+)\/pubhtml(?:\?(.*))?$/i
  );
  if (pubMatch) {
    const pubId = pubMatch[1];
    const gidMatch = trimmed.match(/gid=(\d+)/i);
    const gidParam = gidMatch ? `&gid=${gidMatch[1]}&single=true` : '';
    return `https://docs.google.com/spreadsheets/d/e/${pubId}/pub?output=csv${gidParam}`;
  }

  // Standard Google Sheet URL (/d/<SHEET_ID>/...) -> /export?format=csv
  const stdMatch = trimmed.match(
    /^https?:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/i
  );
  if (stdMatch) {
    const sheetId = stdMatch[1];
    const gidMatch = trimmed.match(/gid=(\d+)/i);
    const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : '';
    return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gidParam}`;
  }

  return trimmed;
}

/**
 * Full RFC-4180 CSV parser supporting quoted commas, escaped quotes (""), and multiline cells.
 */
function parseRfc4180Csv(csvText: string): string[][] {
  const cleanText = csvText.replace(/^\uFEFF/, ''); // strip UTF-8 BOM if present
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell.trim());
        if (row.some((c) => c.length > 0)) rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell.trim());
        if (row.some((c) => c.length > 0)) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function pickField(record: Record<string, string>, aliases: string[]): string {
  for (const key of aliases) {
    const val = record[key];
    if (val && val.trim().length > 0) {
      return val.trim();
    }
  }
  return '';
}

function simpleHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Parses any Google Sheet or CSV text into UpShift SourceCandidate[] records.
 * Works with both UpShift's 19-column template and flexible human spreadsheets
 * (requiring at minimum a Title and valid HTTP/HTTPS URL column).
 */
export function parseSheetCsvToCandidates(csvText: string): {
  candidates: SourceCandidate[];
  skippedRows: number;
  totalRows: number;
} {
  const rows = parseRfc4180Csv(csvText);
  if (rows.length < 2) {
    return { candidates: [], skippedRows: 0, totalRows: 0 };
  }

  const headers = rows[0].map(normalizeHeaderKey);
  const candidates: SourceCandidate[] = [];
  let skippedRows = 0;

  for (let r = 1; r < rows.length; r++) {
    const values = rows[r];
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) {
        record[headers[c]] = values[c] ?? '';
      }
    }

    const title = pickField(record, [
      'title',
      'gig_title',
      'job_title',
      'role',
      'role_title',
      'opportunity',
      'opportunity_title',
      'position',
      'name',
    ]);

    const originUrl = pickField(record, [
      'origin_url',
      'url',
      'link',
      'apply_url',
      'apply_link',
      'application_url',
      'application_link',
      'gig_url',
      'gig_link',
      'job_url',
      'job_link',
      'source_url',
    ]);

    if (!title || !originUrl || !/^https?:\/\//i.test(originUrl)) {
      skippedRows++;
      continue;
    }

    const externalId =
      pickField(record, ['external_gig_id', 'gig_id', 'job_id', 'id', 'ref_id']) ||
      `GS-${simpleHash(`${title}|${originUrl}`)}`;

    const company =
      pickField(record, ['company', 'client', 'platform', 'organization', 'company_name', 'source']) ||
      'Google Sheet Import';

    const rate =
      pickField(record, ['payment_amount', 'pay', 'compensation', 'rate', 'salary', 'budget', 'hourly_rate']) || null;

    const compTypeRaw = pickField(record, ['compensation_type', 'pay_type']).toLowerCase();
    const compType =
      compTypeRaw === 'hourly' || compTypeRaw === 'fixed' || compTypeRaw === 'monthly' || compTypeRaw === 'per_task'
        ? compTypeRaw
        : rate && /\/(hr|h|hour)/i.test(rate)
        ? 'hourly'
        : rate && /\/(mo|month)/i.test(rate)
        ? 'monthly'
        : rate
        ? 'fixed'
        : null;

    const nums = rate ? rate.match(/\d+(?:\.\d+)?/g)?.map(Number) || [] : [];
    const minStr = pickField(record, ['min_amount', 'min_pay', 'min_rate']);
    const maxStr = pickField(record, ['max_amount', 'max_pay', 'max_rate']);
    const min = minStr && !Number.isNaN(Number(minStr)) ? Number(minStr) : nums[0] ?? null;
    const max = maxStr && !Number.isNaN(Number(maxStr)) ? Number(maxStr) : nums[1] ?? nums[0] ?? null;

    const shortDesc = pickField(record, ['short_description', 'summary', 'description', 'short_desc']);
    const overview = pickField(record, ['overview', 'details', 'full_description', 'description']);
    const responsibilities = pickField(record, ['responsibilities', 'duties', 'tasks']);
    const deliverables = pickField(record, ['deliverables', 'outputs']);
    const requirements = pickField(record, ['requirements', 'skills', 'required_skills', 'qualifications']);
    const proofSpec = pickField(record, ['proof_spec', 'proof', 'proof_of_work']);
    const postedAt = pickField(record, ['posted_at', 'posted_date', 'date_posted', 'date']) || null;
    const trackRaw = pickField(record, ['track_id', 'module', 'track', 'category']).toUpperCase();
    const trackId = /^M[1-6]$/.test(trackRaw) ? trackRaw : null;
    const levelRaw = pickField(record, ['level', 'experience_level', 'experience']);

    const skillsList = requirements
      ? requirements
          .split(/[|,]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const rawHtml = `<div class="sheet-gig">
      <h1>${title}</h1>
      <div class="company">${company}</div>
      ${rate ? `<div class="rate">${rate}</div>` : ''}
      ${shortDesc ? `<p>${shortDesc}</p>` : ''}
      ${overview ? `<p>${overview}</p>` : ''}
      ${responsibilities ? `<div class="responsibilities">Responsibilities: ${responsibilities}</div>` : ''}
      ${deliverables ? `<div class="deliverables">Deliverables: ${deliverables}</div>` : ''}
      ${requirements ? `<div class="requirements">Requirements: ${requirements}</div>` : ''}
      ${proofSpec ? `<div class="proof">Proof: ${proofSpec}</div>` : ''}
    </div>`;

    candidates.push({
      external_gig_id: externalId,
      title,
      origin_url: originUrl,
      raw_html: rawHtml,
      source_data: {
        company,
        rate,
        type: compType,
        min,
        max,
        skills: skillsList,
        posted_at: postedAt ? postedAt.slice(0, 10) : null,
        description: shortDesc || null,
        overview: overview || shortDesc || null,
        responsibilities: responsibilities || null,
        deliverables: deliverables || null,
        requirements: requirements || null,
        proof_spec: proofSpec || null,
        level: levelRaw || null,
        module: trackId || undefined,
      },
    });
  }

  return { candidates, skippedRows, totalRows: rows.length - 1 };
}

export class GoogleSheetsAdapter extends BaseSourceAdapter {
  readonly slug = 'google_sheets';
  readonly name = 'Google Sheets / CSV';
  readonly defaultBaseUrl = 'https://docs.google.com/spreadsheets';

  async fetchListings(source: Source): Promise<FetchResult> {
    const timestamp = new Date().toISOString();
    const startedAt = Date.now();
    const rawUrl = (source.base_url || '').trim();

    if (!rawUrl || rawUrl === this.defaultBaseUrl || !/^https?:\/\//i.test(rawUrl)) {
      return {
        source_id: source.id,
        success: false,
        candidates: [],
        records_fetched: 0,
        error: 'No Google Sheet URL configured yet. Paste a shared Google Sheet URL in the CSV Import panel above and click "Save & Import Sheet".',
        timestamp,
        layer_used: 'csv',
        duration_ms: Date.now() - startedAt,
      };
    }

    try {
      const csvUrl = normalizeGoogleSheetCsvUrl(rawUrl);
      const res = await fetch(csvUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; UpShiftBot/2.0)',
          Accept: 'text/csv,text/plain,*/*',
        },
        redirect: 'follow',
      });

      if (!res.ok) {
        return {
          source_id: source.id,
          success: false,
          candidates: [],
          records_fetched: 0,
          error: `Unable to fetch Google Sheet CSV (HTTP ${res.status}). Make sure the sheet is shared as "Anyone with the link → Viewer" or published to web as CSV.`,
          timestamp,
          layer_used: 'csv',
          http_status: res.status,
          duration_ms: Date.now() - startedAt,
          blocked_reason: res.status === 401 || res.status === 403 ? `Google Sheet sharing blocked (HTTP ${res.status})` : null,
        };
      }

      const contentType = res.headers.get('content-type') || '';
      const text = await res.text();

      if (contentType.includes('text/html') && text.toLowerCase().includes('<html')) {
        return {
          source_id: source.id,
          success: false,
          candidates: [],
          records_fetched: 0,
          error: 'Google returned an HTML sign-in page instead of CSV. Set the sheet sharing to "Anyone with the link → Viewer" (or File → Share → Publish to web as CSV).',
          timestamp,
          layer_used: 'csv',
          http_status: res.status,
          duration_ms: Date.now() - startedAt,
          blocked_reason: 'Login wall detected (Google Sheet not publicly shared)',
        };
      }

      const { candidates } = parseSheetCsvToCandidates(text);

      return {
        source_id: source.id,
        success: true,
        candidates,
        records_fetched: candidates.length,
        timestamp,
        layer_used: 'csv',
        http_status: res.status,
        duration_ms: Date.now() - startedAt,
      };
    } catch (err: unknown) {
      return {
        source_id: source.id,
        success: false,
        candidates: [],
        records_fetched: 0,
        error: err instanceof Error ? err.message : 'Google Sheets CSV fetch failed',
        timestamp,
        layer_used: 'csv',
        duration_ms: Date.now() - startedAt,
      };
    }
  }

  async checkHealth(source: Source): Promise<{ healthy: boolean; message: string; responseTimeMs: number }> {
    const start = Date.now();
    const rawUrl = (source.base_url || '').trim();
    if (!rawUrl || rawUrl === this.defaultBaseUrl) {
      return {
        healthy: true,
        message: 'Ready — paste a Google Sheet URL or upload a CSV to import gigs',
        responseTimeMs: 1,
      };
    }
    try {
      const res = await fetch(normalizeGoogleSheetCsvUrl(rawUrl), { method: 'HEAD', redirect: 'follow' });
      return {
        healthy: res.ok,
        message: res.ok ? 'Google Sheet CSV reachable (200 OK)' : `Sheet returned HTTP ${res.status}`,
        responseTimeMs: Date.now() - start,
      };
    } catch (err: unknown) {
      return {
        healthy: false,
        message: err instanceof Error ? err.message : 'Sheet unreachable',
        responseTimeMs: Date.now() - start,
      };
    }
  }

  async recheckOpportunity(url: string): Promise<{
    reachable: boolean;
    isOpen: boolean;
    evidenceText: string;
    statusCode: number;
  }> {
    return {
      reachable: /^https?:\/\//i.test(url),
      isOpen: true,
      evidenceText: 'Imported via Admin-curated Google Sheet / CSV source',
      statusCode: 200,
    };
  }
}
