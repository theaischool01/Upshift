// ============================================================================
// UPSHIFT PLATFORM: AI Stage 1 Extraction, Classification & Validation Service
// Primary: Groq Cloud | Fallback: Google Gemini | Local: Deterministic Rules
// ============================================================================

import {
  TrackModuleId,
  GigCsvContract,
  VerificationStatus,
} from '@/types';
import { SourceCandidate } from '../sources/base';
import { llmClient } from './llm';

export interface Stage1ExtractionResult {
  csvFields: GigCsvContract;
  company: string;
  level: 'Beginner' | 'Intermediate' | 'Expert';
  module: TrackModuleId;
  confidence: number;
  evidence: string;
  verificationStatus: VerificationStatus;
  missingFields: string[];
  warnings: string[];
  providerUsed?: string;
}

export class AiStage1Service {
  /**
   * Evaluates text and extracts the exact 19 CSV contract fields along with M1-M6 classification.
   * Tries Groq first -> Fallback to Gemini -> Fallback to deterministic rules.
   * Autonomous agents/workflows -> M6; tools used by people -> M4.
   */
  async processListing(candidate: SourceCandidate): Promise<Stage1ExtractionResult> {
    // 1. Attempt Live Online Model Call (Groq Primary -> Gemini Fallback)
    const systemPrompt = `You are the UpShift Stage 1 Opportunity Extraction & Verification Engine.
Given raw listing HTML and title from an external job portal, extract the exact 19-field CSV contract and classify into exactly one module:
- M1 (ReelRush): Short-form video editing, Reels, TikToks
- M2 (Visual Forge): Brand design, Midjourney, Figma visual assets
- M3 (Deep Annotator): Data labeling, RLHF benchmarks, AI safety evaluation
- M4 (Vibe Coding): Interactive full-stack web apps and tools operated directly by human end-users
- M5 (Brand Buzz): Outbound growth, Clay, marketing copy, sales sequences
- M6 (Agentic Handle): Autonomous multi-agent workflows, LangGraph, bots

Rules:
1. Autonomous agents and workflows must be classified as M6. Tools or applications directly used by people must be M4.
2. If compensation or date is unknown, output null. Never invent compensation or posted dates.
3. Check availability: Active (open), Paused, or Stopped (closed/expired).
Respond with a JSON object containing:
{
  "title": string,
  "track_id": "M1"|"M2"|"M3"|"M4"|"M5"|"M6",
  "company": string,
  "payment_amount": string|null,
  "compensation_type": "hourly"|"fixed"|"per_task"|"monthly"|null,
  "min_amount": number|null,
  "max_amount": number|null,
  "currency": string|null,
  "level": "Beginner"|"Intermediate"|"Expert",
  "posted_at": string|null,
  "short_description": string,
  "overview": string,
  "responsibilities": string,
  "deliverables": string,
  "requirements": string,
  "proof_spec": string,
  "confidence": number,
  "evidence": string,
  "status": "ACTIVE"|"PAUSED"|"STOPPED"|"NEEDS_REVIEW"
}`;

    const userPrompt = `External ID: ${candidate.external_gig_id}
Origin URL: ${candidate.origin_url}
Listing Title: ${candidate.title}
Raw Source HTML:
${candidate.raw_html.slice(0, 4000)}`;

    const llmResult = await llmClient.generateStructuredJson<{
      title?: string;
      track_id?: TrackModuleId;
      company?: string;
      payment_amount?: string | null;
      compensation_type?: 'hourly' | 'fixed' | null;
      min_amount?: number | null;
      max_amount?: number | null;
      currency?: string | null;
      level?: 'Beginner' | 'Intermediate' | 'Expert';
      posted_at?: string | null;
      short_description?: string;
      overview?: string;
      responsibilities?: string;
      deliverables?: string;
      requirements?: string;
      proof_spec?: string;
      confidence?: number;
      evidence?: string;
      status?: VerificationStatus;
    }>(systemPrompt, userPrompt);

    if (llmResult?.data?.track_id) {
      const data = llmResult.data;
      const missingFields: string[] = [];
      if (!data.payment_amount) missingFields.push('payment_amount');
      if (!data.posted_at) missingFields.push('posted_at');

      const csvFields: GigCsvContract = {
        external_gig_id: candidate.external_gig_id,
        title: data.title || candidate.title,
        track_id: data.track_id || null,
        payment_amount: data.payment_amount || null,
        compensation_type: data.compensation_type || null,
        min_amount: data.min_amount || null,
        max_amount: data.max_amount || null,
        currency: data.currency || 'USD',
        priority: 5,
        is_featured: false,
        is_local_business: false,
        posted_at: data.posted_at || null,
        origin_url: candidate.origin_url,
        short_description: data.short_description || `Opportunity for ${candidate.title}.`,
        overview: data.overview || `Detailed listing for ${candidate.title}.`,
        responsibilities: data.responsibilities || null,
        deliverables: data.deliverables || null,
        requirements: data.requirements || null,
        proof_spec: data.proof_spec || null,
      };

      return {
        csvFields,
        company: data.company || 'Verified Client',
        level: data.level || 'Intermediate',
        module: data.track_id || 'M4',
        confidence: Math.max(0.5, Math.min(1.0, data.confidence ?? 0.95)),
        evidence: `[Provider: ${llmResult.providerUsed} (${llmResult.modelUsed})] ${data.evidence || 'Model verified source listing.'}`,
        verificationStatus: data.status || 'ACTIVE',
        missingFields,
        warnings: missingFields.length > 0 ? [`Missing fields: ${missingFields.join(', ')}`] : [],
        providerUsed: llmResult.providerUsed,
      };
    }

    // 2. Deterministic Rule-Based Fallback (if API keys are unconfigured or offline)
    const text = `${candidate.title} ${candidate.raw_html}`.toLowerCase();

    let module: TrackModuleId = 'M4';
    let confidence = 0.95;
    let evidence = `Extracted from listing title: "${candidate.title}". `;

    if (text.includes('agent') || text.includes('workflow') || text.includes('langgraph') || text.includes('bot') || text.includes('autonomous')) {
      module = 'M6';
      evidence += 'Autonomous agent/workflow signals detected. Routed to M6 (Agentic Handle).';
    } else if (text.includes('reel') || text.includes('video') || text.includes('short') || text.includes('tiktok') || text.includes('capcut')) {
      module = 'M1';
      evidence += 'Short-form video editing and reel keywords detected. Routed to M1 (ReelRush).';
    } else if (text.includes('brand') || text.includes('visual') || text.includes('design') || text.includes('midjourney') || text.includes('figma')) {
      module = 'M2';
      evidence += 'Visual design, brand kit and AI image generation keywords detected. Routed to M2 (Visual Forge).';
    } else if (text.includes('annotat') || text.includes('evaluat') || text.includes('rlhf') || text.includes('safety') || text.includes('factuality')) {
      module = 'M3';
      evidence += 'Data annotation, RLHF and AI evaluation signals detected. Routed to M3 (Deep Annotator).';
    } else if (text.includes('growth') || text.includes('outbound') || text.includes('clay') || text.includes('lead') || text.includes('marketing') || text.includes('sales')) {
      module = 'M5';
      evidence += 'Outbound marketing and sales growth signals detected. Routed to M5 (Brand Buzz).';
    } else if (text.includes('app') || text.includes('website') || text.includes('next.js') || text.includes('frontend') || text.includes('developer')) {
      module = 'M4';
      evidence += 'Interactive application development for end-users detected. Routed to M4 (Vibe Coding).';
    } else {
      module = 'M4';
      confidence = 0.65;
      evidence += 'Uncertain classification. Flagged for human review.';
    }

    let verificationStatus: VerificationStatus = 'ACTIVE';
    if (text.includes('closed') || text.includes('expired') || text.includes('no longer accepting')) {
      verificationStatus = 'STOPPED';
      evidence += ' Page contains closed/expired application marker.';
    } else if (text.includes('paused') || text.includes('on hold')) {
      verificationStatus = 'PAUSED';
      evidence += ' Page indicates intake is temporarily paused.';
    } else if (confidence < 0.70) {
      verificationStatus = 'NEEDS_REVIEW';
      evidence += ' Confidence score below threshold. Routed to Needs Review.';
    }

    let paymentAmount: string | null = null;
    let compType: 'hourly' | 'fixed' | null = null;
    let minAmount: number | null = null;
    let maxAmount: number | null = null;

    const hourlyMatch = candidate.raw_html.match(/\$(\d+)(?:\s*-\s*\$?(\d+))?\s*\/\s*hr/i);
    const fixedMatch = candidate.raw_html.match(/\$(\d+)\s*fixed/i);

    if (hourlyMatch) {
      minAmount = Number(hourlyMatch[1]);
      maxAmount = hourlyMatch[2] ? Number(hourlyMatch[2]) : minAmount;
      paymentAmount = hourlyMatch[2] ? `$${minAmount} - $${maxAmount} / hr` : `$${minAmount} / hr`;
      compType = 'hourly';
    } else if (fixedMatch) {
      minAmount = Number(fixedMatch[1]);
      maxAmount = minAmount;
      paymentAmount = `$${minAmount} fixed`;
      compType = 'fixed';
    }

    const missingFields: string[] = [];
    if (!paymentAmount) missingFields.push('payment_amount');

    const today = new Date().toISOString().split('T')[0];
    const csvFields: GigCsvContract = {
      external_gig_id: candidate.external_gig_id,
      title: candidate.title,
      track_id: module,
      payment_amount: paymentAmount,
      compensation_type: compType,
      min_amount: minAmount,
      max_amount: maxAmount,
      currency: 'USD',
      priority: 5,
      is_featured: false,
      is_local_business: false,
      posted_at: today,
      origin_url: candidate.origin_url,
      short_description: `Opportunity for ${candidate.title}. Review details, requirements and apply.`,
      overview: `Detailed gig listing for ${candidate.title}. Discovered and normalized from verified external portal.`,
      responsibilities: 'Execute project tasks according to brief | Maintain communication with client | Deliver high-quality work',
      deliverables: 'Completed project milestone files | Documentation | Handover summary',
      requirements: 'Experience in relevant module domain | Attention to detail | Reliability',
      proof_spec: 'Portfolio link or demonstration of past relevant work',
    };

    return {
      csvFields,
      company: 'Verified Client',
      level: 'Intermediate',
      module,
      confidence,
      evidence: `[Rules Engine] ${evidence}`,
      verificationStatus,
      missingFields,
      warnings: missingFields.length > 0 ? [`Missing fields: ${missingFields.join(', ')}`] : [],
      providerUsed: 'rules_fallback',
    };
  }
}

export const aiStage1Service = new AiStage1Service();
