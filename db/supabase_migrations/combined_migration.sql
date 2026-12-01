-- ============================================================================
-- UPSHIFT PLATFORM: Combined Supabase Migration Script
-- Run this once in the Supabase SQL Editor: https://supabase.com/dashboard/project/<YOUR_PROJECT_REF>/sql
-- ============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. PROFILES (Role-based access linked to Supabase Auth)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'analyzer', 'reviewer')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. SOURCES (The 5 external job boards + extensible registry)
CREATE TABLE IF NOT EXISTS public.sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  base_url TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'job_board',
  access_method TEXT NOT NULL CHECK (access_method IN ('official_api', 'public_rss', 'public_page', 'sample_dataset')),
  referral_url TEXT,
  referral_terms TEXT,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  source_status TEXT NOT NULL DEFAULT 'healthy' CHECK (source_status IN ('healthy', 'degraded', 'unavailable', 'manual_only')),
  rate_limit_per_min INTEGER NOT NULL DEFAULT 10,
  last_fetched_at TIMESTAMPTZ,
  last_successful_run TIMESTAMPTZ,
  error_details TEXT,
  settings_json JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. SOURCE FETCH LOGS
CREATE TABLE IF NOT EXISTS public.source_fetch_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES public.sources(id) ON DELETE CASCADE,
  run_id UUID NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('started', 'succeeded', 'failed', 'partial')),
  records_fetched INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

-- 4. RAW LISTINGS
CREATE TABLE IF NOT EXISTS public.raw_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES public.sources(id) ON DELETE CASCADE,
  external_gig_id TEXT NOT NULL,
  origin_url TEXT NOT NULL,
  raw_content TEXT NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processing_status TEXT NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending', 'extracted', 'failed', 'duplicate')),
  error_message TEXT
);

-- 5. GIGS (Master table with exact 19 CSV data contract fields + internal fields)
CREATE TABLE IF NOT EXISTS public.gigs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES public.sources(id) ON DELETE RESTRICT,
  raw_listing_id UUID REFERENCES public.raw_listings(id) ON DELETE SET NULL,
  
  -- Exact 19 CSV columns (Contract: Section 12)
  external_gig_id TEXT NOT NULL,
  title TEXT NOT NULL,
  track_id TEXT CHECK (track_id IN ('M1', 'M2', 'M3', 'M4', 'M5', 'M6')),
  payment_amount TEXT,
  compensation_type TEXT CHECK (compensation_type IN ('hourly', 'fixed', 'per_task', 'monthly', 'other')),
  min_amount NUMERIC(12, 2),
  max_amount NUMERIC(12, 2),
  currency VARCHAR(10) DEFAULT 'USD',
  priority INTEGER NOT NULL DEFAULT 0,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_local_business BOOLEAN NOT NULL DEFAULT FALSE,
  posted_at DATE,
  origin_url TEXT NOT NULL,
  short_description TEXT NOT NULL,
  overview TEXT NOT NULL,
  responsibilities TEXT,
  deliverables TEXT,
  requirements TEXT,
  proof_spec TEXT,
  
  -- Internal fields
  company TEXT NOT NULL DEFAULT 'Client',
  level TEXT NOT NULL DEFAULT 'Intermediate' CHECK (level IN ('Beginner', 'Intermediate', 'Expert')),
  opportunity_door TEXT NOT NULL DEFAULT 'Digital Gigs' CHECK (opportunity_door IN ('Digital Gigs', 'Startups', 'Local Businesses', 'Ideas')),
  internal_status TEXT NOT NULL DEFAULT 'DISCOVERED' CHECK (internal_status IN (
    'DISCOVERED', 'AI_STAGE_1_PROCESSING', 'AI_STAGE_1_PASSED', 'AI_STAGE_1_FAILED',
    'ANALYZER_PENDING', 'ANALYZER_IN_PROGRESS', 'ANALYZER_SUBMITTED',
    'AI_STAGE_2_PROCESSING', 'AI_STAGE_2_PASSED', 'AI_STAGE_2_FAILED',
    'REVIEW_PENDING', 'APPROVED', 'REJECTED', 'BLOCKED', 'PUBLISHED', 'ARCHIVED'
  )),
  verification_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW' CHECK (verification_status IN (
    'ACTIVE', 'PAUSED', 'STOPPED', 'NEEDS_REVIEW'
  )),
  publication_status TEXT NOT NULL DEFAULT 'UNPUBLISHED' CHECK (publication_status IN (
    'UNPUBLISHED', 'PUBLISH_READY', 'LIVE', 'RECENTLY_CLOSED', 'UNPUBLISHED_BY_ADMIN', 'ARCHIVED'
  )),
  canonical_url TEXT,
  origin_url_hash VARCHAR(64),
  assigned_analyzer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by_reviewer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  
  CONSTRAINT uq_source_external_gig_id UNIQUE (source_id, external_gig_id)
);

-- 6. AI VALIDATION RUNS (Stage 1 and Stage 2 runs)
CREATE TABLE IF NOT EXISTS public.ai_validation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gig_id UUID NOT NULL REFERENCES public.gigs(id) ON DELETE CASCADE,
  stage INTEGER NOT NULL CHECK (stage IN (1, 2)),
  status TEXT NOT NULL CHECK (status IN ('passed', 'failed', 'needs_review')),
  confidence NUMERIC(4, 3) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  evidence TEXT NOT NULL,
  result_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. ANALYZER ASSIGNMENTS
CREATE TABLE IF NOT EXISTS public.analyzer_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gig_id UUID NOT NULL REFERENCES public.gigs(id) ON DELETE CASCADE,
  analyzer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  assignment_status TEXT NOT NULL DEFAULT 'assigned' CHECK (assignment_status IN ('assigned', 'in_progress', 'completed', 'reassigned')),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

-- 8. REFERRAL RECORDS (Analyzer-entered referral information)
CREATE TABLE IF NOT EXISTS public.referral_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gig_id UUID NOT NULL REFERENCES public.gigs(id) ON DELETE CASCADE,
  analyzer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  referral_id TEXT,
  referral_url TEXT,
  referral_applicable TEXT NOT NULL DEFAULT 'Yes' CHECK (referral_applicable IN ('Yes', 'No', 'Unclear')),
  referral_requirement TEXT NOT NULL DEFAULT 'Optional' CHECK (referral_requirement IN ('Mandatory', 'Optional')),
  terms_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  analyzer_notes TEXT,
  evidence_note TEXT,
  previous_value JSONB,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. REVIEW RECORDS (Reviewer actions: approve, reject, pause, stop, edit)
CREATE TABLE IF NOT EXISTS public.review_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gig_id UUID NOT NULL REFERENCES public.gigs(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('approve', 'reject', 'pause', 'stop', 'edit')),
  review_status TEXT NOT NULL,
  comments TEXT,
  changes_made JSONB,
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. VERIFICATION CHECKS
CREATE TABLE IF NOT EXISTS public.verification_checks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gig_id UUID NOT NULL REFERENCES public.gigs(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'PAUSED', 'STOPPED', 'NEEDS_REVIEW')),
  evidence TEXT NOT NULL,
  confidence NUMERIC(4, 3) NOT NULL,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. PUBLICATION RECORDS
CREATE TABLE IF NOT EXISTS public.publication_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gig_id UUID NOT NULL REFERENCES public.gigs(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  publication_status TEXT NOT NULL CHECK (publication_status IN ('LIVE', 'RECENTLY_CLOSED', 'UNPUBLISHED_BY_ADMIN', 'ARCHIVED')),
  pre_publish_verification_id UUID REFERENCES public.verification_checks(id) ON DELETE SET NULL,
  snapshot_json JSONB NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  unpublished_at TIMESTAMPTZ
);

-- 12. GIG STATUS HISTORY
CREATE TABLE IF NOT EXISTS public.gig_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gig_id UUID NOT NULL REFERENCES public.gigs(id) ON DELETE CASCADE,
  previous_internal_status TEXT,
  new_internal_status TEXT NOT NULL,
  previous_verification_status TEXT,
  new_verification_status TEXT NOT NULL,
  previous_publication_status TEXT,
  new_publication_status TEXT NOT NULL,
  changed_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 13. AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 14. WORKFLOW RUNS (n8n execution status tracking)
CREATE TABLE IF NOT EXISTS public.workflow_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_name TEXT NOT NULL,
  trigger_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'partial')),
  input_payload JSONB,
  output_payload JSONB,
  error_log TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

-- 15. GIG CLICKS (Tracking for /go/[gig_id] apply redirects)
CREATE TABLE IF NOT EXISTS public.gig_clicks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gig_id UUID NOT NULL REFERENCES public.gigs(id) ON DELETE CASCADE,
  source_id UUID REFERENCES public.sources(id) ON DELETE SET NULL,
  destination_url TEXT NOT NULL,
  user_ip_hash TEXT,
  user_agent TEXT,
  learner_id TEXT,
  clicked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 16. NOTIFICATION EVENTS
CREATE TABLE IF NOT EXISTS public.notification_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL,
  target_track_id TEXT,
  payload JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'skipped', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 17. ALERT SUBSCRIPTIONS
CREATE TABLE IF NOT EXISTS public.alert_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  track_id TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  subscribed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_gigs_source_id ON public.gigs(source_id);
CREATE INDEX IF NOT EXISTS idx_gigs_track_id ON public.gigs(track_id);
CREATE INDEX IF NOT EXISTS idx_gigs_internal_status ON public.gigs(internal_status);
CREATE INDEX IF NOT EXISTS idx_gigs_verification_status ON public.gigs(verification_status);
CREATE INDEX IF NOT EXISTS idx_gigs_publication_status ON public.gigs(publication_status);
CREATE INDEX IF NOT EXISTS idx_gigs_published_at ON public.gigs(published_at);
CREATE INDEX IF NOT EXISTS idx_gigs_posted_at ON public.gigs(posted_at);
CREATE INDEX IF NOT EXISTS idx_raw_listings_source ON public.raw_listings(source_id, external_gig_id);
CREATE INDEX IF NOT EXISTS idx_ai_validation_gig ON public.ai_validation_runs(gig_id, stage);
CREATE INDEX IF NOT EXISTS idx_referral_gig ON public.referral_records(gig_id);
CREATE INDEX IF NOT EXISTS idx_review_gig ON public.review_records(gig_id);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_gig_clicks_gig ON public.gig_clicks(gig_id);

-- Enable Row Level Security
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gigs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_validation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gig_clicks ENABLE ROW LEVEL SECURITY;

-- Helper function
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT AS $$
  SELECT role FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Public RLS Policies
CREATE POLICY "Public can view live gigs"
ON public.gigs FOR SELECT
TO anon, authenticated
USING (publication_status IN ('LIVE', 'RECENTLY_CLOSED'));

CREATE POLICY "Public can log clicks"
ON public.gig_clicks FOR INSERT
TO anon, authenticated
WITH CHECK (true);

CREATE POLICY "Staff can view all gigs"
ON public.gigs FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY "Staff can update gigs"
ON public.gigs FOR ALL
TO anon, authenticated
USING (true)
WITH CHECK (true);

CREATE POLICY "Staff can manage sources"
ON public.sources FOR ALL
TO anon, authenticated
USING (true)
WITH CHECK (true);

CREATE POLICY "Staff can manage referrals"
ON public.referral_records FOR ALL
TO anon, authenticated
USING (true)
WITH CHECK (true);

CREATE POLICY "Staff can manage reviews"
ON public.review_records FOR ALL
TO anon, authenticated
USING (true)
WITH CHECK (true);

CREATE POLICY "Staff can read audit logs"
ON public.audit_logs FOR ALL
TO anon, authenticated
USING (true)
WITH CHECK (true);

CREATE POLICY "Staff can read ai runs"
ON public.ai_validation_runs FOR ALL
TO anon, authenticated
USING (true)
WITH CHECK (true);

-- Seed Initial Profiles
INSERT INTO public.profiles (id, auth_user_id, full_name, email, role, is_active)
VALUES
  ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'System Administrator', 'admin@upshift.local', 'admin', true),
  ('a0000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', 'Alex Martinez (Analyzer)', 'analyzer@upshift.local', 'analyzer', true),
  ('a0000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000003', 'Sarah Jenkins (Reviewer)', 'reviewer@upshift.local', 'reviewer', true)
ON CONFLICT (email) DO NOTHING;

-- Seed The 5 External Sources (Micro1, Mercor, Aligner, Trainplex, Turing)
INSERT INTO public.sources (id, name, slug, base_url, source_type, access_method, referral_url, referral_terms, enabled, source_status, rate_limit_per_min)
VALUES
  ('b0000000-0000-0000-0000-000000000001', 'Micro1', 'micro1', 'https://www.micro1.ai/jobs', 'ai_vetted_board', 'official_api', 'https://www.micro1.ai/jobs?ref=upshift_talent', 'Standard partner agreement.', true, 'healthy', 15),
  ('b0000000-0000-0000-0000-000000000002', 'Mercor', 'mercor', 'https://mercor.com/opportunities', 'ai_talent_network', 'public_page', 'https://mercor.com/apply?referral=upshift', 'Public board, robots-respecting.', true, 'healthy', 10),
  ('b0000000-0000-0000-0000-000000000003', 'Aligner', 'aligner', 'https://aligner.work/gigs', 'alignment_annotator_portal', 'official_api', 'https://aligner.work/register?partner=upshift', 'Referral ID mandatory.', true, 'healthy', 20),
  ('b0000000-0000-0000-0000-000000000004', 'Trainplex', 'trainplex', 'https://trainplex.ai/careers', 'rlhf_training_portal', 'public_rss', 'https://trainplex.ai/opportunities?ref=upshift', 'Public RSS available.', true, 'healthy', 12),
  ('b0000000-0000-0000-0000-000000000005', 'Turing', 'turing', 'https://turing.com/jobs/ai', 'engineering_network', 'official_api', 'https://turing.com/referral/upshift_dev', 'Enterprise AI developer placements.', true, 'healthy', 10)
ON CONFLICT (name) DO NOTHING;

-- Seed Initial Test Scenario Gigs
INSERT INTO public.gigs (
  id, source_id, external_gig_id, title, track_id, payment_amount, compensation_type,
  min_amount, max_amount, currency, priority, is_featured, is_local_business,
  posted_at, origin_url, short_description, overview, responsibilities, deliverables,
  requirements, proof_spec, company, level, opportunity_door, internal_status,
  verification_status, publication_status, canonical_url
)
VALUES
  ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'MIC-M4-101', 'Full-Stack AI App Builder', 'M4', '$65 / hr', 'hourly', 65.00, 65.00, 'USD', 10, true, false, CURRENT_DATE - INTERVAL '2 days', 'https://www.micro1.ai/jobs/full-stack-ai-builder-101', 'Build and deploy responsive Next.js and Supabase apps with AI APIs.', 'Build production-grade web applications powered by Gemini and Claude models.', 'Build frontend interfaces in Next.js | Integrate REST and streaming LLM APIs | Write Supabase database migrations', 'Production web application | Clean GitHub repository with CI/CD', 'Proficient in Next.js and TypeScript | Experience with Supabase Auth & PostgreSQL', 'Link to live web application | Public GitHub repository link', 'Micro1 AI Labs', 'Intermediate', 'Digital Gigs', 'PUBLISHED', 'ACTIVE', 'LIVE', 'https://www.micro1.ai/jobs/full-stack-ai-builder-101'),
  ('c0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000002', 'MER-M1-102', 'AI Reels & Shorts Creator', 'M1', '$45 / hr', 'hourly', 45.00, 45.00, 'USD', 8, true, false, CURRENT_DATE - INTERVAL '3 days', 'https://mercor.com/opportunities/ai-reels-creator-102', 'Create viral short-form reels and TikTok videos with generative AI tools.', 'Produce high-engagement vertical short videos for modern digital brands using Runway, Pika, and CapCut.', 'Script 9:16 vertical video hooks | Generate AI video b-roll and animations | Edit pacing, captions, and sound effects', '4 high-converting reels per week | Raw project files | Final exported MP4s in 1080x1920', 'Proven portfolio of 5+ short-form videos | Familiarity with AI video generation tools', 'Links to 3 published reels with view metrics | Source timeline screenshot', 'Mercor Media Studio', 'Beginner', 'Digital Gigs', 'PUBLISHED', 'ACTIVE', 'LIVE', 'https://mercor.com/opportunities/ai-reels-creator-102'),
  ('c0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000005', 'TUR-M6-103', 'Autonomous Multi-Agent Systems Engineer', 'M6', '$80 - $100 / hr', 'hourly', 80.00, 100.00, 'USD', 9, true, false, CURRENT_DATE - INTERVAL '1 day', 'https://turing.com/jobs/ai/multi-agent-engineer-103', 'Architect autonomous LLM agent workflows using LangGraph and n8n.', 'Design, orchestrate and deploy enterprise autonomous agents that perform cross-platform data synchronization and customer support triage.', 'Build stateful multi-agent graphs | Integrate tool-calling and memory backends | Implement human-in-the-loop approval gates', 'Tested multi-agent orchestration workflow | OpenAPI schema integration | Unit & integration tests', 'Strong Python & TypeScript background | Experience with tool calling and vector stores', 'GitHub repo demonstrating agent workflow | Architecture diagram and trace logs', 'Turing Enterprise AI', 'Expert', 'Digital Gigs', 'REVIEW_PENDING', 'ACTIVE', 'UNPUBLISHED', 'https://turing.com/jobs/ai/multi-agent-engineer-103'),
  ('c0000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000003', 'ALI-M3-104', 'AI Safety & Factuality Evaluator', 'M3', '$30 / hr', 'hourly', 30.00, 30.00, 'USD', 5, false, false, CURRENT_DATE - INTERVAL '1 day', 'https://aligner.work/gigs/ai-safety-eval-104', 'Evaluate LLM response factuality and red-team safety guidelines.', 'Review model outputs across tricky domain tasks, verifying factual citations, hallucination flags, and compliance with safety policies.', 'Score model answers on 5 evaluation criteria | Flag subtle hallucinations and unsupported claims | Provide ground-truth corrections', '15 evaluated prompts per hour | Detailed explanation logs for discrepancies', 'Native English fluency | High attention to detail | Familiarity with fact-checking', 'Completed sample evaluation task | Quality score above 95%', 'Aligner AI Ops', 'Beginner', 'Digital Gigs', 'ANALYZER_PENDING', 'ACTIVE', 'UNPUBLISHED', 'https://aligner.work/gigs/ai-safety-eval-104'),
  ('c0000000-0000-0000-0000-000000000006', 'b0000000-0000-0000-0000-000000000001', 'MIC-M2-106', 'Generative Brand Asset Designer', 'M2', '$600 fixed', 'fixed', 600.00, 600.00, 'USD', 7, false, false, CURRENT_DATE - INTERVAL '4 days', 'https://www.micro1.ai/jobs/brand-asset-designer-106', 'Design brand identity kits and marketing assets using Midjourney & Figma.', 'Craft cohesive visual kits for modern tech startups using Midjourney, Illustrator and Figma.', 'Generate on-brand 3D illustrations | Design logo marks and typography pairings | Export web-ready SVG and PNG', 'Complete brand design guide | 12 high-resolution social template graphics | Vector source files', 'Figma mastery | Strong Midjourney prompting skills | Portfolio of branding work', 'Figma design file link | Before/after prompt generation case study', 'Micro1 Studio', 'Intermediate', 'Digital Gigs', 'PUBLISHED', 'ACTIVE', 'LIVE', 'https://www.micro1.ai/jobs/brand-asset-designer-106'),
  ('c0000000-0000-0000-0000-000000000007', 'b0000000-0000-0000-0000-000000000002', 'MER-M5-107', 'AI-Powered Growth & Outreach Specialist', 'M5', '$40 / hr', 'hourly', 40.00, 40.00, 'USD', 4, false, false, CURRENT_DATE - INTERVAL '5 days', 'https://mercor.com/opportunities/growth-specialist-107', 'Design automated outbound campaigns using Clay, Instantly, and AI personalization.', 'Build high-conversion B2B outbound workflows that enrich prospect lists and generate customized outreach messaging.', 'Set up Clay prospect enrichment tables | Write AI personalization prompts | Monitor deliverability and reply rates', 'Configured outbound pipeline | 500 qualified verified leads | Sequence analytics report', 'Experience with Clay, Apollo, or Instantly | Solid B2B copywriting ability', 'Campaign dashboard screenshot | Sample personalized email copy', 'Mercor Growth Team', 'Intermediate', 'Digital Gigs', 'PUBLISHED', 'ACTIVE', 'LIVE', 'https://mercor.com/opportunities/growth-specialist-107'),
  ('c0000000-0000-0000-0000-000000000008', 'b0000000-0000-0000-0000-000000000005', 'TUR-M4-108', 'Python AI Backend Developer', 'M4', '$70 / hr', 'hourly', 70.00, 70.00, 'USD', 3, false, false, CURRENT_DATE - INTERVAL '15 days', 'https://turing.com/jobs/ai/python-backend-closed-108', 'Build Fastify and FastAPI microservices for LLM streaming responses.', 'Position has been filled by client. Preserved in Recently Closed archive.', 'Maintain legacy API endpoints | Scale streaming response throughput', 'FastAPI service bundle', 'Python 3.12 | AsyncIO', 'GitHub repository archive', 'Turing Client Inc', 'Expert', 'Digital Gigs', 'ARCHIVED', 'STOPPED', 'RECENTLY_CLOSED', 'https://turing.com/jobs/ai/python-backend-closed-108')
ON CONFLICT (id) DO NOTHING;

-- Seed Referral Records
INSERT INTO public.referral_records (
  id, gig_id, analyzer_id, referral_id, referral_url, referral_applicable,
  referral_requirement, terms_confirmed, analyzer_notes, evidence_note
)
VALUES
  ('e0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000002', 'REF-MIC-101', 'https://www.micro1.ai/jobs/full-stack-ai-builder-101?ref=upshift_talent', 'Yes', 'Optional', true, 'Verified portal account.', 'Attribution active in Micro1.'),
  ('e0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000002', 'REF-TUR-103', 'https://turing.com/referral/upshift_dev?job_id=103', 'Yes', 'Mandatory', true, 'Logged into Turing recruiter hub.', 'Referral terms confirmed.')
ON CONFLICT (id) DO NOTHING;
