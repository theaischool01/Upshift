# UpShift — AI-Powered Gig Discovery, Analysis, Verification & Publishing Platform

An enterprise-grade, full-stack Next.js and Supabase platform that discovers gigs from five external job sources, processes them through two automated AI validation stages and two human-controlled back-office stages, and publishes verified opportunities for learners.

> **Core Philosophy**: Discovery is automated. Verification is evidence-based. Publishing remains an audited human decision.

---

## 1. Project Overview

UpShift implements an end-to-end publishing pipeline:
```
Five Sources (Micro1, Mercor, Aligner, Trainplex, Turing)
    ↓
Automated Gig Fetching (n8n scheduled daily at 06:00 / manual trigger)
    ↓
AI Validation – Stage 1 (19 CSV fields extracted, M1–M6 track classification, confidence & evidence)
    ↓
Supabase Staging Database (gigs table staged in ANALYZER_PENDING)
    ↓
Human Analyzer Login (/login → /backoffice/analyzer)
    ↓
Analyzer Opens Original Gig on External Portal ("OPEN ORIGINAL GIG" in new browser tab)
    ↓
Human-Controlled Portal Account / Referral ID Process (No bot account creation/submissions)
    ↓
Analyzer Submits Referral Information (referral_records, audit log)
    ↓
AI Validation – Stage 2 (Permitted recheck of source portal, referral verification, availability check)
    ↓
Human Reviewer Login (/login → /backoffice/reviewer)
    ↓
Manual Review and Approval (Queue sorted by lowest confidence first, edit details, approve/reject/pause/stop)
    ↓
Final Pre-Publish Verification (12-point server-side validation gate)
    ↓
Publish (status: LIVE, publication event dispatched)
    ↓
Public UpShift Opportunities Page (Live count, search, 4 doors, M1-M6 filters, /go/[id] tracked apply)
```

---

## 2. Technology Stack

- **Frontend & Full-Stack**: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS
- **Database & Storage**: Supabase (PostgreSQL 15+), Supabase Auth, Row Level Security (RLS)
- **Automation**: n8n (7 modular workflows with JSON exports and local testable simulation runner)
- **AI Engine**: Configurable provider (Groq / Gemini / Claude) for structured JSON extraction & verification
- **Deployment**: Next.js deployable directly to Vercel

---

## 3. Installation

Clone the repository and install dependencies:

```bash
git clone https://github.com/your-username/upshift.git
cd upshift
npm install
```

---

## 4. Supabase Configuration

1. Create a new Supabase project at [https://supabase.com](https://supabase.com).
2. Obtain your **Project URL**, **Anon Key**, and **Service Role Key** from **Project Settings → API**.
3. Create `.env.local` in the project root:
```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

---

## 5. Database Migrations

Apply the version-controlled SQL migrations located in `db/supabase_migrations/` in order:

1. `001_initial_schema.sql` — Creates the 17 logical tables, foreign keys, indexes, and constraints.
2. `002_rls_and_policies.sql` — Enables RLS and sets up role-based security policies for public learners, analyzers, and reviewers.
3. `003_seed_data.sql` — Seeds the 5 sources (`Micro1`, `Mercor`, `Aligner`, `Trainplex`, `Turing`), demo accounts, and 13 scenario test gigs.

---

## 6. Authentication and Role Setup

Back-office access uses role-based authentication (`/login`):

- **System Administrator** (`admin@upshift.local`): Full access to sources, workflows, queues, and CSV exports.
- **Human Analyzer** (`analyzer@upshift.local`): Access to Initial Review Queue, external portal verification, and referral submission. Cannot publish gigs.
- **Human Reviewer** (`reviewer@upshift.local`): Access to Stage 2 review queue, edit details, approve, reject, pause, stop, and execute the 12-gate publication engine.

---

## 7. Environment Variables

See `.env.example` for all configurable keys:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `LLM_API_KEY` (Groq, Gemini, or Anthropic)
- `TELEGRAM_CHAT_ID` / `TELEGRAM_BOT_TOKEN`

---

## 8. AI Provider Configuration

AI extraction and verification logic is centralized in `src/services/ai/`:
- `stage1.ts`: Extracts the exact 19 CSV fields and classifies into M1–M6 tracks.
- `stage2.ts`: Re-checks source availability, confirms open application window, and validates referral destination.

---

## 9. n8n Configuration

The 7 modular n8n workflows are available in `n8n/workflows/`:
1. `workflow_1_source_fetching.json`
2. `workflow_2_ai_stage1_extraction.json`
3. `workflow_3_deduplication.json`
4. `workflow_4_ai_stage2_verification.json`
5. `workflow_5_pre_publish_gate.json`
6. `workflow_6_daily_health_sweep.json`
7. `workflow_7_notifications.json`

Import these JSON files directly into your n8n workspace or run the interactive simulation in `/backoffice/workflows`.

---

## 10. The Five Sources

Configured in `src/services/sources/`:
- **Micro1**: AI Engineer & Next.js talent board (`official_api`)
- **Mercor**: AI talent and research network (`public_page`, robots-respecting)
- **Aligner**: AI alignment, safety & RLHF evaluation (`official_api`)
- **Trainplex**: Model training & reasoning benchmark curation (`public_rss`)
- **Turing**: Autonomous multi-agent systems & AI dev placement (`official_api`)

Strict compliance rule: No login bypass, CAPTCHA bypass, paywall bypass, or automated form filling.

---

## 11. Running the Complete System Locally

### Run Development Server:
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

- Public Opportunities: `http://localhost:3000/opportunities`
- Recently Closed Archive: `http://localhost:3000/opportunities/closed`
- Back-Office Sign In: `http://localhost:3000/login`
- Analyzer Queue: `http://localhost:3000/backoffice/analyzer/queue`
- Reviewer Queue: `http://localhost:3000/backoffice/reviewer/queue`
- Source Management: `http://localhost:3000/backoffice/sources`
- Workflows Simulation: `http://localhost:3000/backoffice/workflows`
- Audit History: `http://localhost:3000/backoffice/audit`

### Run Automated Test Suite:
```bash
npm test
```
All 19 tests across the 7 suites pass with 100% success.

### Build Production Bundle:
```bash
npm run build
```
Creates an optimized production build deployable directly to Vercel.

---

## 12. Exact 19-Column CSV Data Contract

Export via `/api/csv/export?scope=approved` or through the Back-Office UI.
Header order is strictly guaranteed:
1. `external_gig_id`
2. `title`
3. `track_id`
4. `payment_amount`
5. `compensation_type`
6. `min_amount`
7. `max_amount`
8. `currency`
9. `priority`
10. `is_featured`
11. `is_local_business`
12. `posted_at`
13. `origin_url`
14. `short_description`
15. `overview`
16. `responsibilities`
17. `deliverables`
18. `requirements`
19. `proof_spec`
