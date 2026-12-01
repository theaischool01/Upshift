// ============================================================================
// UPSHIFT PLATFORM: End-to-End Acceptance & Workflow Test Suite
// ============================================================================

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { sourceRegistry } from '../src/services/sources';
import { aiStage1Service } from '../src/services/ai/stage1';
import { prePublishService } from '../src/services/publishing';
import { exportGigsTo19ColumnCsv, parse19ColumnCsv, EXACT_19_COLUMNS } from '../src/lib/csv';
import { appStore, SAMPLE_TEST_GIGS, SAMPLE_AI_RUNS, SAMPLE_REFERRALS, INITIAL_SOURCES } from '../src/lib/store';

const INITIAL_GIGS = SAMPLE_TEST_GIGS;
appStore.seedSampleGigs(SAMPLE_TEST_GIGS, SAMPLE_AI_RUNS, SAMPLE_REFERRALS);

describe('1. Five External Sources Tests', () => {
  it('Configures all 5 sources: Micro1, Mercor, Aligner, Trainplex, Turing', () => {
    const sources = appStore.getSources();
    assert.strictEqual(sources.length, 5);
    const slugs = sources.map(s => s.slug).sort();
    assert.deepStrictEqual(slugs, ['aligner', 'mercor', 'micro1', 'trainplex', 'turing']);
  });

  it('Adapters exist for all 5 sources', () => {
    const adapters = sourceRegistry.getAllAdapters();
    assert.strictEqual(adapters.length, 5);
    for (const slug of ['micro1', 'mercor', 'aligner', 'trainplex', 'turing']) {
      assert.ok(sourceRegistry.getAdapter(slug), `Adapter for ${slug} must exist`);
    }
  });

  it('Disabled sources are not fetched during discovery', async () => {
    const sources = appStore.getSources();
    const disabledSources = sources.map(s => ({ ...s, enabled: false }));
    const result = await sourceRegistry.runMultiSourceDiscovery(disabledSources);
    assert.strictEqual(result.totalFetched, 0);
    assert.strictEqual(result.results.length, 0);
  });

  it('One source failure does not stop the remaining sources', async () => {
    const sources = appStore.getSources();
    // Simulate one faulty source
    const mixedSources = [
      ...sources.slice(0, 4),
      {
        ...sources[4],
        slug: 'invalid_source',
        name: 'Faulty Source',
      },
    ];
    const { results, failures } = await sourceRegistry.runMultiSourceDiscovery(mixedSources as any);
    assert.ok(results.length >= 4, 'Remaining 4 sources must succeed');
    assert.strictEqual(failures.length, 1, 'Faulty source should be isolated into failures');
    assert.strictEqual(failures[0].sourceName, 'Faulty Source');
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
});
