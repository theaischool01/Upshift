// ============================================================================
// UPSHIFT PLATFORM: Comprehensive TypeScript Type Definitions
// ============================================================================

export type TrackModuleId = 'M1' | 'M2' | 'M3' | 'M4' | 'M5' | 'M6';

export interface TrackModule {
  id: TrackModuleId;
  name: string;
  tagline: string;
  description: string;
}

export const TRACK_MODULES: Record<TrackModuleId, TrackModule> = {
  M1: {
    id: 'M1',
    name: 'ReelRush',
    tagline: 'Reels & Short-Form Video',
    description: 'Video editing, AI b-roll, audio sync, viral vertical video creation.',
  },
  M2: {
    id: 'M2',
    name: 'Visual Forge',
    tagline: 'Design, Brand Assets & AI Images',
    description: 'Brand identity kits, Midjourney graphics, Figma visual design, 3D assets.',
  },
  M3: {
    id: 'M3',
    name: 'Deep Annotator',
    tagline: 'Data Annotation & AI Evaluation',
    description: 'RLHF benchmarks, prompt red-teaming, safety grading, multimodal labeling.',
  },
  M4: {
    id: 'M4',
    name: 'Vibe Coding',
    tagline: 'Apps, Websites & Tools',
    description: 'Full-stack web apps, landing pages, tools directly operated by people.',
  },
  M5: {
    id: 'M5',
    name: 'Brand Buzz',
    tagline: 'Marketing & Sales',
    description: 'AI outbound sequences, Clay enrichment, B2B lead generation, growth copies.',
  },
  M6: {
    id: 'M6',
    name: 'Agentic Handle',
    tagline: 'AI Agents, Bots & Workflow Automation',
    description: 'Autonomous multi-agent graphs, n8n orchestrations, customer voice & chat bots.',
  },
};

export type UserRole = 'admin' | 'analyzer' | 'reviewer';

export interface UserProfile {
  id: string;
  auth_user_id: string;
  full_name: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type AccessMethod = 'official_api' | 'public_rss' | 'public_page' | 'sample_dataset';
export type SourceStatus = 'healthy' | 'degraded' | 'unavailable' | 'manual_only';

export interface Source {
  id: string;
  name: string;
  slug: 'micro1' | 'mercor' | 'aligner' | 'trainplex' | 'turing' | string;
  base_url: string;
  source_type: string;
  access_method: AccessMethod;
  referral_url?: string | null;
  referral_terms?: string | null;
  enabled: boolean;
  source_status: SourceStatus;
  rate_limit_per_min: number;
  last_fetched_at?: string | null;
  last_successful_run?: string | null;
  error_details?: string | null;
  settings_json?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface SourceFetchLog {
  id: string;
  source_id: string;
  run_id: string;
  status: 'started' | 'succeeded' | 'failed' | 'partial';
  records_fetched: number;
  error_message?: string | null;
  started_at: string;
  completed_at?: string | null;
}

export interface RawListing {
  id: string;
  source_id: string;
  external_gig_id: string;
  origin_url: string;
  raw_content: string;
  fetched_at: string;
  processing_status: 'pending' | 'extracted' | 'failed' | 'duplicate';
  error_message?: string | null;
}

export type VerificationStatus = 'ACTIVE' | 'PAUSED' | 'STOPPED' | 'NEEDS_REVIEW';

export type WorkflowStatus =
  | 'DISCOVERED'
  | 'AI_STAGE_1_PROCESSING'
  | 'AI_STAGE_1_PASSED'
  | 'AI_STAGE_1_FAILED'
  | 'ANALYZER_PENDING'
  | 'ANALYZER_IN_PROGRESS'
  | 'ANALYZER_SUBMITTED'
  | 'AI_STAGE_2_PROCESSING'
  | 'AI_STAGE_2_PASSED'
  | 'AI_STAGE_2_FAILED'
  | 'REVIEW_PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'BLOCKED'
  | 'PUBLISHED'
  | 'ARCHIVED';

export type PublicationStatus =
  | 'UNPUBLISHED'
  | 'PUBLISH_READY'
  | 'LIVE'
  | 'RECENTLY_CLOSED'
  | 'UNPUBLISHED_BY_ADMIN'
  | 'ARCHIVED';

export type OpportunityDoor = 'Digital Gigs' | 'Startups' | 'Local Businesses' | 'Ideas';
export type ExperienceLevel = 'Beginner' | 'Intermediate' | 'Expert';
export type CompensationType = 'hourly' | 'fixed' | 'per_task' | 'monthly' | 'other';

// Exact 19-Column Data Contract fields
export interface GigCsvContract {
  external_gig_id: string;
  title: string;
  track_id: TrackModuleId | '' | null;
  payment_amount: string | null;
  compensation_type: CompensationType | '' | null;
  min_amount: number | null;
  max_amount: number | null;
  currency: string | null;
  priority: number;
  is_featured: boolean;
  is_local_business: boolean;
  posted_at: string | null;
  origin_url: string;
  short_description: string;
  overview: string;
  responsibilities: string | null;
  deliverables: string | null;
  requirements: string | null;
  proof_spec: string | null;
}

// Master Gig Entity
export interface Gig extends GigCsvContract {
  id: string;
  source_id: string;
  raw_listing_id?: string | null;
  company: string;
  level: ExperienceLevel;
  opportunity_door: OpportunityDoor;
  internal_status: WorkflowStatus;
  verification_status: VerificationStatus;
  publication_status: PublicationStatus;
  canonical_url?: string | null;
  origin_url_hash?: string | null;
  assigned_analyzer_id?: string | null;
  approved_by_reviewer_id?: string | null;
  published_at?: string | null;
  last_checked_at: string;
  created_at: string;
  updated_at: string;

  // Joined metadata for UI convenience
  source_name?: string;
  analyzer_name?: string;
  reviewer_name?: string;
  latest_ai_stage1?: AiValidationRun | null;
  latest_ai_stage2?: AiValidationRun | null;
  referral_record?: ReferralRecord | null;
}

export interface AiValidationRun {
  id: string;
  gig_id: string;
  stage: 1 | 2;
  status: 'passed' | 'failed' | 'needs_review';
  confidence: number;
  evidence: string;
  result_json: {
    module?: TrackModuleId | null;
    secondary_module?: TrackModuleId | null;
    reason?: string;
    codename_hint_used?: boolean;
    is_open?: boolean;
    compensation_matched?: boolean;
    source_evidence?: string;
    warnings?: string[];
    missing_fields?: string[];
    availability_signals?: string;
    referral_check?: boolean;
    differences_from_stage_1?: string[];
    [key: string]: unknown;
  };
  error_message?: string | null;
  created_at: string;
}

export interface ReferralRecord {
  id: string;
  gig_id: string;
  analyzer_id: string;
  referral_id?: string | null;
  referral_url?: string | null;
  referral_applicable: 'Yes' | 'No' | 'Unclear';
  referral_requirement: 'Mandatory' | 'Optional';
  terms_confirmed: boolean;
  analyzer_notes?: string | null;
  evidence_note?: string | null;
  previous_value?: Record<string, unknown> | null;
  submitted_at: string;
  updated_at: string;
}

export interface ReviewRecord {
  id: string;
  gig_id: string;
  reviewer_id: string;
  action: 'approve' | 'reject' | 'pause' | 'stop' | 'edit';
  review_status: string;
  comments?: string | null;
  changes_made?: Record<string, unknown> | null;
  reviewed_at: string;
}

export interface AuditLog {
  id: string;
  actor_id?: string | null;
  actor_role?: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  details: Record<string, unknown>;
  ip_address?: string | null;
  created_at: string;
}

export interface GigClick {
  id: string;
  gig_id: string;
  source_id?: string | null;
  destination_url: string;
  user_ip_hash?: string | null;
  user_agent?: string | null;
  learner_id?: string | null;
  clicked_at: string;
}
