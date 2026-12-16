// ============================================================================
// UPSHIFT PLATFORM: AI Stage 1 Extraction & Batched Module Classification Engine
// Primary: Groq Cloud | Fallback: Google Gemini | Local: Weighted Rubric Rules
// Supports 20-gig batched AI classification using the exact UpShift M1-M6 rubric.
// ============================================================================

import {
  TrackModuleId,
  GigCsvContract,
  VerificationStatus,
} from '@/types';
import { SourceCandidate } from '../sources/base';
import { llmClient } from './llm';

const VALID_MODULES = new Set<TrackModuleId>(['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);

export interface ModuleClassification {
  module: TrackModuleId | null;
  secondary_module: TrackModuleId | null;
  level?: 'Beginner' | 'Intermediate' | 'Expert';
  confidence: number;
  evidence: string;
  reason: string;
  codename_hint_used: boolean;
  providerUsed: 'groq' | 'gemini' | 'rules_fallback';
}

export interface Stage1ExtractionResult {
  csvFields: GigCsvContract;
  company: string;
  level: 'Beginner' | 'Intermediate' | 'Expert';
  module: TrackModuleId | null;
  secondaryModule: TrackModuleId | null;
  confidence: number;
  evidence: string;
  reason: string;
  codenameHintUsed: boolean;
  verificationStatus: VerificationStatus;
  missingFields: string[];
  warnings: string[];
  providerUsed: 'groq' | 'gemini' | 'rules_fallback';
}

const UPSHIFT_MODULE_RUBRIC = `You classify gig listings into one UpShift module: M1, M2, M3, M4, M5, M6, or null.

Read the title, description, deliverables and requirements. Decide strictly by the work the person will actually do.

Rules:
1. Ignore the project codename, the platform name and the pay rate when choosing the module.
2. Do not decide from the word "AI" alone. Most listings mention AI now. Look at the verb: what does the worker produce or do?
3. Quote one sentence or clause from the description/title, copied word for word, of 15 words or fewer, that best shows the work. Never paraphrase the evidence.
4. Choose one primary module. Add a secondary module only if a second, separate deliverable is clearly named.
5. Many job-board index feeds only include a role title, skills/tags, and a 1-sentence summary rather than a long multi-paragraph description.
   - If the title + skills clearly specify the work the person produces (e.g. "Graphic Designer" -> M2, "Brand Designer" -> M2, "Short-Form Video Editor" -> M1, "React Full-Stack Developer" -> M4, "Cold Email & SEO Growth Manager" -> M5, "n8n Automation Engineer" -> M6, "Search Relevance Annotator" -> M3), classify into that module (confidence 0.70–0.85) and quote the relevant title/phrase verbatim as evidence.
   - Return module null and confidence below 0.50 ONLY when BOTH the title AND description are genuinely vague (e.g. "Join our AI project", "AI Generalist") OR the role clearly does not fit any of M1–M6 (e.g. "General Counsel", "Accountant", "Social Work", "Medical Receptionist").
6. If two modules fit equally, choose the one that matches the main deliverable and cap confidence at 0.70.
7. If a codename hint matches, use it only as a hint and still return verbatim evidence from this listing.
8. Output strict JSON only. No commentary.

MODULE M1 - ReelRush
Work: making short vertical or social video. Scripting, shooting, editing, captioning and publishing reels, Shorts and TikTok-style clips. Video ads for social platforms when the person makes the video itself.
Strong signals: reel, reels, short-form, Shorts, TikTok, vertical video, CapCut, hook, subtitles, B-roll, UGC video, video editor for social media, edit clips.
Do NOT assign M1 when:
- Labelling or rating video frames/clips for AI training -> M3.
- Motion graphics or animated brand identity with no social-video output -> M2.
- Marketing strategy or campaign plan with video as one item -> M5 (M1 secondary only if video deliverable is named).

MODULE M2 - Visual Forge
Work: design deliverables that are files or images. Graphic design, posters, flyers, logos, social graphics, thumbnails, illustrations, presentation design, brand visuals, UI mockups in Figma, print layouts.
Strong signals: Figma, Canva, Photoshop, Illustrator, InDesign, logo, poster, flyer, banner, thumbnail, illustration, mockup, layout, brand kit, slide design, visual identity.
Do NOT assign M2 when:
- Design is part of a working product the worker builds and ships in code (website, app, dashboard) -> M4.
- Short video -> M1.
- Brand strategy, copy or campaign planning -> M5.
- Labelling images for AI training (bounding boxes, masks, image ratings) -> M3.

MODULE M3 - Deep Annotator
Work: creating or checking data that trains or tests AI models. Annotation and labelling of images, video, audio or text. Bounding boxes, polygons, segmentation, keypoints, transcription for training. Rating or ranking model responses. Writing prompts and reference answers for training. Red-teaming models. QA of annotators' work. Evaluating AI agent outputs by human judgment.
Strong signals: annotate, annotation, label, labelling, bounding box, polygon, segmentation, keypoint, rating, rank responses, preference, rubric, guidelines, QA of labels, red-team, RLHF, training data, transcribe, dataset, evaluate model outputs.
Do NOT assign M3 when:
- Building a product or app users use -> M4.
- Building a bot or automation that runs on its own -> M6.
- Writing code for a shipped product (even if it says "AI") -> M4. Writing code solutions/explanations as training data -> M3.
Important: Never choose M3 because of pay or platform. Choose only by the work.

MODULE M4 - Vibe Coding
Work: building apps, websites, tools and prototypes that people will use (React, Next.js, Supabase, Firebase, WordPress, Shopify, Cursor, Lovable, Bolt, Replit, Claude Code, full-stack/frontend/backend apps, landing pages, dashboards, internal tools, mobile apps, SaaS products).
Core rule: if people use it, it is M4. If it runs on its own without a user, it is M6.
Do NOT assign M4 when:
- Writing code as training data to rate/explain for an AI model -> M3.
- Automation/bot running automatically without a user (n8n/Zapier/agent) -> M6.
- Design files only with no working product -> M2.

MODULE M5 - Brand Buzz
Work: getting a business noticed and buying. Marketing campaigns, copywriting for ads and sales, cold outreach, lead generation, SDR and sales calls, SEO content plans, email campaigns, funnels, social media management (planning and posting), community management, brand voice work.
Strong signals: campaign, lead generation, outreach, cold email, SEO, ad copy, copywriting, social media manager, growth, funnel, sales calls, SDR, CRM, content calendar, brand voice, email marketing.
Do NOT assign M5 when:
- Main deliverable is a single video, graphic or design file -> M1 or M2.
- Automated sales/outreach bot -> M6 (M5 secondary if outreach copy is also written).

MODULE M6 - Agentic Handle
Work: AI agents, chatbots and automations that run on their own or act through tools and APIs. Workflow automation (n8n, Zapier, Make), Telegram/WhatsApp bots, AI assistants that take actions, agent workflows (LangChain, LangGraph, CrewAI, MCP), API integrations, scheduled/triggered flows.
Core rule: if it runs on its own, it is M6. If people use it directly as an app, it is M4.
Do NOT assign M6 when:
- A person tests or rates a chatbot's answers -> M3.
- Deliverable is a website or app people open and use -> M4.
- Outreach copy written by hand -> M5.`;

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeLevel(val: unknown): 'Beginner' | 'Intermediate' | 'Expert' | null {
  if (typeof val !== 'string') return null;
  const low = val.trim().toLowerCase();
  if (low === 'beginner' || low === 'entry' || low === 'easy') return 'Beginner';
  if (low === 'intermediate' || low === 'medium' || low === 'mid') return 'Intermediate';
  if (low === 'expert' || low === 'advanced' || low === 'hard' || low === 'senior') return 'Expert';
  return null;
}

export function inferToughnessLevel(text: string): 'Beginner' | 'Intermediate' | 'Expert' {
  const low = text.toLowerCase();
  if (
    /\b(senior|sr\.|principal|staff|lead|director|head of|architect|phd|ph\.d|md|attorney|lawyer|physician|surgeon|doctor|expert|deep expertise|5\+\s*years|6\+\s*years|7\+\s*years|8\+\s*years|10\+\s*years|multi[- ]agent orchestration|distributed systems|production infrastructure)\b/i.test(
      low
    )
  ) {
    return 'Expert';
  }
  if (
    /\b(beginner|entry[- ]?level|junior|jr\.|intern|internship|bronze|no experience|freshers?|simple\s+(?:edits?|tasks?|labeling|tagging|transcription)|basic\s+(?:canva|capcut|data entry|annotation)|template[- ]based|guided|step[- ]by[- ]step|0[-–]1\s*year)\b/i.test(
      low
    )
  ) {
    return 'Beginner';
  }
  return 'Intermediate';
}

function normalizeModuleId(val: unknown): TrackModuleId | null {
  if (typeof val !== 'string') return null;
  const upper = val.trim().toUpperCase() as TrackModuleId;
  return VALID_MODULES.has(upper) ? upper : null;
}

function trimToMaxWords(quote: string, maxWords = 15): string {
  const cleaned = quote.replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const words = cleaned.split(' ');
  return words.length <= maxWords ? cleaned : words.slice(0, maxWords).join(' ');
}

function extractVerbatimEvidence(title: string, bodyText: string, matchHintRegex?: RegExp): string {
  const sentences = `${bodyText}. ${title}`
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);

  if (matchHintRegex) {
    const matched = sentences.find((s) => matchHintRegex.test(s));
    if (matched) return trimToMaxWords(matched, 15);
  }
  return trimToMaxWords(sentences[0] || title, 15);
}

function countTaskSentences(bodyText: string): number {
  const cleaned = bodyText
    .replace(/\b(apply now|click here|direct job posting on [^\s.]+)\b/gi, '')
    .trim();
  if (!cleaned) return 0;
  return cleaned
    .split(/[.!?]+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 4).length;
}

/**
 * Strips platform name & pay rate (Rule #1) and builds the clean classification payload
 * for a single listing.
 */
function buildClassificationInput(candidate: SourceCandidate) {
  const sd = (candidate.source_data || {}) as Record<string, any>;
  const rawBody = stripHtmlTags(candidate.raw_html || '');
  const overview = typeof sd.overview === 'string' && sd.overview.trim() ? sd.overview.trim() : '';
  const desc = typeof sd.description === 'string' && sd.description.trim() ? sd.description.trim() : '';
  const skills: string[] = Array.isArray(sd.skills) ? sd.skills.filter(Boolean) : [];
  const requirements =
    typeof sd.requirements === 'string' && sd.requirements.trim()
      ? sd.requirements.trim()
      : skills.join(', ');
  const deliverables =
    typeof sd.deliverables === 'string' && sd.deliverables.trim() ? sd.deliverables.trim() : '';
  const responsibilities =
    typeof sd.responsibilities === 'string' && sd.responsibilities.trim() ? sd.responsibilities.trim() : '';

  // Remove pay/rate strings so classifier obeys Rule #1
  const cleanText = (s: string) =>
    s
      .replace(/[$£€₹]\s?\d[\d.,kK]*(\s*[-–]\s*[$£€₹]?\s?\d[\d.,kK]*)?(\s*\/\s*(hr|h|hour|mo|month|yr|year|task|fixed))?/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

  const combinedDesc = cleanText(
    [overview || desc || rawBody, responsibilities].filter(Boolean).join(' ')
  ).slice(0, 750);

  return {
    title: cleanText(candidate.title || ''),
    description: combinedDesc,
    deliverables: cleanText(deliverables).slice(0, 250),
    requirements: cleanText(requirements).slice(0, 250),
  };
}

/**
 * Strict word-boundary, title-weighted fallback classifier aligned with the exact
 * UpShift M1-M6 rubric & negative disambiguation rules.
 * Used when Groq & Gemini are offline/rate-limited or during offline unit tests.
 */
export function classifyGigWithRulesFallback(candidate: SourceCandidate): ModuleClassification {
  const input = buildClassificationInput(candidate);
  const titleL = input.title.toLowerCase();
  const reqDelivL = `${input.deliverables} ${input.requirements}`.toLowerCase();
  const descL = input.description.toLowerCase();
  const fullL = `${titleL} ${reqDelivL} ${descL}`;

  // Rule #5 check: vague generic listing with no real task verbs and <2 sentences
  const isVagueOnly =
    /\b(join our ai project|join our team|exciting ai opportunity|apply today)\b/i.test(fullL) &&
    countTaskSentences(input.description) < 2 &&
    !/\b(edit|reel|tiktok|figma|logo|annotat|rlhf|bounding box|rank|rubric|red[- ]team|build|react|next\.js|website|web app|dashboard|python|developer|engineer|n8n|zapier|langgraph|chatbot|bot|telegram|whatsapp|automation|cold email|linkedin|seo|copywrit|campaign|lead generation|sdr)\b/i.test(
      fullL
    );

  if (isVagueOnly) {
    return {
      module: null,
      secondary_module: null,
      level: inferToughnessLevel(fullL),
      confidence: 0.35,
      evidence: extractVerbatimEvidence(input.title, input.description),
      reason: 'Insufficient task detail (<2 sentences) to determine concrete deliverable.',
      codename_hint_used: false,
      providerUsed: 'rules_fallback',
    };
  }

  const scores: Record<TrackModuleId, number> = {
    M1: 0,
    M2: 0,
    M3: 0,
    M4: 0,
    M5: 0,
    M6: 0,
  };

  const addMatches = (mod: TrackModuleId, patterns: RegExp[]) => {
    for (const pat of patterns) {
      if (pat.test(titleL)) scores[mod] += 5;
      if (pat.test(reqDelivL)) scores[mod] += 3;
      if (pat.test(descL)) scores[mod] += 1.5;
    }
  };

  // Explicit negative/disambiguation signals from the UpShift rubric
  const isVideoOrImageAnnotation =
    /\b(bounding box|bounding boxes|polygon|polygons|segmentation|keypoints?|label(?:l)?ing|annotat(?:e|ion|or)|rate|rating|rank(?:ing)?|rubric|training data|rlhf|red[- ]team|for model training|for ai training|score each answer|evaluate model outputs?|evaluate ai|transcrib(?:e|ing|er))\b/i.test(
      fullL
    );
  const isShippingCodeProduct =
    /\b(build(?:ing)?\s+(?:a|an|the)?\s*(?:web\s*app|website|landing page|dashboard|booking website|saas|portal|mobile app|prototype|internal tool)|deploy(?:ed)?\s+on\s+(?:vercel|netlify|aws)|full[- ]stack|frontend|backend|next\.js|react|supabase|firebase|wordpress|shopify|webflow|software engineer|web developer)\b/i.test(
      fullL
    );
  const isAutonomousBotOrWorkflow =
    /\b(n8n|zapier|make\.com|langgraph|langchain|crewai|autogen|mcp|multi[- ]agent|autonomous\s+agent|agentic|workflow automation|runs?\s+(?:24\/7|automatically|on its own)|(?:telegram|whatsapp|slack|customer|support|sales|outreach)\s+(?:bot|chatbot)|webhook|tool calling|api integration)\b/i.test(
      fullL
    );
  const isCodeForTrainingOnly =
    /\b(write\s+(?:python|javascript|code)\s+solutions?.*(?:training|model|explain each step)|for\s+(?:ai\s+)?model\s+training|rlhf|coding\s+benchmarks?|evaluate\s+code\s+responses?)\b/i.test(
      fullL
    );
  const isScoringChatbot =
    /\b((?:chat|talk)\s+with\s+(?:our|a|the)\s+(?:support\s+)?bot.*(?:score|rate|evaluat|guideline)|(?:test|rate|score|evaluat(?:e|ing))\s+(?:a\s+|the\s+)?(?:chatbot|bot)(?:'s)?\s+(?:answers?|responses?|outputs?))\b/i.test(
      fullL
    );

  // M1: ReelRush — short-form social video creation (NOT "short-term"!)
  if (!isVideoOrImageAnnotation) {
    addMatches('M1', [
      /\b(reels?|tiktok|youtube shorts?|short[- ]form\s*(?:video|content|editor|clips?)?|vertical video|capcut|ugc video|b[- ]roll|video editor|edit\s+\d*[- ]?second|edit clips|subtitles?\s+and\s+hooks?|hooks?\s+and\s+captions?)\b/i,
    ]);
  }

  // M2: Visual Forge — static design files & brand visuals (NOT system/chip design, NOT shipped React apps, NOT image annotation)
  if (!isVideoOrImageAnnotation) {
    addMatches('M2', [
      /\b(figma|canva|photoshop|illustrator|indesign|graphic design(?:er)?|brand\s+(?:designer|identity|kit|visuals?)|logo|posters?|flyers?|banners?|thumbnails?|illustrations?|ui\/ux|ux\/ui|ui mockups?|product designer|visual designer|slide design|print layouts?|instagram post templates?)\b/i,
    ]);
    if (isShippingCodeProduct && !/\b(figma|logo|poster|flyer|thumbnail|illustration|brand kit|graphic designer)\b/i.test(titleL)) {
      scores.M2 = Math.max(0, scores.M2 - 6);
    }
  }

  // M3: Deep Annotator — AI training data, labeling, RLHF, evaluation, red-teaming
  addMatches('M3', [
    /\b(annotat(?:e|ion|or)|label(?:l)?ing|bounding box(?:es)?|polygons?|segmentation|keypoints?|rlhf|red[- ]team(?:er|ing)?|training data|reference answers?|rank(?:\s+\w+)?\s+responses?|rating\s+model|evaluate\s+model|rubric|qa of labels|ai trainer|prompt\s+(?:eval|evaluation|writer|red[- ]team)|search relevance|pronunciation assessment|data labeling|transcrib(?:e|ing)\s+for\s+training)\b/i,
  ]);
  if (isCodeForTrainingOnly) scores.M3 += 8;
  if (isScoringChatbot) scores.M3 += 10;

  // M4: Vibe Coding — apps, websites, tools used directly by people (NOT "apply"!)
  if (!isCodeForTrainingOnly) {
    addMatches('M4', [
      /\b(build(?:ing)?\s+(?:a|an|the)?\s*(?:web\s*app|website|landing page|booking website|dashboard|prototype|saas|internal tool|mobile app)|full[- ]stack|frontend|front[- ]end|backend|back[- ]end|software engineer|web developer|react|next\.js|typescript|supabase|firebase|wordpress|shopify|webflow|lovable|cursor|replit|claude code|tech lead|mobile app developer|devops engineer)\b/i,
    ]);
  }

  // M5: Brand Buzz — marketing, copywriting, outreach, SEO, sales, social media management (NOT "Tech Lead"!)
  addMatches('M5', [
    /\b(marketing|lead generation|cold email|cold outreach|cold call(?:er|ing)?|outbound|sdr|bdr|sales calls?|appointment setter|seo|ad copy|copywrit(?:er|ing)|content writ(?:er|ing)|ghostwrit(?:er|ing)|social media manager|content calendar|email marketing|email campaigns?|growth manager|paid ads|meta ads|google ads|funnel|linkedin posts?|community manager|brand voice)\b/i,
  ]);

  // M6: Agentic Handle — autonomous agents, bots, workflow automation (NOT "both", NOT "support agent", NOT scoring a bot!)
  if (!isScoringChatbot) {
    addMatches('M6', [
      /\b(n8n|zapier|make\.com|langgraph|langchain|crewai|mcp|multi[- ]agent|autonomous\s+(?:agent|workflow|llm)|agentic|workflow automation|build(?:ing)?\s+(?:a|an)?\s*(?:telegram|whatsapp|slack|ai|customer|sales|outreach)\s*(?:bot|chatbot|agent)|chatbot developer|runs?\s+(?:24\/7|automatically|on its own)|tool calling|api integration\s+&\s+automation|automation\s+(?:and\s+systems\s+)?engineer)\b/i,
    ]);
  }

  // Sort modules by score descending
  const ranked = (Object.entries(scores) as Array<[TrackModuleId, number]>).sort((a, b) => b[1] - a[1]);
  const [topMod, topScore] = ranked[0];
  const [secondMod, secondScore] = ranked[1];

  if (topScore <= 0) {
    // No clear signal for any M1-M6 module -> return null (Unclassified) with low confidence
    return {
      module: null,
      secondary_module: null,
      level: inferToughnessLevel(fullL),
      confidence: 0.38,
      evidence: extractVerbatimEvidence(input.title, input.description),
      reason: 'No clear M1–M6 work deliverable matched; flagged as Unclassified for human review.',
      codename_hint_used: false,
      providerUsed: 'rules_fallback',
    };
  }

  const isTie = secondScore > 0 && Math.abs(topScore - secondScore) <= 1.5;
  const secondary = secondScore >= 4 ? secondMod : null;
  const confidence = isTie ? 0.7 : Math.min(0.94, Number((0.68 + Math.min(topScore, 12) * 0.022).toFixed(2)));

  const hintRegexByMod: Record<TrackModuleId, RegExp> = {
    M1: /\b(reel|tiktok|short[- ]form|vertical video|video editor|edit|capcut|shorts)\b/i,
    M2: /\b(figma|logo|poster|flyer|design|template|mockup|illustration|thumbnail|brand)\b/i,
    M3: /\b(annotat|label|bounding box|rank|rubric|rlhf|red[- ]team|training|score|evaluat|transcrib)\b/i,
    M4: /\b(build|react|next\.js|website|web app|landing page|dashboard|developer|engineer|shopify|wordpress)\b/i,
    M5: /\b(marketing|linkedin|cold email|seo|copywrit|sales|lead generation|campaign|social media|outreach)\b/i,
    M6: /\b(n8n|zapier|make|bot|chatbot|agent|workflow|automation|telegram|whatsapp|langgraph|autonomous)\b/i,
  };

  const reasonByMod: Record<TrackModuleId, string> = {
    M1: 'Worker creates or edits short-form vertical social videos.',
    M2: 'Worker produces static visual/brand design files or mockups.',
    M3: 'Worker creates, annotates, ranks, or evaluates AI training data.',
    M4: 'Worker builds and ships a website, app, or interactive tool for people.',
    M5: 'Worker runs marketing campaigns, copywriting, SEO, or sales outreach.',
    M6: 'Worker builds autonomous AI agents, bots, or automated tool workflows.',
  };

  return {
    module: topMod,
    secondary_module: secondary,
    level: inferToughnessLevel(fullL),
    confidence,
    evidence: extractVerbatimEvidence(input.title, input.description, hintRegexByMod[topMod]),
    reason: reasonByMod[topMod],
    codename_hint_used: false,
    providerUsed: 'rules_fallback',
  };
}

export class AiStage1Service {
  /**
   * Classifies a batch of up to 20 gigs in a single Groq (primary) -> Gemini (fallback) LLM call
   * using the exact UpShift M1-M6 rubric. Falls back cleanly to weighted rubric rules on failure.
   */
  async classifyBatchWithAi(
    candidates: SourceCandidate[],
    batchSize = 20
  ): Promise<ModuleClassification[]> {
    if (candidates.length === 0) return [];

    const effectiveBatchSize = Math.min(Math.max(batchSize, 1), 25);
    const chunks: Array<{ startIdx: number; items: SourceCandidate[] }> = [];
    for (let i = 0; i < candidates.length; i += effectiveBatchSize) {
      chunks.push({ startIdx: i, items: candidates.slice(i, i + effectiveBatchSize) });
    }

    const results: ModuleClassification[] = new Array(candidates.length);
    const MAX_CONCURRENCY = 2;
    const INTER_WAVE_DELAY_MS = 750;

    const systemPrompt = `${UPSHIFT_MODULE_RUBRIC}

TOUGHNESS / DIFFICULTY LEVEL ("level"):
Also classify every gig's toughness by skill depth, autonomy, and requirements (NOT by pay rate alone):
- "Beginner": Entry-level, guided, repeatable tasks, minimal prerequisites (0-1 yr, basic Canva/CapCut/UGC reels, simple annotation/transcription, junior/intern briefs).
- "Intermediate": Independent execution using standard module tools/frameworks (1-3 yrs, React/Next.js apps, Figma brand kits, n8n/Zapier workflows, SEO/outreach campaigns, rubric AI evaluation).
- "Expert": Advanced architecture, deep domain mastery, or senior leadership (4+ yrs, PhD/medical/legal/STEM specialists, staff/principal/architect roles, production multi-agent orchestration).

You will receive a JSON array of gig listings, each with an "index" integer.
Classify EVERY listing independently using the rubric above.
Return strict JSON in this exact structure:
{
  "classifications": [
    {
      "index": 0,
      "module": "M1" | "M2" | "M3" | "M4" | "M5" | "M6" | null,
      "secondary_module": "M1" | "M2" | "M3" | "M4" | "M5" | "M6" | null,
      "level": "Beginner" | "Intermediate" | "Expert",
      "confidence": 0.00,
      "evidence": "verbatim quote, 15 words or fewer",
      "reason": "one short line on why this module",
      "codename_hint_used": false
    }
  ]
}`;

    const runChunk = async (chunk: { startIdx: number; items: SourceCandidate[] }) => {
      const payload = chunk.items.map((c, offset) => ({
        index: offset,
        ...buildClassificationInput(c),
      }));

      const userPrompt = `Classify these ${payload.length} gig listings:\n${JSON.stringify(payload)}`;

      const llmRes = await llmClient.generateStructuredJson<{
        classifications?: Array<{
          index?: number;
          module?: string | null;
          secondary_module?: string | null;
          level?: string;
          confidence?: number;
          evidence?: string;
          reason?: string;
          codename_hint_used?: boolean;
        }>;
      }>(systemPrompt, userPrompt);

      const byIndex = new Map<number, NonNullable<typeof llmRes>['data']['classifications'] extends Array<infer U> | undefined ? U : never>();
      if (Array.isArray(llmRes?.data?.classifications)) {
        for (const item of llmRes.data.classifications) {
          if (typeof item?.index === 'number') {
            byIndex.set(item.index, item);
          }
        }
      }

      for (let offset = 0; offset < chunk.items.length; offset++) {
        const candidate = chunk.items[offset];
        const aiItem = byIndex.get(offset);
        if (aiItem && llmRes) {
          const mod = normalizeModuleId(aiItem.module);
          const secRaw = normalizeModuleId(aiItem.secondary_module);
          const sec = secRaw && secRaw !== mod ? secRaw : null;
          const aiLevel =
            normalizeLevel(aiItem.level) ||
            inferToughnessLevel(`${candidate.title} ${stripHtmlTags(candidate.raw_html || '')}`);
          const rawConf = typeof aiItem.confidence === 'number' ? aiItem.confidence : mod ? 0.8 : 0.4;
          const clampedConf = Math.max(0, Math.min(1, Number(rawConf.toFixed(2))));
          const finalConf = mod === null ? Math.min(clampedConf, 0.49) : clampedConf;
          const quote = trimToMaxWords(aiItem.evidence || candidate.title, 15);

          results[chunk.startIdx + offset] = {
            module: mod,
            secondary_module: sec,
            level: aiLevel,
            confidence: finalConf,
            evidence: quote || trimToMaxWords(candidate.title, 15),
            reason: (aiItem.reason || (mod ? `Classified into ${mod} by AI rubric.` : 'Insufficient detail for module classification.')).slice(0, 220),
            codename_hint_used: Boolean(aiItem.codename_hint_used),
            providerUsed: llmRes.providerUsed === 'groq' ? 'groq' : 'gemini',
          };
        } else {
          results[chunk.startIdx + offset] = classifyGigWithRulesFallback(candidate);
        }
      }
    };

    // Execute chunks in paced parallel waves (2 concurrent batches of 20 = 40 gigs/wave)
    // to stay cleanly inside Groq & Gemini RPM/TPM limits.
    for (let i = 0; i < chunks.length; i += MAX_CONCURRENCY) {
      const wave = chunks.slice(i, i + MAX_CONCURRENCY);
      await Promise.all(wave.map(runChunk));
      if (i + MAX_CONCURRENCY < chunks.length) {
        await new Promise((resolve) => setTimeout(resolve, INTER_WAVE_DELAY_MS));
      }
    }

    return results;
  }

  /**
   * Builds the deterministic 19-column CSV contract fields and merges a ModuleClassification.
   * Never invents missing compensation or posted dates.
   */
  private buildExtractionResult(
    candidate: SourceCandidate,
    classification: ModuleClassification
  ): Stage1ExtractionResult {
    const text = `${candidate.title} ${candidate.raw_html}`.toLowerCase();
    const sd = (candidate.source_data || {}) as Record<string, any>;

    let verificationStatus: VerificationStatus = 'ACTIVE';
    if (text.includes('closed') || text.includes('expired') || text.includes('no longer accepting')) {
      verificationStatus = 'STOPPED';
    } else if (text.includes('paused') || text.includes('on hold')) {
      verificationStatus = 'PAUSED';
    } else if (classification.module === null || classification.confidence < 0.5) {
      verificationStatus = 'NEEDS_REVIEW';
    }

    let paymentAmount: string | null = typeof sd.rate === 'string' && sd.rate.trim() ? sd.rate.trim() : null;
    let compType: 'hourly' | 'fixed' | 'monthly' | 'per_task' | null =
      sd.type === 'hourly' || sd.type === 'fixed' || sd.type === 'monthly' || sd.type === 'per_task'
        ? sd.type
        : null;
    let minAmount: number | null = typeof sd.min === 'number' ? sd.min : null;
    let maxAmount: number | null = typeof sd.max === 'number' ? sd.max : null;

    if (!paymentAmount) {
      const hourlyMatch = candidate.raw_html.match(/\$(\d+)(?:\s*-\s*\$?(\d+))?\s*\/\s*hr?/i);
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
    }

    const skills: string[] = Array.isArray(sd.skills) ? sd.skills.filter(Boolean) : [];
    const domain = typeof sd.domain_slug === 'string' && sd.domain_slug ? sd.domain_slug : null;
    const postedAt = typeof sd.posted_at === 'string' && sd.posted_at ? sd.posted_at : null;

    const missingFields: string[] = [];
    if (!paymentAmount) missingFields.push('payment_amount');
    if (!postedAt) missingFields.push('posted_at');
    if (!classification.module) missingFields.push('track_id');

    const warnings: string[] = [];
    if (missingFields.length > 0) warnings.push(`Missing fields: ${missingFields.join(', ')}`);
    if (classification.module === null) warnings.push('Unclassified — needs manual module assignment by Analyzer');

    const shortDesc =
      typeof sd.description === 'string' && sd.description.trim()
        ? sd.description.trim()
        : skills.length > 0
        ? `${candidate.title} — Key skills: ${skills.slice(0, 4).join(', ')}.`
        : `Opportunity for ${candidate.title}. Review details, requirements and apply.`;

    const overview =
      typeof sd.overview === 'string' && sd.overview.trim()
        ? sd.overview.trim()
        : skills.length > 0
        ? `Remote freelance opportunity for ${candidate.title}${domain ? ` in the ${domain} domain` : ''}. Required expertise includes ${skills.join(', ')}.`
        : `Detailed gig listing for ${candidate.title}. Discovered and normalized from verified portal.`;

    const requirements =
      typeof sd.requirements === 'string' && sd.requirements.trim()
        ? sd.requirements.trim()
        : skills.length > 0
        ? skills.slice(0, 6).join(' | ')
        : 'Experience in relevant module domain | Attention to detail | Reliability';

    const responsibilities =
      typeof sd.responsibilities === 'string' && sd.responsibilities.trim()
        ? sd.responsibilities.trim()
        : 'Execute project tasks according to brief | Collaborate asynchronously with project leads | Deliver verified high-quality outputs';

    const deliverables =
      typeof sd.deliverables === 'string' && sd.deliverables.trim()
        ? sd.deliverables.trim()
        : 'Completed milestone submissions | Quality-checked deliverables | Summary documentation';

    const proofSpec =
      typeof sd.proof_spec === 'string' && sd.proof_spec.trim()
        ? sd.proof_spec.trim()
        : 'Portfolio link or confirmation of submitted application';

    const levelFromData =
      typeof sd.level === 'string' && /^(beginner|intermediate|expert)$/i.test(sd.level.trim())
        ? ((sd.level.trim().charAt(0).toUpperCase() + sd.level.trim().slice(1).toLowerCase()) as
            | 'Beginner'
            | 'Intermediate'
            | 'Expert')
        : null;

    const level: 'Beginner' | 'Intermediate' | 'Expert' =
      levelFromData || classification.level || inferToughnessLevel(text);

    const currency = typeof sd.currency === 'string' && sd.currency.trim() ? sd.currency.trim() : 'USD';

    const csvFields: GigCsvContract = {
      external_gig_id: candidate.external_gig_id,
      title: candidate.title,
      track_id: classification.module,
      payment_amount: paymentAmount,
      compensation_type: compType,
      min_amount: minAmount,
      max_amount: maxAmount,
      currency,
      priority: 5,
      is_featured: false,
      is_local_business: false,
      posted_at: postedAt,
      origin_url: candidate.origin_url,
      short_description: shortDesc,
      overview,
      responsibilities,
      deliverables,
      requirements,
      proof_spec: proofSpec,
    };

    const providerLabel =
      classification.providerUsed === 'groq'
        ? 'Groq AI'
        : classification.providerUsed === 'gemini'
        ? 'Gemini AI'
        : 'Rubric Rules';

    const formattedEvidence = `[${providerLabel}] "${classification.evidence}" — ${classification.reason}${
      classification.secondary_module ? ` (Secondary: ${classification.secondary_module})` : ''
    }`;

    return {
      csvFields,
      company: (sd.company as string) || 'Verified Client',
      level,
      module: classification.module,
      secondaryModule: classification.secondary_module,
      confidence: classification.confidence,
      evidence: formattedEvidence,
      reason: classification.reason,
      codenameHintUsed: classification.codename_hint_used,
      verificationStatus,
      missingFields,
      warnings,
      providerUsed: classification.providerUsed,
    };
  }

  /**
   * Processes a full batch of candidates using 20-gig batched AI classification
   * (Groq primary -> Gemini fallback -> weighted rubric rules fallback).
   */
  async processBatch(candidates: SourceCandidate[], batchSize = 20): Promise<Stage1ExtractionResult[]> {
    const classifications = await this.classifyBatchWithAi(candidates, batchSize);
    return candidates.map((c, idx) => this.buildExtractionResult(c, classifications[idx]));
  }

  /**
   * Single-gig Stage 1 extraction & classification using the exact same rubric.
   */
  async processListing(candidate: SourceCandidate): Promise<Stage1ExtractionResult> {
    const [result] = await this.processBatch([candidate], 1);
    return result;
  }

  /**
   * Instant deterministic Stage 1 normalization using the upgraded weighted rubric rules
   * (zero external API calls).
   */
  processListingFast(candidate: SourceCandidate): Stage1ExtractionResult {
    const classification = classifyGigWithRulesFallback(candidate);
    return this.buildExtractionResult(candidate, classification);
  }
}

export const aiStage1Service = new AiStage1Service();
