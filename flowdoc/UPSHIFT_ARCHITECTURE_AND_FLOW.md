# UpShift Platform — Architecture, End-to-End Flow & Tech Mapping

> **Current Working Version** — Freelance Gig Discovery, AI Normalization, Human-in-the-Loop Verification & Public Publishing Platform.

---

## 1. Platform Overview (At a Glance)

**UpShift** discovers live freelance/contractor gig opportunities directly from **5 external AI & freelance gig marketplaces** (excluding corporate HR careers), normalizes them with AI into a strict **19-column data contract**, routes them through a **role-protected Human Analyzer → Human Reviewer** pipeline, and publishes verified gigs to a public board (with external source names hidden from public users and click-tracked direct application redirects).

- **5 Live Freelance Sources:** Micro1 (`jobs.micro1.ai`), Mercor (`work.mercor.com`), Turing Work (`work.turing.com`), Alignerr (`alignerr.com/jobs`), TrainPlex (`trainplex.in/ai-trainers`)
- **AI Processing:** Stage 1 Extraction & Track Classification (`M1`–`M6`) via **Groq** (Primary) with **Google Gemini** (Automatic Fallback)
- **Human Workflow:** Analyzer (inspects live page, edits normalized details, enters referral info) → Reviewer (final inspection, approve, Pre-Publish Gate, publish to `LIVE`)
- **Security:** Supabase Auth (Email + Password), HTTP-only JWT cookies, Edge `middleware.ts` RBAC, and PostgreSQL Row Level Security (RLS)

---

## 2. System Architecture Diagram

```mermaid
flowchart TB
    subgraph Triggers["1. Scheduling & Triggers"]
        Cron["Vercel Staggered Daily Crons\n(06:00–06:08 UTC, 1 source/run)"]
        AdminUI["Admin Back-Office UI\n(/backoffice/sources)"]
    end

    subgraph NextApp["2. Next.js 15 App Router (Vercel Serverless)"]
        MW["Edge Middleware (middleware.ts)\nSupabase JWT + Role RBAC"]

        subgraph Ingestion["Discovery & Normalization"]
            FetchAPI["/api/sources/fetch?slug=...\n(Single-Source Serverless Route)"]
            Crawler["Puppeteer-Core + @sparticuz/chromium\n(src/lib/crawler.ts)"]
            Stage1["AI Stage 1 Extractor\n(src/services/ai/stage1.ts)"]
        end

        subgraph Backoffice["Role-Protected Back-Office"]
            Analyzer["Analyzer Workspace\nEdit Details + Referral Entry\n(/api/analyzer/update & /submit)"]
            Reviewer["Reviewer Workspace\nApprove + Pre-Publish Gate\n(/api/reviewer/action)"]
            AdminOps["Admin Operations\nSources, Audit Trail, 19-Col CSV"]
        end

        subgraph PublicSite["Public Learner Portal"]
            OppBoard["Opportunities Board & Details\n(/opportunities, /opportunities/[id])\n(External Source Hidden)"]
            Redirect["Click Attribution Redirect\n(/go/[id] -> 302 Direct URL)"]
        end
    end

    subgraph External["3. External Platforms & AI"]
        Portals["5 Freelance Gig Marketplaces\nMicro1 | Mercor | Turing Work\nAlignerr | TrainPlex"]
        LLM["Groq API (Primary)\nGoogle Gemini API (Fallback)"]
    end

    subgraph DataLayer["4. Supabase Cloud"]
        SupaAuth["Supabase Auth\n(Email + Password JWT)"]
        SupaDB["Supabase PostgreSQL (17 Tables + RLS)\ngigs, sources, profiles, referral_records,\nreview_records, ai_validation_runs,\ngig_clicks, audit_logs"]
    end

    Cron --> MW
    AdminUI --> MW
    MW --> FetchAPI
    MW --> Analyzer
    MW --> Reviewer
    MW --> AdminOps

    FetchAPI --> Crawler
    Crawler <--> Portals
    FetchAPI --> Stage1
    Stage1 <--> LLM
    FetchAPI --> SupaDB

    Analyzer <--> SupaDB
    Reviewer <--> SupaDB
    AdminOps <--> SupaDB
    MW <--> SupaAuth
    MW <--> SupaDB

    OppBoard <-- "LIVE gigs only" --> SupaDB
    Redirect -- "Log gig_clicks" --> SupaDB
    Redirect -- "302 Redirect" --> Portals
```

---

## 3. End-to-End Gig Lifecycle Flowchart

```mermaid
flowchart TD
    A["1. Daily Cron (06:00 UTC) or Admin 'Fetch Now'"] --> B["2. Single-Source Fetch API\nPOST/GET /api/sources/fetch?slug=<source>"]
    B --> C["3. Headless Puppeteer Crawler\nLoads freelance marketplace & extracts exact gig URL"]
    C --> D{"4. Already in Supabase?\n(origin_url / external_gig_id)"}
    D -- "Yes (Duplicate)" --> E["Skip & Log DEDUP_SKIPPED"]
    D -- "No (New Gig)" --> F["5. AI Stage 1 (Groq -> Gemini Fallback)\nExtracts 19 CSV fields & assigns Track M1–M6"]
    F --> G["6. Saved to Supabase 'gigs'\nStatus: ANALYZER_PENDING | UNPUBLISHED"]

    G --> H["7. Human Analyzer Opens Gig\nClicks 'OPEN ORIGINAL GIG' to verify live page"]
    H --> I["8. Optional: Click 'Edit' in Normalized Details\nUpdates title, pay, overview, responsibilities -> DB"]
    I --> J["9. Enters Referral Info & Clicks\n'Submit to Reviewer Queue'"]
    J --> K{"Mandatory Referral Check\n(Deterministic, No Stage 2 AI)"}
    K -- "Missing Required Referral" --> J
    K -- "Valid" --> L["10. Saved to 'referral_records'\nStatus: REVIEW_PENDING | ACTIVE"]

    L --> M["11. Human Reviewer Inspects Gig\nReviews Stage 1, Analyzer Edits & Referral Info"]
    M --> N{"Reviewer Decision"}
    N -- "Reject / Pause / Stop\n(Mandatory Comment)" --> O["Marked REJECTED / PAUSED / RECENTLY_CLOSED"]
    N -- "Approve" --> P["Status: APPROVED | ACTIVE | PUBLISH_READY"]

    P --> Q["12. Reviewer Clicks 'Publish to Live'\nRuns 10-Point Deterministic Pre-Publish Gate"]
    Q -- "Gate Failed" --> M
    Q -- "All Gates Passed" --> R["13. Published LIVE in Supabase\n(publication_status = LIVE)"]

    R --> S["14. Visible on Public /opportunities\n(Source Name Hidden from Visitors)"]
    S --> T["15. User Clicks Apply -> /go/[id]\nLogs Click in 'gig_clicks' & 302 Redirects\nto Exact External Gig Page"]
```

---

## 4. Feature-to-Technology Mapping

| Platform Feature | Technology / Tool Used | Purpose & Implementation Details | Key File(s) |
| :--- | :--- | :--- | :--- |
| **Web Framework & Routing** | **Next.js 15** (App Router), **React 19**, **TypeScript 5.7** | Server + Client components, API Route Handlers, SSR gig details, dynamic redirect routes. | `app/`, `next.config.mjs` |
| **UI Styling & Icons** | **Tailwind CSS 3**, **Lucide React**, `clsx`, `tailwind-merge` | Responsive public opportunities board, back-office dashboards, filter panels, modals. | `app/globals.css`, `src/components/` |
| **Live Freelance Gig Crawling** | **Puppeteer Core** (`puppeteer-core`) + **Serverless Chromium** (`@sparticuz/chromium`) | Renders JS/React SPAs (`Micro1`, `Mercor`, `Turing Work`, `Alignerr`, `TrainPlex`), intercepts live JSON feeds, extracts exact individual gig URLs. Auto-switches between `@sparticuz/chromium` (Vercel Linux) and local Edge/Chrome (Windows/macOS). | `src/lib/browser.ts`, `src/lib/crawler.ts`, `src/services/sources/*.ts` |
| **AI Stage 1 Normalization & Track Classification** | **Groq Cloud API** (Primary) + **Google Gemini API** (Fallback) + Rule Fallback | Converts raw scraped HTML/text into the 19-column contract and classifies into Tracks `M1`–`M6` without inventing missing compensation. | `src/services/ai/llm.ts`, `src/services/ai/stage1.ts` |
| **Primary Database & Storage** | **Supabase PostgreSQL** (`@supabase/supabase-js`) | 17 relational tables (`gigs`, `sources`, `profiles`, `referral_records`, `review_records`, `ai_validation_runs`, `publication_records`, `gig_clicks`, `audit_logs`, etc.) with Row Level Security (RLS). | `src/lib/supabase.ts`, `db/supabase_migrations/` |
| **Authentication & Session Management** | **Supabase Auth** (Email + Password) + **HTTP-Only Cookies** | Authenticates staff via `signInWithPassword`, stores `upshift_access_token` & `upshift_refresh_token` in HTTP-only cookies, auto-refreshes expired JWTs. | `src/lib/auth.ts`, `app/api/auth/login/route.ts`, `app/api/auth/me/route.ts`, `app/api/auth/logout/route.ts` |
| **Role-Based Access Control (RBAC)** | **Next.js Edge Middleware** (`middleware.ts`) + `public.profiles` | Blocks unauthenticated access to `/backoffice/*` (`307` → `/login`) and internal APIs (`401`); strictly enforces `admin`, `reviewer`, and `analyzer` permissions (`403`). | `middleware.ts`, `app/backoffice/layout.tsx` |
| **Analyzer Editing & Referral Handoff** | **Next.js API Routes** + **Supabase PostgREST** | Inline edit of Normalized Opportunity Details (`POST /api/analyzer/update`) and direct submission to Reviewer Queue (`POST /api/analyzer/submit`) with deterministic mandatory-referral check. | `app/backoffice/analyzer/gig/[id]/page.tsx`, `app/api/analyzer/update/route.ts`, `app/api/analyzer/submit/route.ts` |
| **Reviewer Approval & Pre-Publish Gate** | **TypeScript Domain Service** + **Supabase** | 10-point deterministic gate verifying Stage 1, Analyzer completion, referral rules, Reviewer approval, required CSV fields, source traceability, active state, and valid URL before going `LIVE`. | `src/services/publishing/index.ts`, `app/api/reviewer/action/route.ts`, `app/backoffice/reviewer/gig/[id]/page.tsx` |
| **Public Board & Click Attribution** | **Next.js Dynamic Routes** + **Supabase `gig_clicks`** | Displays only `LIVE` gigs (with source board names hidden); `/go/[id]` records click metadata and issues a `302` redirect to the exact referral or external gig application page. | `app/opportunities/page.tsx`, `app/opportunities/[id]/page.tsx`, `app/go/[id]/route.ts` |
| **19-Column CSV Data Contract** | **Custom CSV Serializer/Parser** | Exports and round-trips exact immutable 19-column CSV schema (`GET /api/csv/export`). | `src/lib/csv.ts`, `app/api/csv/export/route.ts` |
| **Automated Daily Scheduling** | **Vercel Cron Jobs** (`vercel.json`) + optional **n8n Templates** | 5 staggered single-source daily crons (`06:00`–`06:08` UTC) hitting `/api/sources/fetch?slug=<source>` with `maxDuration: 60s` and `1024MB` memory. | `vercel.json`, `n8n/workflows/` |
| **Automated Testing** | **Node Test Runner** (`node:test`) + **TSX** (`npx tsx`) | 7 test suites (19 unit & workflow tests) covering sources, Stage 1 AI, Analyzer workflow, Pre-Publish Gate, 19-col CSV, and public attribution. | `tests/upshift.test.ts` |

---

## 5. Five Configured Freelance Gig Sources

| Source | Official Freelance Marketplace URL | Extracted Gig URL Pattern | Extraction Strategy |
| :--- | :--- | :--- | :--- |
| **Micro1** | `https://www.micro1.ai/jobs` | `https://jobs.micro1.ai/post/<uuid>` | Puppeteer DOM extraction (excludes internal `/careers`) |
| **Mercor** | `https://work.mercor.com/explore` | `https://work.mercor.com/jobs/list_<id>/<slug>` | Puppeteer network interception of Next.js job JSONs |
| **Turing Work** | `https://work.turing.com/jobs` | `https://work.turing.com/jobs?jobId=<id>` | Puppeteer network interception of `/api/jobs/all` freelance feed |
| **Alignerr** | `https://www.alignerr.com/jobs` | `https://www.alignerr.com/jobs/<uuid>` | Puppeteer DOM extraction of live open AI trainer roles |
| **TrainPlex** | `https://trainplex.in/ai-trainers` | `https://trainplex.in/ai-trainers` & `/register` | Puppeteer verification of live AI Trainer tracks (Bronze/Silver/Gold) |

---

## 6. Role-Based Access Control (RBAC) Matrix

| Role | Public Pages (`/opportunities`, `/go/[id]`) | Analyzer Pages & APIs (`/backoffice/analyzer/*`, `/api/analyzer/*`) | Reviewer Pages & APIs (`/backoffice/reviewer/*`, `/api/reviewer/*`) | Admin Operations (`/backoffice/sources`, `/workflows`, `/audit`, `/api/sources/*`, `/api/csv/*`) |
| :--- | :---: | :---: | :---: | :---: |
| **Public Visitor** | ✅ Allowed | ❌ Redirect → `/login` (`401` API) | ❌ Redirect → `/login` (`401` API) | ❌ Redirect → `/login` (`401` API) |
| **Analyzer** | ✅ Allowed | ✅ Allowed (incl. Edit Details & Submit) | ❌ Blocked (`403`) | ❌ Blocked (`403`) |
| **Reviewer** | ✅ Allowed | ❌ Blocked (`403`) | ✅ Allowed (Approve, Edit, Publish) | ❌ Blocked (`403`) |
| **Admin** | ✅ Allowed | ✅ Full Access | ✅ Full Access | ✅ Full Access |

---

## 7. Vercel Deployment & Automation Summary

- **Bundling (`next.config.mjs`):** `serverExternalPackages: ['@sparticuz/chromium', 'puppeteer-core']` ensures Vercel packages Chromium binaries cleanly for serverless Linux.
- **Single-Source Isolation (`vercel.json`):** `/api/sources/fetch` runs with `memory: 1024` and `maxDuration: 60`, triggered one source at a time via 5 staggered daily cron jobs:
  - `06:00 UTC` → `/api/sources/fetch?slug=micro1`
  - `06:02 UTC` → `/api/sources/fetch?slug=mercor`
  - `06:04 UTC` → `/api/sources/fetch?slug=turing`
  - `06:06 UTC` → `/api/sources/fetch?slug=aligner`
  - `06:08 UTC` → `/api/sources/fetch?slug=trainplex`
- **Required Vercel Environment Variables:**
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `GROQ_API_KEY` (and optional `GROQ_MODEL`)
  - `GEMINI_API_KEY` (and optional `GEMINI_MODEL`)
  - `CRON_SECRET` *(recommended to authenticate automated Vercel Cron triggers)*
