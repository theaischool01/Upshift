// ============================================================================
// UPSHIFT PLATFORM: Universal Data Store (Supabase + Resilient Local Demo Store)
// ============================================================================

import {
  Gig,
  Source,
  SourceFetchLog,
  SourceStatus,
  UserProfile,
  AiValidationRun,
  ReferralRecord,
  ReviewRecord,
  AuditLog,
  GigClick,
  WorkflowStatus,
  VerificationStatus,
  PublicationStatus,
} from '@/types';

// Initial demo profiles
export const INITIAL_PROFILES: UserProfile[] = [
  {
    id: 'a0000000-0000-0000-0000-000000000001',
    auth_user_id: '00000000-0000-0000-0000-000000000001',
    full_name: 'Admin User',
    email: 'admin@upshift.local',
    role: 'admin',
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'a0000000-0000-0000-0000-000000000002',
    auth_user_id: '00000000-0000-0000-0000-000000000002',
    full_name: 'Alex Martinez (Analyzer)',
    email: 'analyzer@upshift.local',
    role: 'analyzer',
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'a0000000-0000-0000-0000-000000000003',
    auth_user_id: '00000000-0000-0000-0000-000000000003',
    full_name: 'Sarah Jenkins (Reviewer)',
    email: 'reviewer@upshift.local',
    role: 'reviewer',
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

// Initial 5 sources (micro1, mercor, aligner, trainplex, turing)
export const INITIAL_SOURCES: Source[] = [
  {
    id: 'b0000000-0000-0000-0000-000000000001',
    name: 'Micro1',
    slug: 'micro1',
    base_url: 'https://www.micro1.ai/jobs',
    source_type: 'ai_vetted_board',
    access_method: 'official_api',
    referral_url: 'https://www.micro1.ai/jobs?ref=upshift_talent',
    referral_terms: 'Standard partner agreement: transparent attribution allowed.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 15,
    last_fetched_at: new Date().toISOString(),
    last_successful_run: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000002',
    name: 'Mercor',
    slug: 'mercor',
    base_url: 'https://work.mercor.com/explore',
    source_type: 'ai_talent_network',
    access_method: 'public_page',
    referral_url: 'https://work.mercor.com/explore',
    referral_terms: 'Freelance AI & remote contractor gig marketplace on Mercor Work.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 10,
    last_fetched_at: new Date().toISOString(),
    last_successful_run: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000003',
    name: 'Aligner',
    slug: 'aligner',
    base_url: 'https://www.alignerr.com/jobs',
    source_type: 'alignment_annotator_portal',
    access_method: 'public_page',
    referral_url: 'https://www.alignerr.com/jobs',
    referral_terms: 'Freelance AI trainer & domain evaluator gigs on Alignerr.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 20,
    last_fetched_at: new Date().toISOString(),
    last_successful_run: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000004',
    name: 'Trainplex',
    slug: 'trainplex',
    base_url: 'https://trainplex.in/ai-trainers',
    source_type: 'rlhf_training_portal',
    access_method: 'public_page',
    referral_url: 'https://trainplex.in/referrals',
    referral_terms: 'Freelance AI Trainer & Indian language RLHF portal on TrainPlex.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 12,
    last_fetched_at: new Date().toISOString(),
    last_successful_run: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000005',
    name: 'Turing',
    slug: 'turing',
    base_url: 'https://work.turing.com/jobs',
    source_type: 'engineering_network',
    access_method: 'public_page',
    referral_url: 'https://work.turing.com/jobs',
    referral_terms: 'Freelance AI & remote contract gigs on Turing Work (with referral rewards).',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 10,
    last_fetched_at: new Date().toISOString(),
    last_successful_run: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000006',
    name: 'Google Sheets / CSV',
    slug: 'google_sheets',
    base_url: 'https://docs.google.com/spreadsheets',
    source_type: 'admin_csv_sheet',
    access_method: 'public_page',
    referral_url: null,
    referral_terms: 'Admin-curated gigs imported via Google Sheets URL or CSV upload (Source 6).',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 30,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000007',
    name: 'Freelancer.com',
    slug: 'freelancer',
    base_url: 'https://www.freelancer.com/jobs/',
    source_type: 'freelance_marketplace',
    access_method: 'official_api',
    referral_url: null,
    referral_terms: 'Direct active freelance projects via Freelancer.com public API across M1-M6.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 30,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000008',
    name: 'Braintrust',
    slug: 'braintrust',
    base_url: 'https://app.usebraintrust.com/jobs',
    source_type: 'freelance_marketplace',
    access_method: 'official_api',
    referral_url: null,
    referral_terms: 'Freelance tech, AI training, design & growth contracts via Braintrust public jobs API.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 20,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000009',
    name: 'RemoteOK',
    slug: 'remoteok',
    base_url: 'https://remoteok.com/',
    source_type: 'remote_job_board',
    access_method: 'official_api',
    referral_url: null,
    referral_terms: 'Live remote engineering, design, marketing & AI roles via RemoteOK JSON API.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 20,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000010',
    name: 'We Work Remotely',
    slug: 'weworkremotely',
    base_url: 'https://weworkremotely.com/',
    source_type: 'remote_job_board',
    access_method: 'public_rss',
    referral_url: null,
    referral_terms: 'Live remote programming, design, marketing & sales listings via official RSS feed.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 20,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000011',
    name: 'PeoplePerHour',
    slug: 'peopleperhour',
    base_url: 'https://www.peopleperhour.com/freelance-jobs',
    source_type: 'freelance_marketplace',
    access_method: 'public_page',
    referral_url: null,
    referral_terms: 'Live hourly & fixed-price freelance projects across video, design, dev & marketing.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 15,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000012',
    name: 'Dribbble Jobs',
    slug: 'dribbble',
    base_url: 'https://dribbble.com/jobs',
    source_type: 'design_job_board',
    access_method: 'public_page',
    referral_url: null,
    referral_terms: 'Brand design, UI/UX, product design & creative gigs for M2 Visual Forge.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 15,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000013',
    name: 'Arc.dev',
    slug: 'arcdev',
    base_url: 'https://arc.dev/remote-jobs',
    source_type: 'remote_tech_board',
    access_method: 'public_page',
    referral_url: null,
    referral_terms: 'Remote contract & full-stack engineering / AI developer roles via Arc.dev.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 15,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000014',
    name: 'RWS / OneForma',
    slug: 'oneforma',
    base_url: 'https://www.oneforma.com/projects/',
    source_type: 'ai_data_marketplace',
    access_method: 'public_page',
    referral_url: null,
    referral_terms: 'AI/ML training, annotation, audio & multilingual data projects via OneForma.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 15,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000015',
    name: 'ProBlogger Jobs',
    slug: 'problogger',
    base_url: 'https://problogger.com/jobs/',
    source_type: 'content_job_board',
    access_method: 'public_page',
    referral_url: null,
    referral_terms: 'Remote freelance writing, SEO content & AI prompt creation roles.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 15,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000016',
    name: 'Wellfound',
    slug: 'wellfound',
    base_url: 'https://wellfound.com/jobs',
    source_type: 'startup_job_board',
    access_method: 'public_page',
    referral_url: null,
    referral_terms: 'Remote startup engineering, design & growth roles via Wellfound.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 15,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'b0000000-0000-0000-0000-000000000017',
    name: 'Internshala (WFH)',
    slug: 'internshala',
    base_url: 'https://internshala.com/internships/work-from-home-internships/',
    source_type: 'remote_projects_board',
    access_method: 'public_page',
    referral_url: null,
    referral_terms: 'Work-from-home & part-time Indian project roles across content, video, dev & AI.',
    enabled: true,
    source_status: 'healthy',
    rate_limit_per_min: 15,
    last_fetched_at: null,
    last_successful_run: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

// Initial 13 test scenario fixtures
export const SAMPLE_TEST_GIGS: Gig[] = [
  {
    id: 'c0000000-0000-0000-0000-000000000001',
    source_id: 'b0000000-0000-0000-0000-000000000001',
    source_name: 'Micro1',
    external_gig_id: 'MIC-M4-101',
    title: 'Full-Stack AI App Builder',
    track_id: 'M4',
    payment_amount: '$65 / hr',
    compensation_type: 'hourly',
    min_amount: 65,
    max_amount: 65,
    currency: 'USD',
    priority: 10,
    is_featured: true,
    is_local_business: false,
    posted_at: '2026-11-28',
    origin_url: 'https://www.micro1.ai/jobs/full-stack-ai-builder-101',
    short_description: 'Build and deploy responsive Next.js and Supabase apps with AI APIs.',
    overview: 'Build production-grade web applications powered by Gemini and Claude models.',
    responsibilities: 'Build frontend interfaces in Next.js | Integrate REST and streaming LLM APIs | Write Supabase database migrations',
    deliverables: 'Production web application | Clean GitHub repository with CI/CD | Deployment documentation',
    requirements: 'Proficient in Next.js and TypeScript | Experience with Supabase Auth & PostgreSQL | Good communication',
    proof_spec: 'Link to live web application | Public GitHub repository link',
    company: 'Micro1 AI Labs',
    level: 'Intermediate',
    opportunity_door: 'Digital Gigs',
    internal_status: 'PUBLISHED',
    verification_status: 'ACTIVE',
    publication_status: 'LIVE',
    canonical_url: 'https://www.micro1.ai/jobs/full-stack-ai-builder-101',
    published_at: new Date().toISOString(),
    last_checked_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'c0000000-0000-0000-0000-000000000002',
    source_id: 'b0000000-0000-0000-0000-000000000002',
    source_name: 'Mercor',
    external_gig_id: 'MER-M1-102',
    title: 'AI Reels & Shorts Creator',
    track_id: 'M1',
    payment_amount: '$45 / hr',
    compensation_type: 'hourly',
    min_amount: 45,
    max_amount: 45,
    currency: 'USD',
    priority: 8,
    is_featured: true,
    is_local_business: false,
    posted_at: '2026-11-27',
    origin_url: 'https://mercor.com/opportunities/ai-reels-creator-102',
    short_description: 'Create viral short-form reels and TikTok videos with generative AI tools.',
    overview: 'Produce high-engagement vertical short videos for modern digital brands using Runway, Pika, and CapCut.',
    responsibilities: 'Script 9:16 vertical video hooks | Generate AI video b-roll and animations | Edit pacing, captions, and sound effects',
    deliverables: '4 high-converting reels per week | Raw project files | Final exported MP4s in 1080x1920',
    requirements: 'Proven portfolio of 5+ short-form videos | Familiarity with AI video generation tools',
    proof_spec: 'Links to 3 published reels with view metrics | Source timeline screenshot',
    company: 'Mercor Media Studio',
    level: 'Beginner',
    opportunity_door: 'Digital Gigs',
    internal_status: 'PUBLISHED',
    verification_status: 'ACTIVE',
    publication_status: 'LIVE',
    canonical_url: 'https://mercor.com/opportunities/ai-reels-creator-102',
    published_at: new Date().toISOString(),
    last_checked_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'c0000000-0000-0000-0000-000000000003',
    source_id: 'b0000000-0000-0000-0000-000000000005',
    source_name: 'Turing',
    external_gig_id: 'TUR-M6-103',
    title: 'Autonomous Multi-Agent Systems Engineer',
    track_id: 'M6',
    payment_amount: '$80 - $100 / hr',
    compensation_type: 'hourly',
    min_amount: 80,
    max_amount: 100,
    currency: 'USD',
    priority: 9,
    is_featured: true,
    is_local_business: false,
    posted_at: '2026-11-29',
    origin_url: 'https://turing.com/jobs/ai/multi-agent-engineer-103',
    short_description: 'Architect autonomous LLM agent workflows using LangGraph and n8n.',
    overview: 'Design, orchestrate and deploy enterprise autonomous agents that perform cross-platform data synchronization and customer support triage.',
    responsibilities: 'Build stateful multi-agent graphs | Integrate tool-calling and memory backends | Implement human-in-the-loop approval gates',
    deliverables: 'Tested multi-agent orchestration workflow | OpenAPI schema integration | Unit & integration tests',
    requirements: 'Strong Python & TypeScript background | Experience with tool calling and vector stores',
    proof_spec: 'GitHub repo demonstrating agent workflow | Architecture diagram and trace logs',
    company: 'Turing Enterprise AI',
    level: 'Expert',
    opportunity_door: 'Digital Gigs',
    internal_status: 'REVIEW_PENDING',
    verification_status: 'ACTIVE',
    publication_status: 'UNPUBLISHED',
    canonical_url: 'https://turing.com/jobs/ai/multi-agent-engineer-103',
    last_checked_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'c0000000-0000-0000-0000-000000000004',
    source_id: 'b0000000-0000-0000-0000-000000000003',
    source_name: 'Aligner',
    external_gig_id: 'ALI-M3-104',
    title: 'AI Safety & Factuality Evaluator',
    track_id: 'M3',
    payment_amount: '$30 / hr',
    compensation_type: 'hourly',
    min_amount: 30,
    max_amount: 30,
    currency: 'USD',
    priority: 5,
    is_featured: false,
    is_local_business: false,
    posted_at: '2026-11-29',
    origin_url: 'https://aligner.work/gigs/ai-safety-eval-104',
    short_description: 'Evaluate LLM response factuality and red-team safety guidelines.',
    overview: 'Review model outputs across tricky domain tasks, verifying factual citations, hallucination flags, and compliance with safety policies.',
    responsibilities: 'Score model answers on 5 evaluation criteria | Flag subtle hallucinations and unsupported claims | Provide ground-truth corrections',
    deliverables: '15 evaluated prompts per hour | Detailed explanation logs for discrepancies',
    requirements: 'Native English fluency | High attention to detail | Familiarity with fact-checking',
    proof_spec: 'Completed sample evaluation task | Quality score above 95%',
    company: 'Aligner AI Ops',
    level: 'Beginner',
    opportunity_door: 'Digital Gigs',
    internal_status: 'ANALYZER_PENDING',
    verification_status: 'ACTIVE',
    publication_status: 'UNPUBLISHED',
    canonical_url: 'https://aligner.work/gigs/ai-safety-eval-104',
    last_checked_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'c0000000-0000-0000-0000-000000000006',
    source_id: 'b0000000-0000-0000-0000-000000000001',
    source_name: 'Micro1',
    external_gig_id: 'MIC-M2-106',
    title: 'Generative Brand Asset Designer',
    track_id: 'M2',
    payment_amount: '$600 fixed',
    compensation_type: 'fixed',
    min_amount: 600,
    max_amount: 600,
    currency: 'USD',
    priority: 7,
    is_featured: false,
    is_local_business: false,
    posted_at: '2026-11-26',
    origin_url: 'https://www.micro1.ai/jobs/brand-asset-designer-106',
    short_description: 'Design brand identity kits and marketing assets using Midjourney & Figma.',
    overview: 'Craft cohesive visual kits for modern tech startups using Midjourney, Illustrator and Figma.',
    responsibilities: 'Generate on-brand 3D illustrations | Design logo marks and typography pairings | Export web-ready SVG and PNG',
    deliverables: 'Complete brand design guide | 12 high-resolution social template graphics | Vector source files',
    requirements: 'Figma mastery | Strong Midjourney prompting skills | Portfolio of branding work',
    proof_spec: 'Figma design file link | Before/after prompt generation case study',
    company: 'Micro1 Studio',
    level: 'Intermediate',
    opportunity_door: 'Digital Gigs',
    internal_status: 'PUBLISHED',
    verification_status: 'ACTIVE',
    publication_status: 'LIVE',
    canonical_url: 'https://www.micro1.ai/jobs/brand-asset-designer-106',
    published_at: new Date().toISOString(),
    last_checked_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'c0000000-0000-0000-0000-000000000007',
    source_id: 'b0000000-0000-0000-0000-000000000002',
    source_name: 'Mercor',
    external_gig_id: 'MER-M5-107',
    title: 'AI-Powered Growth & Outreach Specialist',
    track_id: 'M5',
    payment_amount: '$40 / hr',
    compensation_type: 'hourly',
    min_amount: 40,
    max_amount: 40,
    currency: 'USD',
    priority: 4,
    is_featured: false,
    is_local_business: false,
    posted_at: '2026-11-25',
    origin_url: 'https://mercor.com/opportunities/growth-specialist-107',
    short_description: 'Design automated outbound campaigns using Clay, Instantly, and AI personalization.',
    overview: 'Build high-conversion B2B outbound workflows that enrich prospect lists and generate customized outreach messaging.',
    responsibilities: 'Set up Clay prospect enrichment tables | Write AI personalization prompts | Monitor deliverability and reply rates',
    deliverables: 'Configured outbound pipeline | 500 qualified verified leads | Sequence analytics report',
    requirements: 'Experience with Clay, Apollo, or Instantly | Solid B2B copywriting ability',
    proof_spec: 'Campaign dashboard screenshot | Sample personalized email copy',
    company: 'Mercor Growth Team',
    level: 'Intermediate',
    opportunity_door: 'Digital Gigs',
    internal_status: 'PUBLISHED',
    verification_status: 'ACTIVE',
    publication_status: 'LIVE',
    canonical_url: 'https://mercor.com/opportunities/growth-specialist-107',
    published_at: new Date().toISOString(),
    last_checked_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'c0000000-0000-0000-0000-000000000008',
    source_id: 'b0000000-0000-0000-0000-000000000005',
    source_name: 'Turing',
    external_gig_id: 'TUR-M4-108',
    title: 'Python AI Backend Developer',
    track_id: 'M4',
    payment_amount: '$70 / hr',
    compensation_type: 'hourly',
    min_amount: 70,
    max_amount: 70,
    currency: 'USD',
    priority: 3,
    is_featured: false,
    is_local_business: false,
    posted_at: '2026-11-15',
    origin_url: 'https://turing.com/jobs/ai/python-backend-closed-108',
    short_description: 'Build Fastify and FastAPI microservices for LLM streaming responses.',
    overview: 'Position has been filled by client. Preserved in Recently Closed archive.',
    responsibilities: 'Maintain legacy API endpoints | Scale streaming response throughput',
    deliverables: 'FastAPI service bundle',
    requirements: 'Python 3.12 | AsyncIO',
    proof_spec: 'GitHub repository archive',
    company: 'Turing Client Inc',
    level: 'Expert',
    opportunity_door: 'Digital Gigs',
    internal_status: 'ARCHIVED',
    verification_status: 'STOPPED',
    publication_status: 'RECENTLY_CLOSED',
    canonical_url: 'https://turing.com/jobs/ai/python-backend-closed-108',
    last_checked_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'c0000000-0000-0000-0000-000000000010',
    source_id: 'b0000000-0000-0000-0000-000000000004',
    source_name: 'Trainplex',
    external_gig_id: 'TRN-M2-110',
    title: 'Creative AI Concept Artist',
    track_id: 'M2',
    payment_amount: null,
    compensation_type: null,
    min_amount: null,
    max_amount: null,
    currency: 'USD',
    priority: 1,
    is_featured: false,
    is_local_business: false,
    posted_at: '2026-11-29',
    origin_url: 'https://trainplex.ai/careers/concept-artist-110',
    short_description: 'Generate architectural and character concepts using generative diffusion.',
    overview: 'Compensation not disclosed in public posting. Must show as Not disclosed.',
    responsibilities: 'Generate mood boards and concept sketches | Refine assets based on art director notes',
    deliverables: '10 high-resolution concept boards',
    requirements: 'Strong artistic fundamentals',
    proof_spec: 'ArtStation portfolio link',
    company: 'Trainplex Creative',
    level: 'Intermediate',
    opportunity_door: 'Digital Gigs',
    internal_status: 'ANALYZER_PENDING',
    verification_status: 'ACTIVE',
    publication_status: 'UNPUBLISHED',
    canonical_url: 'https://trainplex.ai/careers/concept-artist-110',
    last_checked_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

// Live start: 0 gigs for real discovery runs
export const INITIAL_GIGS: Gig[] = [];

// Sample AI validation runs
export const SAMPLE_AI_RUNS: AiValidationRun[] = [
  {
    id: 'd0000000-0000-0000-0000-000000000001',
    gig_id: 'c0000000-0000-0000-0000-000000000001',
    stage: 1,
    status: 'passed',
    confidence: 0.98,
    evidence: 'Exact text match on external portal: "Currently accepting applications for Full-Stack AI Builder. Rate $65/hr."',
    result_json: { module: 'M4', open: true, compensation_matched: true },
    created_at: new Date().toISOString(),
  },
  {
    id: 'd0000000-0000-0000-0000-000000000002',
    gig_id: 'c0000000-0000-0000-0000-000000000001',
    stage: 2,
    status: 'passed',
    confidence: 0.97,
    evidence: 'Permitted re-check confirms active status. Referral URL https://www.micro1.ai/jobs?ref=upshift_talent matches opportunity door.',
    result_json: { module: 'M4', active: true, referral_valid: true },
    created_at: new Date().toISOString(),
  },
  {
    id: 'd0000000-0000-0000-0000-000000000003',
    gig_id: 'c0000000-0000-0000-0000-000000000003',
    stage: 1,
    status: 'passed',
    confidence: 0.94,
    evidence: 'Listing contains active submit form: "Apply for Multi-Agent Systems Engineer. Hourly compensation $80-$100/hr."',
    result_json: { module: 'M6', open: true, compensation_matched: true },
    created_at: new Date().toISOString(),
  },
  {
    id: 'd0000000-0000-0000-0000-000000000004',
    gig_id: 'c0000000-0000-0000-0000-000000000003',
    stage: 2,
    status: 'passed',
    confidence: 0.95,
    evidence: 'Second AI validation verified opportunity is open and accepts candidate submissions. Referral ID verified.',
    result_json: { module: 'M6', active: true, referral_present: true },
    created_at: new Date().toISOString(),
  },
  {
    id: 'd0000000-0000-0000-0000-000000000005',
    gig_id: 'c0000000-0000-0000-0000-000000000004',
    stage: 1,
    status: 'passed',
    confidence: 0.91,
    evidence: 'Portal shows active recruitment batch: "AI Safety Evaluator - Hourly pay $30/hr."',
    result_json: { module: 'M3', open: true },
    created_at: new Date().toISOString(),
  },
];

export const INITIAL_AI_RUNS: AiValidationRun[] = [];

// Sample Referral records
export const SAMPLE_REFERRALS: ReferralRecord[] = [
  {
    id: 'e0000000-0000-0000-0000-000000000001',
    gig_id: 'c0000000-0000-0000-0000-000000000001',
    analyzer_id: 'a0000000-0000-0000-0000-000000000002',
    referral_id: 'REF-MIC-101',
    referral_url: 'https://www.micro1.ai/jobs/full-stack-ai-builder-101?ref=upshift_talent',
    referral_applicable: 'Yes',
    referral_requirement: 'Optional',
    terms_confirmed: true,
    analyzer_notes: 'Verified portal account. Referral ID generated directly through talent partner dashboard.',
    evidence_note: 'Attribution active in Micro1 partner portal.',
    submitted_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'e0000000-0000-0000-0000-000000000002',
    gig_id: 'c0000000-0000-0000-0000-000000000003',
    analyzer_id: 'a0000000-0000-0000-0000-000000000002',
    referral_id: 'REF-TUR-103',
    referral_url: 'https://turing.com/referral/upshift_dev?job_id=103',
    referral_applicable: 'Yes',
    referral_requirement: 'Mandatory',
    terms_confirmed: true,
    analyzer_notes: 'Logged into Turing recruiter affiliate hub. Referral link generated for multi-agent engineer role.',
    evidence_note: 'Referral terms confirmed compliance with UpShift publishing policy.',
    submitted_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

export const INITIAL_REFERRALS: ReferralRecord[] = [];

// In-Memory store class for seamless persistence across server requests
class AppStore {
  private profiles: UserProfile[] = [...INITIAL_PROFILES];
  private sources: Source[] = [...INITIAL_SOURCES];
  private gigs: Gig[] = [];
  private aiRuns: AiValidationRun[] = [];
  private referrals: ReferralRecord[] = [];
  private reviews: ReviewRecord[] = [];
  private auditLogs: AuditLog[] = [];
  private clicks: GigClick[] = [];
  private sourceFetchLogs: SourceFetchLog[] = [];

  constructor() {
    this.enrichGigs();
  }

  public clearAllGigs() {
    this.gigs = [];
    this.aiRuns = [];
    this.referrals = [];
    this.reviews = [];
    this.clicks = [];
  }

  public seedSampleGigs(gigs: Gig[], runs: AiValidationRun[] = [], refs: ReferralRecord[] = []) {
    this.gigs = [...gigs];
    this.aiRuns = [...runs];
    this.referrals = [...refs];
    this.enrichGigs();
  }

  private enrichGigs() {
    for (const gig of this.gigs) {
      const source = this.sources.find(s => s.id === gig.source_id);
      if (source) gig.source_name = source.name;
      gig.latest_ai_stage1 = this.aiRuns.find(r => r.gig_id === gig.id && r.stage === 1) || null;
      gig.latest_ai_stage2 = this.aiRuns.find(r => r.gig_id === gig.id && r.stage === 2) || null;
      gig.referral_record = this.referrals.find(r => r.gig_id === gig.id) || null;
    }
  }

  // Profiles & Auth
  getProfiles(): UserProfile[] {
    return [...this.profiles];
  }

  getProfileByRole(role: string): UserProfile | undefined {
    return this.profiles.find(p => p.role === role);
  }

  getProfileById(id: string): UserProfile | undefined {
    return this.profiles.find(p => p.id === id);
  }

  // Sources
  getSources(): Source[] {
    return [...this.sources];
  }

  getSourceById(id: string): Source | undefined {
    return this.sources.find(s => s.id === id);
  }

  toggleSourceEnabled(id: string, enabled: boolean): Source | undefined {
    const source = this.sources.find(s => s.id === id);
    if (source) {
      source.enabled = enabled;
      source.updated_at = new Date().toISOString();
      this.logAudit(null, 'ADMIN', 'TOGGLE_SOURCE', 'source', id, { enabled });
    }
    return source;
  }

  updateSourceHealth(
    id: string,
    patch: {
      source_status: SourceStatus;
      error_details: string | null;
      last_fetched_at: string;
      last_successful_run?: string | null;
      settings_json?: Record<string, unknown>;
    }
  ): Source | undefined {
    const source = this.sources.find(s => s.id === id);
    if (source) {
      source.source_status = patch.source_status;
      source.error_details = patch.error_details;
      source.last_fetched_at = patch.last_fetched_at;
      if (patch.last_successful_run !== undefined) {
        source.last_successful_run = patch.last_successful_run;
      }
      if (patch.settings_json !== undefined) {
        source.settings_json = patch.settings_json;
      }
      source.updated_at = patch.last_fetched_at;
    }
    return source;
  }

  recordSourceFetchLog(log: Omit<SourceFetchLog, 'id'>): SourceFetchLog {
    const entry: SourceFetchLog = {
      ...log,
      id: `sfl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    };
    this.sourceFetchLogs.unshift(entry);
    if (this.sourceFetchLogs.length > 100) {
      this.sourceFetchLogs.length = 100;
    }
    return entry;
  }

  getSourceFetchLogs(sourceId?: string): SourceFetchLog[] {
    if (sourceId) {
      return this.sourceFetchLogs.filter(l => l.source_id === sourceId);
    }
    return [...this.sourceFetchLogs];
  }

  // Gigs
  getGigs(): Gig[] {
    this.enrichGigs();
    return [...this.gigs];
  }

  getLivePublicGigs(): Gig[] {
    return this.getGigs().filter(g => g.publication_status === 'LIVE');
  }

  getRecentlyClosedGigs(): Gig[] {
    return this.getGigs().filter(g => g.publication_status === 'RECENTLY_CLOSED');
  }

  getGigById(id: string): Gig | undefined {
    this.enrichGigs();
    return this.gigs.find(g => g.id === id);
  }

  // Analyzer queue: gigs ready for analyzer
  getAnalyzerQueue(): Gig[] {
    return this.getGigs().filter(g =>
      ['ANALYZER_PENDING', 'ANALYZER_IN_PROGRESS', 'DISCOVERED'].includes(g.internal_status)
    );
  }

  // Reviewer queue: gigs that completed Stage 2
  getReviewerQueue(): Gig[] {
    return this.getGigs().filter(g =>
      ['REVIEW_PENDING', 'APPROVED', 'NEEDS_REVIEW'].includes(g.internal_status)
    );
  }

  // Submit referral info by Analyzer
  submitAnalyzerReferral(
    gigId: string,
    analyzerId: string,
    data: {
      referral_id?: string;
      referral_url?: string;
      referral_applicable: 'Yes' | 'No' | 'Unclear';
      referral_requirement: 'Mandatory' | 'Optional';
      terms_confirmed: boolean;
      analyzer_notes?: string;
      evidence_note?: string;
    }
  ): { referral: ReferralRecord; gig: Gig } {
    const gig = this.getGigById(gigId);
    if (!gig) throw new Error('Gig not found');

    const existingIdx = this.referrals.findIndex(r => r.gig_id === gigId);
    const referralRecord: ReferralRecord = {
      id: existingIdx >= 0 ? this.referrals[existingIdx].id : `e0000000-0000-0000-0000-${Date.now().toString().slice(-12)}`,
      gig_id: gigId,
      analyzer_id: analyzerId,
      referral_id: data.referral_id || null,
      referral_url: data.referral_url || null,
      referral_applicable: data.referral_applicable,
      referral_requirement: data.referral_requirement,
      terms_confirmed: data.terms_confirmed,
      analyzer_notes: data.analyzer_notes || null,
      evidence_note: data.evidence_note || null,
      submitted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    if (existingIdx >= 0) {
      this.referrals[existingIdx] = referralRecord;
    } else {
      this.referrals.push(referralRecord);
    }

    // Status transition: ANALYZER_SUBMITTED -> AI_STAGE_2_PROCESSING
    gig.internal_status = 'ANALYZER_SUBMITTED';
    gig.assigned_analyzer_id = analyzerId;
    gig.updated_at = new Date().toISOString();

    this.logAudit(analyzerId, 'ANALYZER', 'SUBMIT_REFERRAL', 'gig', gigId, {
      referral_id: data.referral_id,
      applicable: data.referral_applicable,
    });

    return { referral: referralRecord, gig };
  }

  // Record AI validation run
  recordAiRun(run: Omit<AiValidationRun, 'id' | 'created_at'>): AiValidationRun {
    const newRun: AiValidationRun = {
      ...run,
      id: `d0000000-0000-0000-0000-${Date.now().toString().slice(-12)}`,
      created_at: new Date().toISOString(),
    };
    this.aiRuns.push(newRun);
    return newRun;
  }

  // Update gig status
  updateGigStatus(
    gigId: string,
    internalStatus: WorkflowStatus,
    verificationStatus: VerificationStatus,
    publicationStatus?: PublicationStatus
  ): Gig | undefined {
    const gig = this.getGigById(gigId);
    if (gig) {
      gig.internal_status = internalStatus;
      gig.verification_status = verificationStatus;
      if (publicationStatus) gig.publication_status = publicationStatus;
      gig.updated_at = new Date().toISOString();
    }
    return gig;
  }

  // Reviewer actions: approve, reject, pause, stop, publish
  performReviewerAction(
    gigId: string,
    reviewerId: string,
    action: 'approve' | 'reject' | 'pause' | 'stop' | 'publish',
    comments?: string,
    edits?: Partial<Gig>
  ): Gig {
    const gig = this.getGigById(gigId);
    if (!gig) throw new Error('Gig not found');

    if (edits) {
      if (edits.title) gig.title = edits.title;
      if (edits.track_id) gig.track_id = edits.track_id;
      if (edits.payment_amount !== undefined) gig.payment_amount = edits.payment_amount;
      if (edits.min_amount !== undefined) gig.min_amount = edits.min_amount;
      if (edits.max_amount !== undefined) gig.max_amount = edits.max_amount;
    }

    const reviewRecord: ReviewRecord = {
      id: `rev-${Date.now()}`,
      gig_id: gigId,
      reviewer_id: reviewerId,
      action: action === 'publish' ? 'approve' : action,
      review_status: action.toUpperCase(),
      comments: comments || null,
      changes_made: edits || null,
      reviewed_at: new Date().toISOString(),
    };
    this.reviews.push(reviewRecord);

    if (action === 'approve') {
      gig.internal_status = 'APPROVED';
      gig.publication_status = 'PUBLISH_READY';
      gig.approved_by_reviewer_id = reviewerId;
    } else if (action === 'reject') {
      gig.internal_status = 'REJECTED';
      gig.publication_status = 'UNPUBLISHED';
    } else if (action === 'pause') {
      gig.verification_status = 'PAUSED';
      gig.internal_status = 'BLOCKED';
    } else if (action === 'stop') {
      gig.verification_status = 'STOPPED';
      gig.internal_status = 'ARCHIVED';
      gig.publication_status = 'RECENTLY_CLOSED';
    } else if (action === 'publish') {
      gig.internal_status = 'PUBLISHED';
      gig.publication_status = 'LIVE';
      gig.published_at = new Date().toISOString();
      gig.approved_by_reviewer_id = reviewerId;
    }

    gig.updated_at = new Date().toISOString();

    this.logAudit(reviewerId, 'REVIEWER', action.toUpperCase(), 'gig', gigId, {
      comments,
      new_status: gig.internal_status,
      pub_status: gig.publication_status,
    });

    return gig;
  }

  // Record /go/[gig_id] Click
  recordClick(gigId: string, destinationUrl: string, userAgent?: string, ip?: string): GigClick {
    const gig = this.getGigById(gigId);
    const click: GigClick = {
      id: `clk-${Date.now()}`,
      gig_id: gigId,
      source_id: gig?.source_id,
      destination_url: destinationUrl,
      user_agent: userAgent || 'Mozilla/5.0',
      user_ip_hash: ip || '127.0.0.1',
      clicked_at: new Date().toISOString(),
    };
    this.clicks.push(click);
    return click;
  }

  // Audit Logs
  logAudit(
    actorId: string | null,
    actorRole: string,
    action: string,
    entityType: string,
    entityId: string,
    details: Record<string, unknown>
  ): AuditLog {
    const log: AuditLog = {
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      actor_id: actorId,
      actor_role: actorRole,
      action,
      entity_type: entityType,
      entity_id: entityId,
      details,
      created_at: new Date().toISOString(),
    };
    this.auditLogs.unshift(log);
    return log;
  }

  getAuditLogs(): AuditLog[] {
    return [...this.auditLogs];
  }

  getClicks(): GigClick[] {
    return [...this.clicks];
  }
}

// Global singleton instance
export const appStore = new AppStore();
