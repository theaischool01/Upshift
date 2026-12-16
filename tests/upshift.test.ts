// ============================================================================
// UPSHIFT PLATFORM: End-to-End Acceptance & Workflow Test Suite
// ============================================================================

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { sourceRegistry } from '../src/services/sources';
import { BaseSourceAdapter, FetchResult } from '../src/services/sources/base';
import { evaluateSourceHealth, detectSecurityBlock } from '../src/services/sources/health';
import { checkAutoCloseEligibility, findMissingActiveGigs } from '../src/services/sources/auto_close';
import { detectGigChanges } from '../src/services/sources/change_detector';
import { normalizeGoogleSheetCsvUrl, parseSheetCsvToCandidates } from '../src/services/sources/google_sheets';
import { aiStage1Service, classifyGigWithRulesFallback } from '../src/services/ai/stage1';
import { evaluateGigSnapshotRules } from '../src/services/ai/gig_health';
import { prePublishService } from '../src/services/publishing';
import { exportGigsTo19ColumnCsv, parse19ColumnCsv, EXACT_19_COLUMNS } from '../src/lib/csv';
import { appStore, SAMPLE_TEST_GIGS, SAMPLE_AI_RUNS, SAMPLE_REFERRALS, INITIAL_SOURCES } from '../src/lib/store';

const INITIAL_GIGS = SAMPLE_TEST_GIGS;
appStore.seedSampleGigs(SAMPLE_TEST_GIGS, SAMPLE_AI_RUNS, SAMPLE_REFERRALS);

describe('1. Seventeen External Sources Tests (16 Live Marketplaces + Google Sheets / CSV)', () => {
  const EXPECTED_SLUGS = [
    'aligner',
    'arcdev',
    'braintrust',
    'dribbble',
    'freelancer',
    'google_sheets',
    'internshala',
    'mercor',
    'micro1',
    'oneforma',
    'peopleperhour',
    'problogger',
    'remoteok',
    'trainplex',
    'turing',
    'wellfound',
    'weworkremotely',
  ];

  it('Configures all 17 sources in store', () => {
    const sources = appStore.getSources();
    assert.strictEqual(sources.length, 17);
    const slugs = sources.map(s => s.slug).sort();
    assert.deepStrictEqual(slugs, EXPECTED_SLUGS);
  });

  it('Adapters exist for all 17 sources', () => {
    const adapters = sourceRegistry.getAllAdapters();
    assert.strictEqual(adapters.length, 17);
    for (const slug of EXPECTED_SLUGS) {
      assert.ok(sourceRegistry.getAdapter(slug), `Adapter for ${slug} must exist`);
    }
  });

  it('Converts Google Sheets share URLs to CSV export URLs and parses flexible CSV rows', () => {
    const csvUrl = normalizeGoogleSheetCsvUrl('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit?usp=sharing#gid=12345');
    assert.strictEqual(csvUrl, 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/export?format=csv&gid=12345');

    const sampleCsv = [
      'Title,URL,Pay,Company,Module,Description',
      '"AI Safety Reviewer","https://example.com/gigs/101","$45 / hr","Partner Lab","M3","Review AI outputs, grade safety"',
      '"Missing URL Row","","$30 / hr","Skip Co","M4","Should be skipped"',
    ].join('\n');

    const parsed = parseSheetCsvToCandidates(sampleCsv);
    assert.strictEqual(parsed.candidates.length, 1);
    assert.strictEqual(parsed.skippedRows, 1);
    assert.strictEqual(parsed.candidates[0].title, 'AI Safety Reviewer');
    assert.strictEqual(parsed.candidates[0].origin_url, 'https://example.com/gigs/101');
    assert.strictEqual(parsed.candidates[0].source_data?.module, 'M3');
  });

  it('Disabled sources are not fetched during discovery', async () => {
    const sources = appStore.getSources();
    const disabledSources = sources.map(s => ({ ...s, enabled: false }));
    const result = await sourceRegistry.runMultiSourceDiscovery(disabledSources);
    assert.strictEqual(result.totalFetched, 0);
    assert.strictEqual(result.results.length, 0);
  });

  it('One source failure does not stop the remaining sources', async () => {
    const mockAdapter = new (class extends BaseSourceAdapter {
      readonly slug = 'mock_healthy_source';
      readonly name = 'Mock Healthy Source';
      readonly defaultBaseUrl = 'https://example.com/jobs';
      async fetchListings(source: any): Promise<FetchResult> {
        return {
          source_id: source.id,
          success: true,
          candidates: [
            {
              external_gig_id: 'MOCK-1',
              title: 'Mock AI Evaluator Gig',
              origin_url: 'https://example.com/jobs/1',
              raw_html: '<p>Mock gig</p>',
            },
          ],
          records_fetched: 1,
          timestamp: new Date().toISOString(),
          layer_used: 'api',
          http_status: 200,
          duration_ms: 15,
        };
      }
      async checkHealth() {
        return { healthy: true, message: 'OK', responseTimeMs: 10 };
      }
      async recheckOpportunity() {
        return { reachable: true, isOpen: true, evidenceText: 'OK', statusCode: 200 };
      }
    })();

    sourceRegistry.register(mockAdapter);

    const sources = appStore.getSources();
    const mixedSources = [
      { ...sources[0], slug: 'mock_healthy_source', name: 'Mock Source A' },
      { ...sources[1], slug: 'invalid_source', name: 'Faulty Source' },
      { ...sources[2], slug: 'mock_healthy_source', name: 'Mock Source B' },
    ];
    const { results, failures, totalFetched } = await sourceRegistry.runMultiSourceDiscovery(mixedSources as any);
    assert.strictEqual(results.length, 2, 'Remaining 2 valid sources must succeed');
    assert.strictEqual(totalFetched, 2);
    assert.strictEqual(failures.length, 1, 'Faulty source should be isolated into failures');
    assert.strictEqual(failures[0].sourceName, 'Faulty Source');
  });

  it('Detects anti-bot blocks, silent-0 drops, >80% volume drops, Puppeteer fallback, and schema drift', () => {
    const baseSource = {
      ...appStore.getSources()[0],
      settings_json: {
        health: {
          baseline_records: 300,
          consecutive_failures: 0,
        },
      },
    };

    // 1. Security block detection (HTTP 403 & Cloudflare challenge)
    assert.strictEqual(detectSecurityBlock(403, 'Forbidden').code, 'BLOCKED_HTTP_403_429');
    assert.strictEqual(
      detectSecurityBlock(200, '<html><title>Just a moment...</title>cf-turnstile</html>').code,
      'BLOCKED_CAPTCHA_OR_LOGIN'
    );

    const blockedHealth = evaluateSourceHealth(baseSource, {
      source_id: baseSource.id,
      success: false,
      candidates: [],
      records_fetched: 0,
      error: 'Micro1 portal HTTP 403',
      timestamp: new Date().toISOString(),
      layer_used: 'none',
      http_status: 403,
      blocked_reason: 'HTTP 403 Forbidden (blocked by WAF / Cloudflare)',
      duration_ms: 420,
    });
    assert.strictEqual(blockedHealth.status, 'unavailable');
    assert.strictEqual(blockedHealth.anomaly_code, 'BLOCKED_CAPTCHA_OR_LOGIN');
    assert.strictEqual(blockedHealth.consecutive_failures, 1);

    // 2. Silent 0 gigs (HTTP 200 but layout changed)
    const zeroHealth = evaluateSourceHealth(baseSource, {
      source_id: baseSource.id,
      success: true,
      candidates: [],
      records_fetched: 0,
      timestamp: new Date().toISOString(),
      layer_used: 'api',
      http_status: 200,
      duration_ms: 350,
    });
    assert.strictEqual(zeroHealth.status, 'unavailable');
    assert.strictEqual(zeroHealth.anomaly_code, 'ZERO_RESULTS');

    // 3. Sudden >80% volume drop (300 -> 15)
    const sample15 = Array.from({ length: 15 }, (_, i) => ({
      external_gig_id: `MIC-${i}`,
      title: `Real Specialist Role #${i}`,
      origin_url: `https://jobs.micro1.ai/post/uuid-${i}`,
      raw_html: '<p>Gig</p>',
    }));
    const dropHealth = evaluateSourceHealth(baseSource, {
      source_id: baseSource.id,
      success: true,
      candidates: sample15,
      records_fetched: 15,
      timestamp: new Date().toISOString(),
      layer_used: 'api',
      http_status: 200,
      duration_ms: 500,
    });
    assert.strictEqual(dropHealth.status, 'degraded');
    assert.strictEqual(dropHealth.anomaly_code, 'VOLUME_DROP');
    assert.strictEqual(dropHealth.drop_percent, 95);

    // 4. Layer 1 -> Layer 2 Puppeteer fallback early warning
    const healthy280 = Array.from({ length: 280 }, (_, i) => ({
      external_gig_id: `MIC-${i}`,
      title: `Domain Expert #${i}`,
      origin_url: `https://jobs.micro1.ai/post/uuid-${i}`,
      raw_html: '<p>Gig</p>',
    }));
    const fallbackHealth = evaluateSourceHealth(baseSource, {
      source_id: baseSource.id,
      success: true,
      candidates: healthy280,
      records_fetched: 280,
      timestamp: new Date().toISOString(),
      layer_used: 'puppeteer',
      http_status: 200,
      api_warning: 'Micro1 portal HTTP 404',
      duration_ms: 4100,
    });
    assert.strictEqual(fallbackHealth.status, 'degraded');
    assert.strictEqual(fallbackHealth.anomaly_code, 'API_FALLBACK_TO_PUPPETEER');

    // 5. Schema drift (majority generic fallback titles)
    const drifted = Array.from({ length: 250 }, (_, i) => ({
      external_gig_id: `MIC-${i}`,
      title: 'AI Specialist Gig',
      origin_url: `https://jobs.micro1.ai/post/uuid-${i}`,
      raw_html: '<p>Gig</p>',
    }));
    const driftHealth = evaluateSourceHealth(baseSource, {
      source_id: baseSource.id,
      success: true,
      candidates: drifted,
      records_fetched: 250,
      timestamp: new Date().toISOString(),
      layer_used: 'api',
      http_status: 200,
      duration_ms: 800,
    });
    assert.strictEqual(driftHealth.status, 'degraded');
    assert.strictEqual(driftHealth.anomaly_code, 'SCHEMA_DRIFT');

    // 6. Normal healthy crawl
    const okHealth = evaluateSourceHealth(baseSource, {
      source_id: baseSource.id,
      success: true,
      candidates: healthy280,
      records_fetched: 280,
      timestamp: new Date().toISOString(),
      layer_used: 'api',
      http_status: 200,
      duration_ms: 1200,
    });
    assert.strictEqual(okHealth.status, 'healthy');
    assert.strictEqual(okHealth.anomaly_code, 'OK');
    assert.strictEqual(okHealth.consecutive_failures, 0);
  });

  it('Auto-closes missing LIVE gigs only on healthy full-board syncs and skips degraded/partial/CSV runs', () => {
    const healthyApi = {
      status: 'healthy' as const,
      log_status: 'succeeded' as const,
      anomaly_code: 'OK' as const,
      anomaly_summary: 'Healthy',
      layer_used: 'api' as const,
      records_fetched: 360,
      baseline_records: 360,
      drop_percent: 0,
      http_status: 200,
      duration_ms: 2100,
      api_warning: null,
      checked_at: new Date().toISOString(),
      consecutive_failures: 0,
    };

    // 1. Healthy full-board Micro1 API -> eligible in full_board mode
    const micElig = checkAutoCloseEligibility('micro1', healthyApi, 360);
    assert.strictEqual(micElig.eligible, true);
    assert.strictEqual(micElig.mode, 'full_board');

    // 2. Degraded Puppeteer fallback -> MUST skip (prevents false mass-closure!)
    const degradedPup = { ...healthyApi, status: 'degraded' as const, anomaly_code: 'API_FALLBACK_TO_PUPPETEER' as const, layer_used: 'puppeteer' as const };
    assert.strictEqual(checkAutoCloseEligibility('micro1', degradedPup, 12).eligible, false);

    // 3. Safety floor triggered (< 50 gigs on Micro1) -> MUST skip
    assert.strictEqual(checkAutoCloseEligibility('micro1', healthyApi, 20).eligible, false);

    // 4. Google Sheets / CSV -> MUST skip (additive batch)
    assert.strictEqual(checkAutoCloseEligibility('google_sheets', { ...healthyApi, layer_used: 'csv' }, 50).eligible, false);

    // 5. Alignerr at 480 window cap -> verify_url mode (never blindly closes older live gigs)
    const aliWindow = checkAutoCloseEligibility('aligner', healthyApi, 480);
    assert.strictEqual(aliWindow.eligible, true);
    assert.strictEqual(aliWindow.mode, 'verify_url');

    // 6. Option B: Identifies BOTH disappeared LIVE gigs AND unpublished queue gigs, while skipping already closed/archived/rejected
    const trackedGigs = [
      { id: 'g1', title: 'Still Active Gig', external_gig_id: 'MIC-11111111', origin_url: 'https://jobs.micro1.ai/post/11111111', publication_status: 'LIVE' as const, internal_status: 'PUBLISHED' as const },
      { id: 'g2', title: 'Expired Live Gig', external_gig_id: 'MIC-22222222', origin_url: 'https://jobs.micro1.ai/post/22222222', publication_status: 'LIVE' as const, internal_status: 'PUBLISHED' as const },
      { id: 'g3', title: 'Expired Queue Gig', external_gig_id: 'MIC-33333333', origin_url: 'https://jobs.micro1.ai/post/33333333', publication_status: 'UNPUBLISHED' as const, internal_status: 'ANALYZER_PENDING' as const },
      { id: 'g4', title: 'Already Closed Gig', external_gig_id: 'MIC-44444444', origin_url: 'https://jobs.micro1.ai/post/44444444', publication_status: 'RECENTLY_CLOSED' as const, internal_status: 'ARCHIVED' as const },
      { id: 'g5', title: 'Rejected Gig', external_gig_id: 'MIC-55555555', origin_url: 'https://jobs.micro1.ai/post/55555555', publication_status: 'UNPUBLISHED' as const, internal_status: 'REJECTED' as const },
    ];
    const freshBoard = [
      { external_gig_id: 'MIC-11111111', title: 'Still Active Gig', origin_url: 'https://jobs.micro1.ai/post/11111111/?utm_source=portal', raw_html: '' },
    ];
    const expired = findMissingActiveGigs(trackedGigs, freshBoard);
    assert.deepStrictEqual(expired.map(g => g.id).sort(), ['g2', 'g3']);
  });

  it('Smart change detection ignores formatting noise, auto-updates pending gigs, and flags LIVE gigs without overwriting copy', () => {
    const basePending = {
      id: 'chg-1',
      origin_url: 'https://example.com/jobs/1',
      external_gig_id: 'EX-1',
      title: 'Build React Booking App',
      payment_amount: '$50 / hr',
      compensation_type: 'hourly' as const,
      min_amount: 50,
      max_amount: 50,
      currency: 'USD',
      short_description: 'Build a responsive Next.js booking dashboard with Supabase authentication and calendar views.',
      overview: 'Build a responsive Next.js booking dashboard with Supabase authentication.',
      internal_status: 'ANALYZER_PENDING' as const,
      publication_status: 'UNPUBLISHED' as const,
      verification_status: 'ACTIVE' as const,
    };

    // 1. Formatting-only differences ($50/hr, punctuation, tiny 1-word tweak) -> ignored
    const noiseOnly = detectGigChanges(basePending, {
      title: 'build react booking app!',
      payment_amount: '$50/hr',
      compensation_type: 'hourly',
      min_amount: 50,
      max_amount: 50,
      currency: 'USD',
      short_description: 'Build a responsive Next.js booking dashboard with Supabase authentication and calendar view.',
      overview: 'Build a responsive Next.js booking dashboard with Supabase authentication.',
    });
    assert.strictEqual(noiseOnly.hasChanges, false);
    assert.strictEqual(noiseOnly.mode, 'ignore');

    // 2. Real compensation + scope change on ANALYZER_PENDING -> auto_update
    const realPendingChange = detectGigChanges(basePending, {
      title: 'Build React Booking App',
      payment_amount: '$75 / hr',
      compensation_type: 'hourly',
      min_amount: 75,
      max_amount: 75,
      currency: 'USD',
      short_description: 'Design and ship a full multi-tenant SaaS invoicing platform with Stripe webhooks and team roles.',
      overview: 'Design and ship a full multi-tenant SaaS invoicing platform.',
    });
    assert.strictEqual(realPendingChange.hasChanges, true);
    assert.strictEqual(realPendingChange.mode, 'auto_update');
    assert.ok(realPendingChange.changedFields.includes('payment_amount'));
    assert.ok(realPendingChange.changedFields.includes('short_description'));
    assert.strictEqual(realPendingChange.updatePayload.payment_amount, '$75 / hr');

    // 3. Real pay change on LIVE gig -> flag_review (never overwrites human copy)
    const liveGigChange = detectGigChanges(
      { ...basePending, internal_status: 'PUBLISHED', publication_status: 'LIVE' },
      {
        title: 'Senior React Booking App Engineer',
        payment_amount: '$80 / hr',
        compensation_type: 'hourly',
        min_amount: 80,
        max_amount: 80,
        currency: 'USD',
        short_description: basePending.short_description,
        overview: basePending.overview,
      }
    );
    assert.strictEqual(liveGigChange.hasChanges, true);
    assert.strictEqual(liveGigChange.mode, 'flag_review');
    assert.strictEqual(liveGigChange.updatePayload.verification_status, 'NEEDS_REVIEW');
    assert.strictEqual(liveGigChange.updatePayload.title, undefined);
    assert.strictEqual(liveGigChange.updatePayload.short_description, undefined);

    // 4. Critical 1-word flip check (Remote -> On-site even when <20% of words change!)
    const remoteFlip = detectGigChanges(
      {
        ...basePending,
        short_description: 'Remote role to build a responsive Next.js booking dashboard with Supabase authentication and calendar views.',
      },
      {
        title: basePending.title,
        payment_amount: basePending.payment_amount,
        compensation_type: 'hourly',
        min_amount: 50,
        max_amount: 50,
        currency: 'USD',
        short_description: 'On-site role to build a responsive Next.js booking dashboard with Supabase authentication and calendar views.',
        overview: basePending.overview,
      }
    );
    assert.strictEqual(remoteFlip.hasChanges, true);
    assert.ok(remoteFlip.changedFields.includes('critical_terms'));

    // 5. Closed gig -> always ignored
    const closedChange = detectGigChanges(
      { ...basePending, publication_status: 'RECENTLY_CLOSED', internal_status: 'ARCHIVED' },
      {
        title: 'Completely Different Title',
        payment_amount: '$99 / hr',
        compensation_type: 'hourly',
        min_amount: 99,
        max_amount: 99,
        currency: 'USD',
        short_description: 'Completely new description text with totally different scope and deliverables.',
        overview: null,
      }
    );
    assert.strictEqual(closedChange.hasChanges, false);
    assert.strictEqual(closedChange.mode, 'ignore');
  });
});

describe('2. AI Stage 1 Extraction & Classification Tests', () => {
  it('Extracts exact 19 CSV fields from raw listing', async () => {
    const result = await aiStage1Service.processListing({
      external_gig_id: 'MIC-TEST-01',
      title: 'Full-Stack Next.js Developer',
      origin_url: 'https://www.micro1.ai/jobs/full-stack-dev',
      raw_html: '<div class="job">$60 / hr</div>',
    });

    assert.strictEqual(result.csvFields.external_gig_id, 'MIC-TEST-01');
    assert.strictEqual(result.csvFields.title, 'Full-Stack Next.js Developer');
    assert.strictEqual(result.csvFields.payment_amount, '$60 / hr');
    assert.strictEqual(result.csvFields.min_amount, 60);
    assert.strictEqual(result.csvFields.currency, 'USD');
    assert.ok(result.csvFields.short_description);
    assert.ok(result.csvFields.overview);
  });

  it('Classifies autonomous agents into M6 and human interactive tools into M4', async () => {
    const m6Result = await aiStage1Service.processListing({
      external_gig_id: 'TUR-TEST-01',
      title: 'Autonomous Multi-Agent Workflow Architect',
      origin_url: 'https://turing.com/jobs/ai/agent-architect',
      raw_html: '<p>Build autonomous agent swarms and LangGraph tools.</p>',
    });
    assert.strictEqual(m6Result.module, 'M6');

    const m4Result = await aiStage1Service.processListing({
      external_gig_id: 'MIC-TEST-02',
      title: 'Frontend Next.js Web App Builder',
      origin_url: 'https://micro1.ai/jobs/frontend-app',
      raw_html: '<p>Build interactive web tools for end-users.</p>',
    });
    assert.strictEqual(m4Result.module, 'M4');
  });

  it('Leaves missing compensation blank instead of guessing', async () => {
    const result = await aiStage1Service.processListing({
      external_gig_id: 'TRN-TEST-03',
      title: 'Creative Prompt Specialist',
      origin_url: 'https://trainplex.ai/careers/prompt-specialist',
      raw_html: '<p>Compensation not disclosed.</p>',
    });
    assert.strictEqual(result.csvFields.payment_amount, null);
    assert.strictEqual(result.csvFields.min_amount, null);
    assert.strictEqual(result.csvFields.max_amount, null);
    assert.ok(result.missingFields.includes('payment_amount'));
  });

  it('Enforces exact M1-M6 UpShift rubric positive and negative disambiguation rules', () => {
    const classify = (title: string, desc: string) =>
      classifyGigWithRulesFallback({
        external_gig_id: 'TEST',
        title,
        origin_url: 'https://example.com/gig',
        raw_html: `<p>${desc}</p>`,
      });

    // M1 positive & negative
    assert.strictEqual(classify('Instagram Reels Editor', 'Edit 30-second vertical reels for a cafe Instagram, with captions and hooks.').module, 'M1');
    assert.strictEqual(classify('Video Clip Labeller', 'Draw bounding boxes around objects in 60-second clips for AI training.').module, 'M3');

    // M2 positive & negative
    assert.strictEqual(classify('Brand Graphic Designer', 'Create a logo and a set of Instagram post templates in Figma for a skincare brand.').module, 'M2');
    assert.strictEqual(classify('Frontend Landing Page', 'Build a landing page with React and deploy it on Vercel.').module, 'M4');

    // M3 positive & negative
    assert.strictEqual(classify('Response Evaluator', 'Rank four model responses for helpfulness using the attached rubric, and write a one-line reason.').module, 'M3');
    assert.strictEqual(classify('Python Coding Trainer', 'Write Python solutions to coding problems and explain each step for model training.').module, 'M3');
    assert.strictEqual(classify('Telegram Bot Builder', 'Build a Telegram bot that answers customer questions and runs 24/7.').module, 'M6');

    // M4 positive & anti-false-match ("short-term", "Tech Lead", "Apply now")
    assert.strictEqual(classify('Salon Booking App', 'Build a booking website for a salon with login and an admin dashboard, deployed on Vercel.').module, 'M4');
    assert.strictEqual(classify('Senior Tech Lead (Short-Term Contract)', 'Build a Next.js web app with Supabase. Apply now to both frontend and backend tasks.').module, 'M4');

    // M5 positive & negative
    assert.strictEqual(classify('B2B LinkedIn & Outreach', 'Write and schedule 20 LinkedIn posts a month for a B2B SaaS brand, and run a cold email sequence to founders.').module, 'M5');
    assert.strictEqual(classify('TikTok Product Reel', 'Make a 15-second product reel for TikTok with trending audio.').module, 'M1');

    // M6 positive & negative
    assert.strictEqual(classify('n8n Slack Automation', 'Set up an n8n workflow that reads new form entries, checks them with an LLM, and posts to Slack.').module, 'M6');
    assert.strictEqual(classify('Support Bot Scorer', 'Chat with our support bot for 30 minutes and score each answer against the guidelines.').module, 'M3');

    // Rule #5: vague listing with <2 sentences -> null & confidence < 0.5
    const vague = classify('Exciting AI Opportunity', 'Join our AI project today.');
    assert.strictEqual(vague.module, null);
    assert.ok(vague.confidence < 0.5);

    // Toughness / Difficulty level differentiation (Beginner vs Intermediate vs Expert)
    assert.strictEqual(
      classify('Junior CapCut Reel Editor (Entry-Level)', 'Simple edits for short vertical reels using guided templates.').level,
      'Beginner'
    );
    assert.strictEqual(
      classify('Next.js Web App Developer', 'Build a booking website for a salon with login and an admin dashboard.').level,
      'Intermediate'
    );
    assert.strictEqual(
      classify('PhD Physics AI Alignment Specialist', 'Evaluate graduate-level physics derivations and red-team model reasoning.').level,
      'Expert'
    );
  });
});

describe('3. Human Analyzer Workflow Tests', () => {
  it('Analyzer can record referral information and update status', () => {
    const gig = INITIAL_GIGS[3]; // ALI-M3-104 (ANALYZER_PENDING)
    const { referral, gig: updated } = appStore.submitAnalyzerReferral(
      gig.id,
      'a0000000-0000-0000-0000-000000000002',
      {
        referral_id: 'REF-ALI-104',
        referral_url: 'https://aligner.work/apply?ref=upshift_104',
        referral_applicable: 'Yes',
        referral_requirement: 'Mandatory',
        terms_confirmed: true,
        analyzer_notes: 'Created referral via partner portal.',
      }
    );

    assert.strictEqual(referral.referral_id, 'REF-ALI-104');
    assert.strictEqual(updated.internal_status, 'ANALYZER_SUBMITTED');
  });

  it('Audit log records analyzer referral change', () => {
    const logs = appStore.getAuditLogs();
    const submitLog = logs.find(l => l.action === 'SUBMIT_REFERRAL');
    assert.ok(submitLog, 'SUBMIT_REFERRAL audit entry must exist');
    assert.strictEqual(submitLog.actor_role, 'ANALYZER');
  });
});

describe('4. Direct Analyzer-to-Reviewer Handoff & Referral Gate Tests', () => {
  it('Pre-publish gate allows direct Analyzer -> Reviewer approved gig without Stage 2 AI', async () => {
    const gig = {
      ...INITIAL_GIGS[0],
      internal_status: 'APPROVED' as any,
      verification_status: 'ACTIVE' as any,
      approved_by_reviewer_id: 'reviewer-1',
    };
    const referral = appStore.getGigById(gig.id)?.referral_record;
    const gate = await prePublishService.evaluatePublishingGate(gig, referral, 'micro1');

    assert.strictEqual(gate.canPublish, true);
    assert.strictEqual(gate.reasons.length, 0);
  });

  it('Pre-publish gate still blocks when mandatory referral information is missing', async () => {
    const gig = {
      ...INITIAL_GIGS[2],
      internal_status: 'APPROVED' as any,
      verification_status: 'ACTIVE' as any,
      approved_by_reviewer_id: 'reviewer-1',
    };
    const mandatoryMissingReferral = {
      id: 'test-ref',
      gig_id: gig.id,
      analyzer_id: 'analyzer-1',
      referral_applicable: 'Yes' as const,
      referral_requirement: 'Mandatory' as const,
      terms_confirmed: true,
      submitted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      referral_id: null,
      referral_url: null,
    };

    const gate = await prePublishService.evaluatePublishingGate(gig, mandatoryMissingReferral, 'turing');
    assert.strictEqual(gate.canPublish, false);
    assert.ok(gate.reasons.some(r => r.toLowerCase().includes('mandatory')));
  });
});

describe('5. Human Reviewer & Pre-Publish 12-Gate Verification Tests', () => {
  it('Pre-publish gate prevents unapproved or missing referral gigs from going live', async () => {
    const incompleteGig = {
      ...INITIAL_GIGS[0],
      internal_status: 'DISCOVERED' as any,
    };
    const gateResult = await prePublishService.evaluatePublishingGate(incompleteGig);
    assert.strictEqual(gateResult.canPublish, false);
    assert.ok(gateResult.reasons.length > 0);
  });

  it('Pre-publish gate passes for fully verified, approved, active gig', async () => {
    const readyGig = {
      ...INITIAL_GIGS[0],
      internal_status: 'APPROVED' as any,
      verification_status: 'ACTIVE' as any,
      approved_by_reviewer_id: 'reviewer-1',
    };
    const gateResult = await prePublishService.evaluatePublishingGate(readyGig, readyGig.referral_record, 'micro1');
    assert.strictEqual(gateResult.canPublish, true);
    assert.strictEqual(gateResult.reasons.length, 0);
  });

  it('Reviewer actions are audited with mandatory comments', () => {
    const gig = INITIAL_GIGS[0];
    appStore.performReviewerAction(gig.id, 'reviewer-1', 'pause', 'Intake temporarily paused per client notice');
    const logs = appStore.getAuditLogs();
    const pauseLog = logs.find(l => l.action === 'PAUSE');
    assert.ok(pauseLog);
    assert.strictEqual(pauseLog.details.comments, 'Intake temporarily paused per client notice');
  });
});

describe('6. 19-Column CSV Data Contract Export & Round-Trip Tests', () => {
  it('Exports exactly 19 columns with immutable headers and order', () => {
    const csv = exportGigsTo19ColumnCsv(INITIAL_GIGS.slice(0, 3));
    const lines = csv.split('\r\n');
    const header = lines[0].split(',');

    assert.strictEqual(header.length, 19);
    assert.deepStrictEqual(header, EXACT_19_COLUMNS as any);
  });

  it('CSV parser round-trips exported data accurately', () => {
    const csv = exportGigsTo19ColumnCsv(INITIAL_GIGS.slice(0, 2));
    const parsed = parse19ColumnCsv(csv);

    assert.strictEqual(parsed.length, 2);
    assert.strictEqual(parsed[0].external_gig_id, INITIAL_GIGS[0].external_gig_id);
    assert.strictEqual(parsed[0].title, INITIAL_GIGS[0].title);
    assert.strictEqual(parsed[0].track_id, INITIAL_GIGS[0].track_id);
    assert.strictEqual(parsed[0].payment_amount, INITIAL_GIGS[0].payment_amount);
  });
});

describe('7. Public Opportunities & Click Attribution Tests', () => {
  it('Only LIVE gigs appear in public listings', () => {
    const liveGigs = appStore.getLivePublicGigs();
    for (const g of liveGigs) {
      assert.strictEqual(g.publication_status, 'LIVE');
      assert.notStrictEqual(g.internal_status, 'DISCOVERED');
      assert.notStrictEqual(g.internal_status, 'ANALYZER_PENDING');
    }
  });

  it('Recently Closed section contains only stopped or closed gigs', () => {
    const closed = appStore.getRecentlyClosedGigs();
    for (const g of closed) {
      assert.strictEqual(g.publication_status, 'RECENTLY_CLOSED');
    }
  });

  it('Apply link records click in gig_clicks', () => {
    const gig = INITIAL_GIGS[0];
    const click = appStore.recordClick(gig.id, 'https://example.com/apply', 'TestBot/1.0', '192.168.1.1');
    assert.strictEqual(click.gig_id, gig.id);
    assert.strictEqual(click.destination_url, 'https://example.com/apply');
    assert.ok(appStore.getClicks().length > 0);
  });

  it('Daily Live-Gig Health Check classifies ACTIVE, PAUSED, STOPPED (404/soft-closed/redirect), and fail-safe NEEDS_REVIEW', () => {
    const sampleGig = {
      title: 'Senior Prompt Evaluation Specialist',
      origin_url: 'https://jobs.example.com/post/abc-123',
    };

    // 1. Active live page (HTTP 200 + apply cue + title words)
    const active = evaluateGigSnapshotRules(sampleGig, {
      url: sampleGig.origin_url,
      finalUrl: sampleGig.origin_url,
      httpStatus: 200,
      pageTitle: 'Senior Prompt Evaluation Specialist',
      textContent: 'Apply now for our remote Senior Prompt Evaluation Specialist gig. Responsibilities include reviewing LLM outputs.',
      fetchMethod: 'http',
      redirectedToGeneric: false,
    });
    assert.strictEqual(active.status, 'ACTIVE');

    // 2. Hard HTTP 404 -> STOPPED
    const notFound = evaluateGigSnapshotRules(sampleGig, {
      url: sampleGig.origin_url,
      finalUrl: sampleGig.origin_url,
      httpStatus: 404,
      pageTitle: '404 Not Found',
      textContent: 'Not found',
      fetchMethod: 'http',
      redirectedToGeneric: false,
    });
    assert.strictEqual(notFound.status, 'STOPPED');
    assert.strictEqual(notFound.provider, 'http_status');

    // 3. Soft-closed HTTP 200 page -> STOPPED
    const softClosed = evaluateGigSnapshotRules(sampleGig, {
      url: sampleGig.origin_url,
      finalUrl: sampleGig.origin_url,
      httpStatus: 200,
      pageTitle: 'Senior Prompt Evaluation Specialist',
      textContent: 'Thank you for your interest. We are no longer accepting applications for this cohort.',
      fetchMethod: 'http',
      redirectedToGeneric: false,
    });
    assert.strictEqual(softClosed.status, 'STOPPED');

    // 4. Paused intake -> PAUSED
    const paused = evaluateGigSnapshotRules(sampleGig, {
      url: sampleGig.origin_url,
      finalUrl: sampleGig.origin_url,
      httpStatus: 200,
      pageTitle: 'Senior Prompt Evaluation Specialist',
      textContent: 'Applications are temporarily paused for this role. Please check back next week.',
      fetchMethod: 'http',
      redirectedToGeneric: false,
    });
    assert.strictEqual(paused.status, 'PAUSED');

    // 5. Redirected to generic /jobs board -> STOPPED
    const redirected = evaluateGigSnapshotRules(sampleGig, {
      url: sampleGig.origin_url,
      finalUrl: 'https://jobs.example.com/jobs',
      httpStatus: 200,
      pageTitle: 'All Open Roles',
      textContent: 'Browse all our open roles across engineering and marketing.',
      fetchMethod: 'http',
      redirectedToGeneric: true,
    });
    assert.strictEqual(redirected.status, 'STOPPED');

    // 6. Cloudflare / HTTP 403 block -> fail-safe NEEDS_REVIEW (never falsely closes!)
    const blocked = evaluateGigSnapshotRules(sampleGig, {
      url: sampleGig.origin_url,
      finalUrl: sampleGig.origin_url,
      httpStatus: 403,
      pageTitle: 'Just a moment...',
      textContent: 'Checking your browser before accessing... cf-turnstile',
      fetchMethod: 'http',
      redirectedToGeneric: false,
    });
    assert.strictEqual(blocked.status, 'NEEDS_REVIEW');
    assert.strictEqual(blocked.provider, 'security_guard');
  });
});
