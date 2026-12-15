# UpShift — AI-Powered Freelance Gig Discovery, Classification, Verification & Publishing Platform

A full-stack **Next.js 15.5 + Supabase + Groq/Gemini** platform that discovers live freelance and AI-training gigs across **17 sources (~3,430+ live opportunities)**, deduplicates before spending LLM tokens, classifies fresh gigs in **20-gig AI batches** using the strict **UpShift `M1–M6` + `Unclassified` rubric**, monitors crawler health and live-gig availability daily, routes listings through a **role-protected Human Analyzer → Human Reviewer** pipeline, and publishes verified gigs to a public learner board with external source names hidden and click-tracked direct redirects.

> **Core Philosophy:** Discovery is automated. Verification is evidence-based. Publishing remains an audited human decision.

---

## 1. End-to-End Platform Pipeline

```text
17 Sources (16 Live Marketplaces + Source #6 Google Sheets / CSV)
    ↓
Staggered Daily Automation (Vercel Crons: 05:30 AM IST Health Check · 06:00–06:30 AM IST Discovery)
    ↓
Hybrid Layer 1 (JSON / RSS / SSR / JSON-LD APIs) → Layer 2 (Puppeteer + @sparticuz/chromium)
    ↓
Source Health Anomaly Detection + Option-B Auto-Close Reconciliation
    ↓
Deduplication Check FIRST (origin_url / external_gig_id → 0 LLM tokens on duplicates)
    ↓
20-Gig Batched AI Stage 1 Classification (Groq Primary → Gemini Fallback → Weighted Rubric Rules)
    ↓
Supabase Staging Database (ANALYZER_PENDING · Engine Badge · 19-Column CSV Contract)
    ↓
Human Analyzer Workspace (/backoffice/analyzer/queue & /gig/[id])
  • Inspects live origin portal ("OPEN ORIGINAL GIG")
  • Optional inline edits & one-click "Re-classify Fallback with AI" (/api/ai/reclassify)
  • Records referral attribution (deterministic mandatory-referral check; no AI Stage 2)
    ↓
Human Reviewer Workspace (/backoffice/reviewer/queue & /gig/[id])
  • Strictly isolates post-Analyzer & flagged-LIVE records (zero ANALYZER_PENDING leaks)
  • Approve / Reject / Pause / Stop (mandatory audit comment)
  • 10-Point Deterministic Pre-Publish Gate → Publish to LIVE
    ↓
Public Learner Portal (/opportunities · /opportunities/[id] · /opportunities/closed)
  • External source board names strictly hidden
  • /go/[id] logs click attribution (gig_clicks) → HTTP 302 live redirect | HTTP 410 Gone if closed
    ↓
Daily AI Live-Gig Health Check (05:30 AM IST · /api/gigs/health-check)
  • Visits every LIVE URL → ACTIVE / PAUSED / STOPPED / NEEDS_REVIEW
```

---

## 2. Technology Stack

- **Web Framework:** Next.js 15.5.29 (App Router), React 19, TypeScript 5.7, Tailwind CSS 3
- **Database & Auth:** Supabase PostgreSQL (17 tables + Row Level Security), Supabase Auth (HTTP-only JWT cookies), Next.js Edge RBAC `middleware.ts`
- **Hybrid Crawling:** Direct Portal JSON/RSS/SSR/JSON-LD APIs (`Layer 1`) + `puppeteer-core` & `@sparticuz/chromium` (`Layer 2`) + Google Sheets / CSV (`Source #6`)
- **AI Engine:** Groq Cloud (`openai/gpt-oss-120b`, Primary) → Google Gemini (`gemini-3.8-flash`, Fallback) → Weighted Word-Boundary Rubric (`rules_fallback`) with `429`/`503` `Retry-After` pacing
- **Scheduling & Deployment:** Vercel Serverless Functions + 17 staggered daily IST crons (`vercel.json`)
- **Testing:** Node Test Runner (`tests/upshift.test.ts` — 24 unit/integration tests) + Playwright E2E (`e2e/*.spec.ts` — 10 live end-to-end tests)

---

## 3. Configured Sources (17 Total · ~3,430+ Live Gigs)

- **5 Original AI-Training & Tech Platforms (~1,520 gigs):** Micro1, Mercor Work, Turing Work, Alignerr, TrainPlex
- **11 Extended Full-Depth Marketplaces (~1,911 gigs):** We Work Remotely (8 RSS feeds), Freelancer.com, Wellfound (11 Apollo SSR pages), Internshala (WFH), Braintrust, PeoplePerHour, RemoteOK, Arc.dev, Dribbble Jobs, RWS / OneForma, ProBlogger Jobs
- **Source #6 (Manual Admin Curated):** Google Sheets Share URL or direct `.csv` upload (`/api/sources/import-csv`)

*Strict compliance rule: No login bypass, CAPTCHA bypass, WAF bypass, or automated account form filling.*

---

## 4. Installation & Local Setup

```bash
git clone https://github.com/theaischool01/Upshift.git
cd Upshift
npm install
```

Create `.env.local` in the project root (see `.env.example`):

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
GROQ_API_KEY=your-groq-key
GROQ_MODEL=openai/gpt-oss-120b
GEMINI_API_KEY=your-gemini-key
GEMINI_MODEL=gemini-3.8-flash
CRON_SECRET=your-optional-cron-secret

# Optional: enables authenticated Playwright E2E tests (never committed)
E2E_ADMIN_EMAIL=your-admin@example.com
E2E_ADMIN_PASSWORD=your-admin-password
```

Apply SQL migrations in `db/supabase_migrations/` in order (`001_initial_schema.sql` → `002_rls_and_policies.sql` → `003_seed_data.sql` → `004_grant_permissions.sql`).

### Run Locally

```bash
npm run dev
```

- Public Opportunities Board: `http://localhost:3000/opportunities`
- Recently Closed Archive: `http://localhost:3000/opportunities/closed`
- Back-Office Sign In: `http://localhost:3000/login`
- Sources & Health Console: `http://localhost:3000/backoffice/sources`
- Analyzer Queue: `http://localhost:3000/backoffice/analyzer/queue`
- Reviewer Queue: `http://localhost:3000/backoffice/reviewer/queue`
- Automation & Jobs: `http://localhost:3000/backoffice/workflows`
- Live Audit Trail: `http://localhost:3000/backoffice/audit`

---

## 5. Automated Testing & Verified E2E Results

### Commands

```bash
# Unit & domain workflow suite (24 tests across 7 suites)
npm test

# Complete Playwright E2E suite against localhost:3000
npm run test:e2e

# Complete Playwright E2E suite against live Vercel production deployment
PLAYWRIGHT_BASE_URL=https://upshift-gigs-alpha.vercel.app npm run test:e2e
# PowerShell:
# $env:PLAYWRIGHT_BASE_URL='https://upshift-gigs-alpha.vercel.app'; npm run test:e2e

# Interactive Playwright UI runner
npm run test:e2e:ui

# TypeScript & secret-hygiene verification
npx tsc --noEmit
npm run verify:secrets
```

### Live Verification Summary *(Verified on `https://upshift-gigs-alpha.vercel.app`)*

| Verification Layer | Command / Suite | Result |
| :--- | :--- | :---: |
| **Playwright E2E Suite** | `e2e/*.spec.ts` (4 suites, live production) | **10 / 10 Passed (0 Failed)** |
| **Unit & Integration Suite** | `npm test` (`tests/upshift.test.ts`, 7 suites) | **24 / 24 Passed (0 Failed)** |
| **TypeScript Type Check** | `npx tsc --noEmit` | **0 Errors** |
| **Production Build** | `npm run build` | **Passed** |
| **Secret Hygiene Check** | `npm run verify:secrets` | **Passed** |

### Detailed Playwright E2E Coverage (10 / 10 Passed Live)

| # | Suite & Scenario | What Was Verified End-to-End | Status |
| :-: | :--- | :--- | :---: |
| 1 | **`e2e/backoffice-workflow.spec.ts`** — Authenticated Admin Back-Office Walkthrough | `/login` sign-in → `/backoffice/sources` (17 sources, Google Sheet/CSV import, Live-Gig Health Check) → `/backoffice/analyzer/queue` (17-source, `M1–M6` + `Unclassified`, & `Groq`/`Gemini`/`Rules` AI Engine filters) → `/backoffice/reviewer/queue` (zero `ANALYZER_PENDING` leaks) → `/backoffice/audit` (live Supabase logs) → `/backoffice/workflows` (`05:30 AM` & `06:00–06:30 AM IST`) → `/api/csv/export` (**exact 19-column CSV header**) | ✅ Passed |
| 2 | **`e2e/full-lifecycle.spec.ts`** — Complete Self-Cleaning Gig Lifecycle | Full live round-trip with automatic cleanup: **Source #6 CSV Ingest + AI Stage 1** → **Deduplication-First (0 tokens on duplicate)** → **Analyzer Detail + AI Engine Badge + Inline Edit (`$75 / hr`)** → **Mandatory Referral Gate (`400` on missing required referral) + Valid Submit** → **Reviewer Approve + 10-Point Pre-Publish Gate → Publish `LIVE`** → **Public `/opportunities/[id]` + Source Confidentiality + `/go/[id]` `302` redirect to referral URL** → **Reviewer `stop` → `/opportunities/[id]` `404` + `/go/[id]` `410 Gone` + visible on `/opportunities/closed`** → **Source Enable/Disable Persistence Round-Trip** → **Synthetic test data cleaned up** | ✅ Passed |
| 3 | **`e2e/public-portal.spec.ts`** — Root Redirect & Opportunity Doors | Root `/` redirects cleanly to `/opportunities` and renders `Live Verified Gigs` + all 4 Opportunity Doors (`Digital Gigs`, `Startups`, `Local Businesses`, `Ideas`) | ✅ Passed |
| 4 | **`e2e/public-portal.spec.ts`** — Door Isolation | `Startups`, `Local Businesses`, and `Ideas` display Coming Soon with zero Digital Gigs leaked | ✅ Passed |
| 5 | **`e2e/public-portal.spec.ts`** — Public Filters & Reset | Keyword search, `M1–M6` module selector, and `Reset` work with zero runtime errors | ✅ Passed |
| 6 | **`e2e/public-portal.spec.ts`** — Source Confidentiality | External source board names are strictly hidden on `/opportunities` and `/opportunities/closed` | ✅ Passed |
| 7 | **`e2e/public-portal.spec.ts`** — Invalid ID Protection | Non-existent `/opportunities/[id]` returns `404` and invalid `/go/[id]` never redirects (`404`/`410`) | ✅ Passed |
| 8 | **`e2e/rbac-security.spec.ts`** — Back-Office Page Guards | All 8 `/backoffice/*` routes redirect unauthenticated visitors to `/login` | ✅ Passed |
| 9 | **`e2e/rbac-security.spec.ts`** — Internal API Guards | All 10 internal `/api/*` routes (`/sources/fetch`, `/sources/toggle`, `/sources/import-csv`, `/gigs/health-check`, `/ai/reclassify`, `/analyzer/update`, `/analyzer/submit`, `/reviewer/action`, `/workflows/run`, `/csv/export`) reject unauthenticated calls with `401` | ✅ Passed |
| 10 | **`e2e/rbac-security.spec.ts`** — Invalid Login Handling | Invalid credentials on `/login` display an error banner and never grant back-office access | ✅ Passed |

### Unit & Domain Integration Coverage (`npm test` — 24 / 24 Passed)

1. **Seventeen External Sources (7 tests):** 17-source registry & adapters, Google Sheets URL → CSV parsing, disabled-source skipping, fault isolation, health anomaly detection (`403/429`, CAPTCHA, `0`-results, `>80%` volume drop, Puppeteer fallback, schema drift), and Option-B auto-close safety floors.
2. **AI Stage 1 Extraction & Classification (4 tests):** 19-column contract extraction, `M4` vs `M6` boundary, never fabricating missing pay, and exact `M1–M6` positive & negative rubric disambiguation.
3. **Human Analyzer Workflow (2 tests):** Referral recording and audit logging.
4. **Direct Analyzer-to-Reviewer Handoff (2 tests):** Publishing without Stage 2 AI + mandatory-referral gate blocking.
5. **Reviewer & Pre-Publish Gate (3 tests):** Blocking unapproved/incomplete gigs, passing verified gigs, mandatory audit comments.
6. **19-Column CSV Data Contract (2 tests):** Exact immutable header order and round-trip parsing.
7. **Public Portal, Attribution & Live-Gig Health Check (4 tests):** `LIVE`-only public filtering, `RECENTLY_CLOSED` filtering, `gig_clicks` recording, and Daily Live-Gig Health classification (`ACTIVE`, `PAUSED`, `STOPPED`, fail-safe `NEEDS_REVIEW`).

---

## 6. Daily Automation Schedule (`vercel.json`)

- **05:30 AM IST (`00:00 UTC`):** `GET /api/gigs/health-check` — Daily AI Live-Gig Health Check
- **06:00 AM – 06:30 AM IST (`00:30 – 01:00 UTC`):** 16 staggered single-source `GET /api/sources/fetch?slug=<source>` invocations (2 minutes apart, `micro1` through `internshala`)

---

## 7. Exact 19-Column CSV Data Contract

Export via `/api/csv/export?scope=approved` (or `scope=live` / `scope=all`). Header order is strictly immutable:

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
