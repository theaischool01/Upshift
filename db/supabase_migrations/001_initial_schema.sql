-- ============================================================================
-- UPSHIFT PLATFORM: Supabase Migration 001 - Core Schema
-- 17 Tables supporting 5 sources, 2 AI validation stages, 2 human roles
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

-- Indexes for high performance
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
