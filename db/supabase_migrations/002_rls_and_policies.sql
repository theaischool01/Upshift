-- ============================================================================
-- UPSHIFT PLATFORM: Supabase Migration 002 - Row Level Security (RLS) & Policies
-- ============================================================================

-- Enable RLS on all sensitive tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_fetch_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.raw_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gigs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_validation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analyzer_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publication_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gig_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gig_clicks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alert_subscriptions ENABLE ROW LEVEL SECURITY;

-- Helper function: get role of current authenticated user
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT AS $$
  SELECT role FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- 1. PUBLIC POLICIES
-- Public learners can only view published LIVE gigs and RECENTLY_CLOSED gigs
CREATE POLICY "Public can view live and recently closed gigs"
ON public.gigs FOR SELECT
TO anon, authenticated
USING (
  publication_status IN ('LIVE', 'RECENTLY_CLOSED')
);

-- Public can log clicks via RPC or direct insert
CREATE POLICY "Public can log gig clicks"
ON public.gig_clicks FOR INSERT
TO anon, authenticated
WITH CHECK (true);

-- Public can subscribe to module alerts
CREATE POLICY "Public can subscribe to alerts"
ON public.alert_subscriptions FOR INSERT
TO anon, authenticated
WITH CHECK (true);

-- 2. BACK-OFFICE ROLES POLICIES

-- PROFILES
CREATE POLICY "Users can read own profile"
ON public.profiles FOR SELECT
TO authenticated
USING (auth_user_id = auth.uid() OR public.current_user_role() = 'admin');

CREATE POLICY "Admins can manage all profiles"
ON public.profiles FOR ALL
TO authenticated
USING (public.current_user_role() = 'admin')
WITH CHECK (public.current_user_role() = 'admin');

-- SOURCES
CREATE POLICY "Staff can read sources"
ON public.sources FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('admin', 'analyzer', 'reviewer'));

CREATE POLICY "Admins can manage sources"
ON public.sources FOR ALL
TO authenticated
USING (public.current_user_role() = 'admin')
WITH CHECK (public.current_user_role() = 'admin');

-- GIGS: Analyzer & Reviewer view rights
CREATE POLICY "Staff can view all gigs in back office"
ON public.gigs FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('admin', 'analyzer', 'reviewer'));

CREATE POLICY "Analyzers can update assigned gigs"
ON public.gigs FOR UPDATE
TO authenticated
USING (public.current_user_role() IN ('analyzer', 'admin'))
WITH CHECK (
  public.current_user_role() = 'admin' OR 
  (public.current_user_role() = 'analyzer' AND internal_status IN ('ANALYZER_PENDING', 'ANALYZER_IN_PROGRESS', 'ANALYZER_SUBMITTED'))
);

CREATE POLICY "Reviewers can update gigs in review"
ON public.gigs FOR UPDATE
TO authenticated
USING (public.current_user_role() IN ('reviewer', 'admin'))
WITH CHECK (public.current_user_role() IN ('reviewer', 'admin'));

-- REFERRAL RECORDS
CREATE POLICY "Staff can view referral records"
ON public.referral_records FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('admin', 'analyzer', 'reviewer'));

CREATE POLICY "Analyzers and admins can insert/update referral records"
ON public.referral_records FOR ALL
TO authenticated
USING (public.current_user_role() IN ('analyzer', 'admin'))
WITH CHECK (public.current_user_role() IN ('analyzer', 'admin'));

-- REVIEW RECORDS
CREATE POLICY "Staff can view review records"
ON public.review_records FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('admin', 'reviewer'));

CREATE POLICY "Reviewers can insert review records"
ON public.review_records FOR INSERT
TO authenticated
WITH CHECK (public.current_user_role() IN ('reviewer', 'admin'));

-- AI VALIDATION RUNS & VERIFICATION CHECKS
CREATE POLICY "Staff can view AI validation runs"
ON public.ai_validation_runs FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('admin', 'analyzer', 'reviewer'));

CREATE POLICY "Staff can view verification checks"
ON public.verification_checks FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('admin', 'analyzer', 'reviewer'));

-- AUDIT LOGS
CREATE POLICY "Staff can view audit logs"
ON public.audit_logs FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('admin', 'analyzer', 'reviewer'));

CREATE POLICY "System and staff can insert audit logs"
ON public.audit_logs FOR INSERT
TO authenticated
WITH CHECK (true);
