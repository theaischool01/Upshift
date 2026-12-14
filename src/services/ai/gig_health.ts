// ============================================================================
// UPSHIFT PLATFORM: Daily AI Live-Gig Health Check Service
// Inspects every LIVE gig's origin_url, classifies ACTIVE / PAUSED / STOPPED /
// NEEDS_REVIEW using Groq (primary) -> Gemini (fallback) -> deterministic rules,
// persists verification_checks, and auto-moves STOPPED gigs to RECENTLY_CLOSED.
// ============================================================================

import { Gig, VerificationStatus } from '@/types';
import { llmClient } from './llm';
import { detectSecurityBlock } from '@/services/sources/health';
import { getBrowser } from '@/lib/browser';
import { supabase, fetchLiveGigs } from '@/lib/supabase';
import { appStore } from '@/lib/store';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

export interface GigPageSnapshot {
  url: string;
  finalUrl: string;
  httpStatus: number | null;
  pageTitle: string;
  textContent: string;
  fetchMethod: 'http' | 'puppeteer' | 'error';
  redirectedToGeneric: boolean;
  errorMessage?: string | null;
}

export interface GigHealthVerdict {
  gig_id: string;
  title: string;
  origin_url: string;
  previous_verification_status: VerificationStatus;
  new_verification_status: VerificationStatus;
  previous_publication_status: string;
  new_publication_status: string;
  action_taken: 'KEPT_LIVE' | 'MOVED_TO_RECENTLY_CLOSED' | 'PAUSED_FOR_REVIEW' | 'FLAGGED_NEEDS_REVIEW';
  confidence: number;
  evidence: string;
  http_status: number | null;
  fetch_method: 'http' | 'puppeteer' | 'error';
  provider_used: 'groq' | 'gemini' | 'http_status' | 'security_guard' | 'rules_fallback';
  checked_at: string;
}

export interface LiveGigHealthSweepResult {
  success: boolean;
  checkedAt: string;
  totalLiveGigs: number;
  checkedCount: number;
  activeCount: number;
  pausedCount: number;
  stoppedClosedCount: number;
  needsReviewCount: number;
  results: GigHealthVerdict[];
}

function extractReadableTextFromHtml(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';

  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();

  return { title, text: stripped.slice(0, 4000) };
}

function isRedirectedToGenericListing(originUrl: string, finalUrl: string): boolean {
  try {
    const orig = new URL(originUrl);
    const fin = new URL(finalUrl);
    const origPath = orig.pathname.replace(/\/+$/, '');
    const finPath = fin.pathname.replace(/\/+$/, '');

    // Original pointed to a specific listing (e.g., /post/<uuid>, /jobs/<id>)
    // but final URL redirected to root or generic index (/jobs, /explore, /careers)
    const origHasDeepSegment = origPath.split('/').filter(Boolean).length >= 2 || Boolean(orig.searchParams.get('jobId'));
    const finIsGeneric =
      finPath === '' ||
      /^\/(jobs|explore|careers|opportunities|openings|404|not-found)$/i.test(finPath);

    return origHasDeepSegment && finIsGeneric && origPath !== finPath;
  } catch {
    return false;
  }
}

/**
 * Fetches the live gig page via fast HTTP fetch first, with optional Puppeteer
 * fallback when a JS SPA returns an empty shell.
 */
export async function fetchGigPageSnapshot(
  url: string,
  options?: { browser?: Awaited<ReturnType<typeof getBrowser>> | null; timeoutMs?: number }
): Promise<GigPageSnapshot> {
  const timeoutMs = options?.timeoutMs ?? 8000;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    }).finally(() => clearTimeout(timer));

    const finalUrl = res.url || url;
    const rawHtml = await res.text().catch(() => '');
    const { title, text } = extractReadableTextFromHtml(rawHtml);
    const redirectedToGeneric = isRedirectedToGenericListing(url, finalUrl);

    // If HTTP 200 returned an empty JS SPA shell and a Puppeteer browser is available, render it
    const looksLikeEmptySpaShell =
      res.ok &&
      text.length < 180 &&
      !redirectedToGeneric &&
      /(id=["'](root|__next|app)["']|__NEXT_DATA__|enable javascript)/i.test(rawHtml);

    if (looksLikeEmptySpaShell && options?.browser) {
      let page: Awaited<ReturnType<Awaited<ReturnType<typeof getBrowser>>['newPage']>> | null = null;
      try {
        page = await options.browser.newPage();
        await page.setUserAgent(USER_AGENT);
        const navRes = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: Math.max(timeoutMs, 10000) });
        await new Promise((r) => setTimeout(r, 2000));
        const rendered = await page.evaluate(() => ({
          title: document.title || '',
          text: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 4000),
          finalUrl: window.location.href,
        }));
        const renderedStatus = navRes ? navRes.status() : res.status;
        return {
          url,
          finalUrl: rendered.finalUrl || finalUrl,
          httpStatus: renderedStatus,
          pageTitle: rendered.title || title,
          textContent: rendered.text || text,
          fetchMethod: 'puppeteer',
          redirectedToGeneric: isRedirectedToGenericListing(url, rendered.finalUrl || finalUrl),
        };
      } catch {
        // Fall through to HTTP snapshot
      } finally {
        if (page) await page.close().catch(() => {});
      }
    }

    return {
      url,
      finalUrl,
      httpStatus: res.status,
      pageTitle: title,
      textContent: text,
      fetchMethod: 'http',
      redirectedToGeneric,
    };
  } catch (err: unknown) {
    return {
      url,
      finalUrl: url,
      httpStatus: null,
      pageTitle: '',
      textContent: '',
      fetchMethod: 'error',
      redirectedToGeneric: false,
      errorMessage: err instanceof Error ? err.message : 'Network error fetching gig page',
    };
  }
}

/**
 * Deterministic rule-based availability evaluation (used as fallback when LLMs are unavailable
 * and directly tested in unit tests).
 */
export function evaluateGigSnapshotRules(
  gig: Pick<Gig, 'title' | 'origin_url'>,
  snapshot: GigPageSnapshot
): { status: VerificationStatus; confidence: number; evidence: string; provider: 'http_status' | 'security_guard' | 'rules_fallback' } {
  // 1. Hard HTTP 404 / 410 -> definitively STOPPED
  if (snapshot.httpStatus === 404 || snapshot.httpStatus === 410) {
    return {
      status: 'STOPPED',
      confidence: 0.98,
      evidence: `Origin URL returned HTTP ${snapshot.httpStatus} (listing removed or expired).`,
      provider: 'http_status',
    };
  }

  // 2. Network / timeout failure -> fail safe to NEEDS_REVIEW (do not falsely close)
  if (snapshot.fetchMethod === 'error' || snapshot.httpStatus === null) {
    return {
      status: 'NEEDS_REVIEW',
      confidence: 0.45,
      evidence: `Unable to reach gig URL (${snapshot.errorMessage || 'timeout/network error'}); kept LIVE pending retry.`,
      provider: 'rules_fallback',
    };
  }

  // 3. Anti-bot / WAF / CAPTCHA / Login block -> fail safe to NEEDS_REVIEW
  const block = detectSecurityBlock(snapshot.httpStatus, `${snapshot.pageTitle}\n${snapshot.textContent}`);
  if (block.blocked) {
    return {
      status: 'NEEDS_REVIEW',
      confidence: 0.5,
      evidence: `Security/access guard detected (${block.reason}); kept LIVE to avoid false closure.`,
      provider: 'security_guard',
    };
  }

  const combined = `${snapshot.pageTitle} ${snapshot.textContent}`.toLowerCase();

  // 4. Explicit closed / filled / expired language
  const closedPatterns = [
    /no longer accepting applications/,
    /applications?\s+(are|is|have been)\s+closed/,
    /position\s+(has been|is)\s+(filled|closed)/,
    /role\s+(has been|is)\s+(filled|closed)/,
    /this (job|gig|listing|opportunity|posting)\s+(is|has)\s+(closed|expired|ended|been filled|been removed)/,
    /job not found|listing not found|opportunity not found|page not found/,
    /application deadline has passed/,
  ];
  for (const pat of closedPatterns) {
    const match = combined.match(pat);
    if (match) {
      return {
        status: 'STOPPED',
        confidence: 0.92,
        evidence: `Listing page explicitly states: "${match[0]}".`,
        provider: 'rules_fallback',
      };
    }
  }

  // 5. Explicit paused / waitlist language
  const pausedPatterns = [
    /applications?\s+(are|is)\s+(temporarily\s+)?paused/,
    /intake\s+(is\s+)?(temporarily\s+)?paused/,
    /on hold|temporarily closed|currently at capacity/,
    /join (the )?waitlist|waitlist only/,
  ];
  for (const pat of pausedPatterns) {
    const match = combined.match(pat);
    if (match) {
      return {
        status: 'PAUSED',
        confidence: 0.88,
        evidence: `Listing page indicates intake is paused: "${match[0]}".`,
        provider: 'rules_fallback',
      };
    }
  }

  // 6. Redirected away from specific gig URL to a generic portal index
  if (snapshot.redirectedToGeneric) {
    return {
      status: 'STOPPED',
      confidence: 0.85,
      evidence: `Specific gig URL redirected to generic page (${snapshot.finalUrl}), indicating the role was removed.`,
      provider: 'rules_fallback',
    };
  }

  // 7. Blank / unreadable JS shell without Puppeteer content -> NEEDS_REVIEW
  if (snapshot.textContent.length < 60) {
    return {
      status: 'NEEDS_REVIEW',
      confidence: 0.5,
      evidence: `HTTP ${snapshot.httpStatus} returned minimal readable text (${snapshot.textContent.length} chars); needs manual check.`,
      provider: 'rules_fallback',
    };
  }

  // 8. Active signals (HTTP 200 with open application cues or matching title words)
  const titleWords = (gig.title || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);
  const titleHits = titleWords.filter((w) => combined.includes(w)).length;
  const hasApplyCue = /\b(apply now|apply for this|submit application|start application|get started|hourly|responsibilities|requirements)\b/i.test(
    combined
  );

  if (snapshot.httpStatus >= 200 && snapshot.httpStatus < 300 && (hasApplyCue || titleHits >= 1)) {
    return {
      status: 'ACTIVE',
      confidence: hasApplyCue && titleHits >= 1 ? 0.9 : 0.78,
      evidence: `HTTP ${snapshot.httpStatus} OK — gig page is live and accepting applications.`,
      provider: 'rules_fallback',
    };
  }

  return {
    status: 'NEEDS_REVIEW',
    confidence: 0.55,
    evidence: `HTTP ${snapshot.httpStatus} returned ambiguous content; flagged for Reviewer verification.`,
    provider: 'rules_fallback',
  };
}

/**
 * Evaluates a single gig's fetched page snapshot using Groq (primary) -> Gemini (fallback),
 * falling back cleanly to deterministic rules if offline or rate-limited.
 */
export async function classifyGigHealthWithAi(
  gig: Pick<Gig, 'title' | 'origin_url' | 'company'>,
  snapshot: GigPageSnapshot,
  useAi = true
): Promise<{
  status: VerificationStatus;
  confidence: number;
  evidence: string;
  providerUsed: 'groq' | 'gemini' | 'http_status' | 'security_guard' | 'rules_fallback';
}> {
  // Fast-path deterministic checks for hard HTTP 404/410, network errors, and WAF/CAPTCHA blocks
  if (snapshot.httpStatus === 404 || snapshot.httpStatus === 410) {
    const r = evaluateGigSnapshotRules(gig, snapshot);
    return { status: r.status, confidence: r.confidence, evidence: r.evidence, providerUsed: r.provider };
  }
  if (snapshot.fetchMethod === 'error' || snapshot.httpStatus === null) {
    const r = evaluateGigSnapshotRules(gig, snapshot);
    return { status: r.status, confidence: r.confidence, evidence: r.evidence, providerUsed: r.provider };
  }
  const block = detectSecurityBlock(snapshot.httpStatus, `${snapshot.pageTitle}\n${snapshot.textContent}`);
  if (block.blocked) {
    const r = evaluateGigSnapshotRules(gig, snapshot);
    return { status: r.status, confidence: r.confidence, evidence: r.evidence, providerUsed: r.provider };
  }

  // AI semantic check (Groq primary -> Gemini fallback)
  if (useAi && snapshot.textContent.length >= 60) {
    const systemPrompt = `You are the UpShift Daily Gig Health Verification AI.
Given a freelance gig's title, original URL, final URL after redirects, HTTP status, and visible webpage text, determine whether this specific gig is still open for applications.

Return strict JSON:
{
  "status": "ACTIVE" | "PAUSED" | "STOPPED" | "NEEDS_REVIEW",
  "confidence": number (0.0 to 1.0),
  "evidence": string (1 concise sentence quoting or explaining the exact signal found on the page)
}

Classification rules:
- ACTIVE: The gig page is live, matches this role, and accepts applications.
- PAUSED: The page explicitly states applications are temporarily paused, on hold, at capacity, or waitlist-only.
- STOPPED: The page explicitly states the job is closed, expired, filled, removed, "not found", OR the specific job URL redirected to a generic careers/home page without this listing.
- NEEDS_REVIEW: The page is ambiguous, requires sign-in just to view details, or is an empty JavaScript shell. NEVER guess STOPPED when uncertain.`;

    const userPrompt = `Gig Title: ${gig.title}
Company: ${gig.company || 'External'}
Origin URL: ${gig.origin_url}
Final URL: ${snapshot.finalUrl}
Redirected to Generic Index: ${snapshot.redirectedToGeneric ? 'Yes' : 'No'}
HTTP Status: ${snapshot.httpStatus}
Page Title: ${snapshot.pageTitle || '(none)'}
Visible Page Text:
${snapshot.textContent.slice(0, 3200)}`;

    const llmRes = await llmClient.generateStructuredJson<{
      status?: VerificationStatus;
      confidence?: number;
      evidence?: string;
    }>(systemPrompt, userPrompt);

    const aiStatus = llmRes?.data?.status;
    if (aiStatus && ['ACTIVE', 'PAUSED', 'STOPPED', 'NEEDS_REVIEW'].includes(aiStatus)) {
      const conf =
        typeof llmRes.data.confidence === 'number' && llmRes.data.confidence >= 0 && llmRes.data.confidence <= 1
          ? Number(llmRes.data.confidence.toFixed(3))
          : 0.85;
      return {
        status: aiStatus,
        confidence: conf,
        evidence: (llmRes.data.evidence || `AI classified listing as ${aiStatus}.`).slice(0, 400),
        providerUsed: llmRes.providerUsed === 'groq' ? 'groq' : 'gemini',
      };
    }
  }

  // Fallback to deterministic rules
  const rulesRes = evaluateGigSnapshotRules(gig, snapshot);
  return {
    status: rulesRes.status,
    confidence: rulesRes.confidence,
    evidence: rulesRes.evidence,
    providerUsed: rulesRes.provider,
  };
}

/**
 * Runs the Daily AI Live-Gig Health Check across all LIVE gigs (or a single gigId).
 * Persists verification_checks, updates last_checked_at & statuses, and auto-moves
 * high-confidence STOPPED gigs to RECENTLY_CLOSED.
 */
export async function runLiveGigHealthSweep(options?: {
  gigId?: string;
  limit?: number;
  useAi?: boolean;
  allowPuppeteer?: boolean;
}): Promise<LiveGigHealthSweepResult> {
  const checkedAt = new Date().toISOString();
  const limit = Math.min(Math.max(options?.limit ?? 20, 1), 50);
  const useAi = options?.useAi !== false;
  const allowPuppeteer = options?.allowPuppeteer !== false;

  // 1. Load target LIVE gigs (oldest last_checked_at first so large sets rotate fairly)
  let liveGigs = await fetchLiveGigs();
  if (options?.gigId) {
    liveGigs = liveGigs.filter((g) => g.id === options.gigId);
  }

  const totalLiveGigs = liveGigs.length;
  const sortedTarget = [...liveGigs]
    .sort((a, b) => new Date(a.last_checked_at || 0).getTime() - new Date(b.last_checked_at || 0).getTime())
    .slice(0, limit);

  const results: GigHealthVerdict[] = [];
  let activeCount = 0;
  let pausedCount = 0;
  let stoppedClosedCount = 0;
  let needsReviewCount = 0;

  // Lazily launch a single shared Puppeteer browser ONLY if a gig returns an empty SPA shell
  let sharedBrowser: Awaited<ReturnType<typeof getBrowser>> | null = null;
  let spaAttempts = 0;

  try {
    for (const gig of sortedTarget) {
      let snapshot = await fetchGigPageSnapshot(gig.origin_url, { timeoutMs: 8000 });

      // If HTTP 200 returned minimal SPA text and Puppeteer is allowed, retry with shared headless browser (cap 6/sweep)
      if (
        allowPuppeteer &&
        spaAttempts < 6 &&
        snapshot.fetchMethod === 'http' &&
        snapshot.httpStatus !== null &&
        snapshot.httpStatus >= 200 &&
        snapshot.httpStatus < 300 &&
        snapshot.textContent.length < 180 &&
        !snapshot.redirectedToGeneric
      ) {
        spaAttempts++;
        try {
          if (!sharedBrowser) {
            sharedBrowser = await getBrowser();
          }
          snapshot = await fetchGigPageSnapshot(gig.origin_url, {
            browser: sharedBrowser,
            timeoutMs: 10000,
          });
        } catch (pupErr) {
          console.warn('Shared Puppeteer fallback unavailable during gig health sweep:', pupErr);
        }
      }

      const verdict = await classifyGigHealthWithAi(gig, snapshot, useAi);
      const now = new Date().toISOString();

      let newVerificationStatus: VerificationStatus = verdict.status;
      let newPublicationStatus: Gig['publication_status'] = gig.publication_status;
      let newInternalStatus: Gig['internal_status'] = gig.internal_status;
      let actionTaken: GigHealthVerdict['action_taken'] = 'KEPT_LIVE';

      if (verdict.status === 'ACTIVE') {
        activeCount++;
        newVerificationStatus = 'ACTIVE';
        actionTaken = 'KEPT_LIVE';
      } else if (verdict.status === 'STOPPED' && verdict.confidence >= 0.75) {
        stoppedClosedCount++;
        newVerificationStatus = 'STOPPED';
        newPublicationStatus = 'RECENTLY_CLOSED';
        newInternalStatus = 'ARCHIVED';
        actionTaken = 'MOVED_TO_RECENTLY_CLOSED';
      } else if (verdict.status === 'PAUSED' && verdict.confidence >= 0.75) {
        pausedCount++;
        newVerificationStatus = 'PAUSED';
        newPublicationStatus = 'UNPUBLISHED';
        newInternalStatus = 'REVIEW_PENDING';
        actionTaken = 'PAUSED_FOR_REVIEW';
      } else {
        needsReviewCount++;
        newVerificationStatus = gig.verification_status; // Keep existing LIVE status when uncertain
        actionTaken = 'FLAGGED_NEEDS_REVIEW';
      }

      // Persist to local in-memory store
      if (appStore.getGigById(gig.id)) {
        const localGig = appStore.getGigById(gig.id)!;
        localGig.last_checked_at = now;
        if (actionTaken === 'MOVED_TO_RECENTLY_CLOSED' || actionTaken === 'PAUSED_FOR_REVIEW') {
          appStore.updateGigStatus(gig.id, newInternalStatus, newVerificationStatus, newPublicationStatus);
        }
      }

      // Persist to Supabase
      if (supabase) {
        const gigPatch: Record<string, unknown> = {
          last_checked_at: now,
          updated_at: now,
        };
        if (actionTaken === 'KEPT_LIVE') {
          gigPatch.verification_status = 'ACTIVE';
        } else if (actionTaken === 'MOVED_TO_RECENTLY_CLOSED' || actionTaken === 'PAUSED_FOR_REVIEW') {
          gigPatch.verification_status = newVerificationStatus;
          gigPatch.publication_status = newPublicationStatus;
          gigPatch.internal_status = newInternalStatus;
        }

        await supabase.from('gigs').update(gigPatch).eq('id', gig.id);

        await supabase.from('verification_checks').insert({
          gig_id: gig.id,
          stage: 'DAILY_AI_HEALTH_CHECK',
          status: verdict.status,
          evidence: `[${verdict.providerUsed.toUpperCase()}] ${verdict.evidence}`,
          confidence: verdict.confidence,
          checked_at: now,
        });

        if (actionTaken === 'MOVED_TO_RECENTLY_CLOSED' || actionTaken === 'PAUSED_FOR_REVIEW') {
          await supabase.from('gig_status_history').insert({
            gig_id: gig.id,
            previous_internal_status: gig.internal_status,
            new_internal_status: newInternalStatus,
            previous_verification_status: gig.verification_status,
            new_verification_status: newVerificationStatus,
            previous_publication_status: gig.publication_status,
            new_publication_status: newPublicationStatus,
            reason: `Daily AI Live-Gig Health Check (${verdict.providerUsed}): ${verdict.evidence}`,
            changed_at: now,
          });

          await supabase.from('audit_logs').insert({
            actor_role: 'SYSTEM',
            action:
              actionTaken === 'MOVED_TO_RECENTLY_CLOSED'
                ? 'AI_HEALTH_CHECK_AUTO_CLOSED'
                : 'AI_HEALTH_CHECK_PAUSED',
            entity_type: 'gig',
            entity_id: gig.id,
            details: {
              title: gig.title,
              origin_url: gig.origin_url,
              verdict: verdict.status,
              confidence: verdict.confidence,
              provider: verdict.providerUsed,
              evidence: verdict.evidence,
              http_status: snapshot.httpStatus,
            },
          });
        }
      }

      results.push({
        gig_id: gig.id,
        title: gig.title,
        origin_url: gig.origin_url,
        previous_verification_status: gig.verification_status,
        new_verification_status: newVerificationStatus,
        previous_publication_status: gig.publication_status,
        new_publication_status: newPublicationStatus,
        action_taken: actionTaken,
        confidence: verdict.confidence,
        evidence: verdict.evidence,
        http_status: snapshot.httpStatus,
        fetch_method: snapshot.fetchMethod,
        provider_used: verdict.providerUsed,
        checked_at: now,
      });
    }
  } finally {
    if (sharedBrowser) {
      await sharedBrowser.close().catch(() => {});
    }
  }

  if (supabase) {
    await supabase.from('audit_logs').insert({
      actor_role: 'SYSTEM',
      action: 'AI_LIVE_GIG_HEALTH_SWEEP',
      entity_type: 'system',
      entity_id: options?.gigId || 'live_gigs',
      details: {
        total_live_gigs: totalLiveGigs,
        checked: results.length,
        active: activeCount,
        paused: pausedCount,
        closed: stoppedClosedCount,
        needs_review: needsReviewCount,
      },
    });
  }

  return {
    success: true,
    checkedAt,
    totalLiveGigs,
    checkedCount: results.length,
    activeCount,
    pausedCount,
    stoppedClosedCount,
    needsReviewCount,
    results,
  };
}
