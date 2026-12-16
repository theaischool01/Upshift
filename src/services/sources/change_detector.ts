// ============================================================================
// UPSHIFT PLATFORM: Smart Change Detection for Existing Discovered Gigs
// Detects real compensation, title, and description updates without noisy
// formatting false positives, while protecting human-verified LIVE/Review copy.
// ============================================================================

import { PublicationStatus, VerificationStatus } from '@/types';

export interface ExistingGigSnapshot {
  id: string;
  origin_url: string;
  external_gig_id: string;
  title: string;
  payment_amount: string | null;
  compensation_type: string | null;
  min_amount: number | null;
  max_amount: number | null;
  currency: string | null;
  short_description: string | null;
  overview: string | null;
  deliverables?: string | null;
  requirements?: string | null;
  internal_status: string;
  publication_status: PublicationStatus | string;
  verification_status: VerificationStatus | string;
}

export interface IncomingGigFields {
  title: string;
  payment_amount: string | null;
  compensation_type: string | null;
  min_amount: number | null;
  max_amount: number | null;
  currency: string | null;
  short_description: string | null;
  overview: string | null;
  deliverables?: string | null;
  requirements?: string | null;
}

export interface FieldDiff {
  field: 'payment_amount' | 'title' | 'short_description' | 'critical_terms' | 'deliverables_requirements';
  before: string | null;
  after: string | null;
}

export interface ChangeDetectionResult {
  hasChanges: boolean;
  mode: 'ignore' | 'auto_update' | 'flag_review';
  changedFields: Array<'payment_amount' | 'title' | 'short_description' | 'critical_terms' | 'deliverables_requirements'>;
  diffs: FieldDiff[];
  updatePayload: Record<string, unknown>;
  summary: string;
}

const CRITICAL_TERM_DETECTORS: Array<{ label: string; regex: RegExp }> = [
  { label: 'remote', regex: /\bremote\b/i },
  { label: 'on-site', regex: /\b(on[- ]?site|in[- ]?person|in[- ]?office)\b/i },
  { label: 'hybrid', regex: /\bhybrid\b/i },
  { label: 'unpaid', regex: /\b(unpaid|volunteer|commission[- ]?only)\b/i },
  { label: 'full-time', regex: /\bfull[- ]?time\b/i },
  { label: 'part-time', regex: /\bpart[- ]?time\b/i },
  { label: 'contract', regex: /\b(contract|freelance|contractor)\b/i },
  { label: 'internship', regex: /\b(intern|internship)\b/i },
  { label: 'paused/waitlist', regex: /\b(paused|on hold|waitlist)\b/i },
];

export function extractCriticalTerms(text: string): string[] {
  const found: string[] = [];
  for (const d of CRITICAL_TERM_DETECTORS) {
    if (d.regex.test(text)) found.push(d.label);
  }
  return found.sort();
}

const AUTO_UPDATE_STATUSES = new Set([
  'ANALYZER_PENDING',
  'DISCOVERED',
  'DRAFT',
  'NEW_DISCOVERED',
]);

const IGNORED_STATUSES = new Set(['ARCHIVED', 'REJECTED']);

/**
 * Strips HTML, decodes common entities, lowercases, strips punctuation, and collapses whitespace.
 */
export function normalizeTextForDiff(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x27;|&#39;|&quot;/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes formatted pay strings so "$50 / hr" and "$50/hr" compare equal.
 */
export function normalizePaymentString(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/perhour|\/hour/g, '/hr')
    .replace(/permonth|\/month/g, '/mo')
    .trim();
}

/**
 * Computes symmetric word-set difference (Jaccard distance in [0, 1]).
 * 0.0 = identical word set, 1.0 = completely disjoint.
 */
export function wordChangeRatio(oldText: string | null | undefined, newText: string | null | undefined): number {
  const normA = normalizeTextForDiff(oldText);
  const normB = normalizeTextForDiff(newText);
  if (normA === normB) return 0;
  if (!normA || !normB) return 1;

  const setA = new Set(normA.split(' ').filter((w) => w.length >= 2));
  const setB = new Set(normB.split(' ').filter((w) => w.length >= 2));
  if (setA.size === 0 && setB.size === 0) return 0;

  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  if (union === 0) return 0;
  return Number((1 - intersection / union).toFixed(3));
}

function hasRealCompensationChange(existing: ExistingGigSnapshot, incoming: IncomingGigFields): boolean {
  // Never wipe out existing pay if the new crawl returned null/blank
  if (!incoming.payment_amount && incoming.min_amount === null && incoming.max_amount === null) {
    return false;
  }

  // 1. Numeric min/max comparison when available on incoming
  if (incoming.min_amount !== null || incoming.max_amount !== null) {
    const oldMin = existing.min_amount ?? null;
    const oldMax = existing.max_amount ?? null;
    const oldCurr = (existing.currency || 'USD').toUpperCase();
    const newCurr = (incoming.currency || 'USD').toUpperCase();
    const oldType = existing.compensation_type || null;
    const newType = incoming.compensation_type || null;

    if (
      oldMin !== incoming.min_amount ||
      oldMax !== incoming.max_amount ||
      oldCurr !== newCurr ||
      (oldType && newType && oldType !== newType)
    ) {
      return true;
    }
    return false;
  }

  // 2. Fallback normalized pay string comparison
  const normOld = normalizePaymentString(existing.payment_amount);
  const normNew = normalizePaymentString(incoming.payment_amount);
  return normNew.length > 0 && normOld !== normNew;
}

/**
 * Evaluates whether a re-crawled existing gig has meaningful upstream changes
 * and decides whether to auto-update (pending/unedited) or flag for human review (LIVE/Review).
 */
export function detectGigChanges(
  existing: ExistingGigSnapshot,
  incoming: IncomingGigFields
): ChangeDetectionResult {
  // Never touch closed, archived, or rejected records
  if (
    existing.publication_status === 'RECENTLY_CLOSED' ||
    IGNORED_STATUSES.has(existing.internal_status)
  ) {
    return {
      hasChanges: false,
      mode: 'ignore',
      changedFields: [],
      diffs: [],
      updatePayload: {},
      summary: 'Skipped closed/archived/rejected gig.',
    };
  }

  const diffs: FieldDiff[] = [];
  const changedFields: Array<'payment_amount' | 'title' | 'short_description' | 'critical_terms' | 'deliverables_requirements'> = [];
  const updatePayload: Record<string, unknown> = {};

  // 1. Compensation check
  if (hasRealCompensationChange(existing, incoming)) {
    changedFields.push('payment_amount');
    diffs.push({
      field: 'payment_amount',
      before: existing.payment_amount,
      after: incoming.payment_amount,
    });
    updatePayload.payment_amount = incoming.payment_amount;
    if (incoming.compensation_type) updatePayload.compensation_type = incoming.compensation_type;
    if (incoming.min_amount !== null) updatePayload.min_amount = incoming.min_amount;
    if (incoming.max_amount !== null) updatePayload.max_amount = incoming.max_amount;
    if (incoming.currency) updatePayload.currency = incoming.currency;
  }

  // 2. Normalized Title check
  const normOldTitle = normalizeTextForDiff(existing.title);
  const normNewTitle = normalizeTextForDiff(incoming.title);
  if (normNewTitle.length >= 4 && normOldTitle !== normNewTitle) {
    changedFields.push('title');
    diffs.push({
      field: 'title',
      before: existing.title,
      after: incoming.title,
    });
    updatePayload.title = incoming.title;
  }

  // 3. Meaningful Description check (>= 20% word-set shift, never overwrite with blank/shorter stub)
  const newDesc = incoming.short_description?.trim() || '';
  if (newDesc.length >= 30) {
    const ratio = wordChangeRatio(existing.short_description, newDesc);
    if (ratio >= 0.2) {
      changedFields.push('short_description');
      diffs.push({
        field: 'short_description',
        before: existing.short_description ? existing.short_description.slice(0, 140) : null,
        after: newDesc.slice(0, 140),
      });
      updatePayload.short_description = newDesc;
      if (incoming.overview && incoming.overview.trim().length >= 30) {
        updatePayload.overview = incoming.overview.trim();
      }
    }
  }

  // 4. Critical 1-word policy/arrangement flip check (e.g. Remote <-> On-site, Paid <-> Unpaid, Contract <-> Full-time)
  const oldCombined = `${existing.title || ''} ${existing.short_description || ''} ${existing.overview || ''} ${existing.requirements || ''}`;
  const newCombined = `${incoming.title || ''} ${incoming.short_description || ''} ${incoming.overview || ''} ${incoming.requirements || ''}`;
  const oldTerms = extractCriticalTerms(oldCombined);
  const newTerms = extractCriticalTerms(newCombined);
  if (newTerms.length > 0 && oldTerms.join(',') !== newTerms.join(',')) {
    changedFields.push('critical_terms');
    diffs.push({
      field: 'critical_terms',
      before: oldTerms.length > 0 ? oldTerms.join(', ') : 'none',
      after: newTerms.join(', '),
    });
    if (newDesc.length >= 30 && !updatePayload.short_description) {
      updatePayload.short_description = newDesc;
    }
    if (incoming.overview && incoming.overview.trim().length >= 30 && !updatePayload.overview) {
      updatePayload.overview = incoming.overview.trim();
    }
  }

  // 5. Deliverables & Requirements meaningful shift (>= 25% word-set change, ignoring generic boilerplate)
  const oldReqDeliv = `${existing.deliverables || ''} ${existing.requirements || ''}`.trim();
  const newReqDeliv = `${incoming.deliverables || ''} ${incoming.requirements || ''}`.trim();
  if (oldReqDeliv.length >= 25 && newReqDeliv.length >= 25) {
    const reqRatio = wordChangeRatio(oldReqDeliv, newReqDeliv);
    if (reqRatio >= 0.25) {
      changedFields.push('deliverables_requirements');
      diffs.push({
        field: 'deliverables_requirements',
        before: oldReqDeliv.slice(0, 140),
        after: newReqDeliv.slice(0, 140),
      });
      if (incoming.deliverables?.trim()) updatePayload.deliverables = incoming.deliverables.trim();
      if (incoming.requirements?.trim()) updatePayload.requirements = incoming.requirements.trim();
    }
  }

  if (diffs.length === 0) {
    return {
      hasChanges: false,
      mode: 'ignore',
      changedFields: [],
      diffs: [],
      updatePayload: {},
      summary: 'No meaningful field changes detected.',
    };
  }

  const isUneditedPending =
    AUTO_UPDATE_STATUSES.has(existing.internal_status) &&
    existing.publication_status === 'UNPUBLISHED';

  const summary = diffs
    .map((d) => `${d.field}: "${d.before || 'none'}" -> "${d.after || 'none'}"`)
    .join(' | ');

  if (isUneditedPending) {
    return {
      hasChanges: true,
      mode: 'auto_update',
      changedFields,
      diffs,
      updatePayload,
      summary,
    };
  }

  // Human-touched (ANALYZER_IN_PROGRESS / ANALYZER_SUBMITTED / REVIEW_PENDING / APPROVED / LIVE):
  // NEVER overwrite human-polished copy; flag NEEDS_REVIEW with exact diff for Reviewer inspection.
  return {
    hasChanges: true,
    mode: 'flag_review',
    changedFields,
    diffs,
    updatePayload: {
      verification_status: 'NEEDS_REVIEW',
    },
    summary,
  };
}
