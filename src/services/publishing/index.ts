// ============================================================================
// UPSHIFT PLATFORM: Final Pre-Publish Validation Gate & Publishing Engine
// ============================================================================

import { Gig, ReferralRecord, PublicationStatus } from '@/types';
import { sourceRegistry } from '../sources';

export interface PrePublishGateResult {
  canPublish: boolean;
  checks: {
    stage1Complete: boolean;
    analyzerProcessComplete: boolean;
    referralRequirementsMet: boolean;
    reviewerApproved: boolean;
    requiredFieldsPresent: boolean;
    sourceTraceable: boolean;
    gigStillActive: boolean;
    urlValid: boolean;
    noUnresolvedDuplicate: boolean;
    noBlockingErrors: boolean;
  };
  reasons: string[];
}

export class PrePublishService {
  /**
   * Executes deterministic server-side gates before any gig is allowed to transition to LIVE.
   * (AI Stage 2 has been removed — verification relies on AI Stage 1 + Human Analyzer + Human Reviewer.)
   */
  async evaluatePublishingGate(
    gig: Gig,
    referralRecord?: ReferralRecord | null,
    sourceSlug?: string
  ): Promise<PrePublishGateResult> {
    const reasons: string[] = [];

    // Check 1: Stage 1 AI extraction completed
    const stage1Complete = Boolean(gig.latest_ai_stage1 || gig.internal_status !== 'DISCOVERED');
    if (!stage1Complete) reasons.push('Stage 1 AI extraction is not completed');

    // Check 2: Human Analyzer process completed
    const analyzerProcessComplete = Boolean(
      gig.assigned_analyzer_id ||
      gig.referral_record ||
      referralRecord ||
      ['ANALYZER_SUBMITTED', 'REVIEW_PENDING', 'APPROVED', 'PUBLISHED'].includes(gig.internal_status)
    );
    if (!analyzerProcessComplete) reasons.push('Human Analyzer review has not been completed');

    // Check 3: Referral requirements met
    const effectiveReferral = referralRecord ?? gig.referral_record;
    const isMandatory = effectiveReferral?.referral_requirement === 'Mandatory';
    const hasReferral = Boolean(effectiveReferral?.referral_id || effectiveReferral?.referral_url);
    const referralRequirementsMet = !isMandatory || hasReferral;
    if (!referralRequirementsMet) reasons.push('Mandatory referral information is missing');

    // Check 4: Human Reviewer approval granted
    const reviewerApproved =
      gig.internal_status === 'APPROVED' ||
      gig.publication_status === 'PUBLISH_READY' ||
      Boolean(gig.approved_by_reviewer_id);
    if (!reviewerApproved) reasons.push('Mandatory Reviewer approval has not been granted');

    // Check 5: Required CSV fields present (title, track_id, origin_url, short_description, overview)
    const requiredFieldsPresent = Boolean(
      gig.title?.trim() &&
      gig.track_id &&
      gig.origin_url?.trim() &&
      gig.short_description?.trim() &&
      gig.overview?.trim()
    );
    if (!requiredFieldsPresent) reasons.push('One or more required CSV contract fields are empty');

    // Check 6: Source information traceable
    const sourceTraceable = Boolean(gig.source_id && gig.external_gig_id);
    if (!sourceTraceable) reasons.push('Source ID or external listing ID missing');

    // Check 7: Gig still active
    const gigStillActive = gig.verification_status === 'ACTIVE';
    if (!gigStillActive) reasons.push(`Gig verification status is ${gig.verification_status}, expected ACTIVE`);

    // Check 8: URL valid and reachable
    const adapter = sourceSlug ? sourceRegistry.getAdapter(sourceSlug) : undefined;
    let urlValid = /^https?:\/\//i.test(gig.origin_url || '');
    if (!urlValid) {
      reasons.push('Origin URL must be a valid HTTP/HTTPS link');
    } else if (adapter) {
      const recheck = await adapter.recheckOpportunity(gig.origin_url);
      if (!recheck.isOpen || !recheck.reachable) {
        urlValid = false;
        reasons.push('Final recheck failed: external listing has closed or is unreachable');
      }
    }

    // Check 9: No unresolved duplicate
    const noUnresolvedDuplicate = !gig.external_gig_id.includes('DUP') && gig.internal_status !== 'BLOCKED';
    if (!noUnresolvedDuplicate) reasons.push('Record is flagged as an unresolved duplicate');

    // Check 10: No blocking errors
    const noBlockingErrors = reasons.length === 0;

    const canPublish =
      stage1Complete &&
      analyzerProcessComplete &&
      referralRequirementsMet &&
      reviewerApproved &&
      requiredFieldsPresent &&
      sourceTraceable &&
      gigStillActive &&
      urlValid &&
      noUnresolvedDuplicate &&
      noBlockingErrors;

    return {
      canPublish,
      checks: {
        stage1Complete,
        analyzerProcessComplete,
        referralRequirementsMet,
        reviewerApproved,
        requiredFieldsPresent,
        sourceTraceable,
        gigStillActive,
        urlValid,
        noUnresolvedDuplicate,
        noBlockingErrors,
      },
      reasons,
    };
  }

  /**
   * Computes public publication status transitions when gig verification state changes.
   */
  resolvePublicLifecycle(
    currentPublicationStatus: PublicationStatus,
    newVerificationStatus: string
  ): PublicationStatus {
    if (newVerificationStatus === 'STOPPED') {
      return 'RECENTLY_CLOSED';
    }
    if (newVerificationStatus === 'PAUSED' && currentPublicationStatus === 'LIVE') {
      return 'UNPUBLISHED_BY_ADMIN';
    }
    return currentPublicationStatus;
  }
}

export const prePublishService = new PrePublishService();
