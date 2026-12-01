# UpShift Platform — Supabase Database Guide & Migration Runbook

## 1. Overview

The UpShift platform uses **Supabase (PostgreSQL 15+)** as its single source of truth. All tables, foreign key constraints, indexes, Row Level Security (RLS) policies, and seed data are version-controlled in SQL migrations.

The database architecture consists of **17 logical tables**:

1. `profiles`: Back-office staff accounts (admin, analyzer, reviewer) linked to Supabase Auth.
2. `sources`: The five external job sources (Micro1, Mercor, Aligner, Trainplex, Turing).
3. `source_fetch_logs`: Per-source run status and records fetched.
4. `raw_listings`: Ingested external job content (pre-extraction).
5. `gigs`: Master entity containing the exact 19 CSV columns + internal workflow columns.
6. `ai_validation_runs`: Stage 1 and Stage 2 validation runs with confidence and evidence.
7. `analyzer_assignments`: Tracking analyzer ownership.
8. `referral_records`: Analyzer-entered human referral/affiliate attribution.
9. `review_records`: Human reviewer actions (approve, reject, pause, stop, edit).
10. `verification_checks`: Individual verification checkpoints.
11. `publication_records`: Snapshot and publisher proof of live published gigs.
12. `gig_status_history`: Complete audit state machine transitions.
13. `audit_logs`: Immutable security log of all actions.
14. `workflow_runs`: n8n execution status.
15. `gig_clicks`: Click logs from `/go/[gig_id]` apply redirects.
16. `notification_events`: Dispatched alert events.
17. `alert_subscriptions`: Public learner track subscriptions.

## 2. Migration Files

Migrations are located in `db/supabase_migrations/`:

| Migration File | Description |
|---|---|
| `001_initial_schema.sql` | Creates all 17 tables, UUID extensions, foreign keys, and indexes |
| `002_rls_and_policies.sql` | Enables RLS on all tables and creates role-based access policies |
| `003_seed_data.sql` | Seeds the 5 sources, 3 demo staff accounts, and 13 scenario test gigs |

## 3. How to Apply Migrations in Supabase

### Option A: Via Supabase SQL Editor
1. Log in to your Supabase project dashboard at `https://supabase.com/dashboard`.
2. Navigate to **SQL Editor** in the left sidebar.
3. Open `db/supabase_migrations/001_initial_schema.sql`, paste into the editor, and click **Run**.
4. Open `db/supabase_migrations/002_rls_and_policies.sql`, paste, and click **Run**.
5. Open `db/supabase_migrations/003_seed_data.sql`, paste, and click **Run**.

### Option B: Via Supabase CLI
```bash
supabase login
supabase link --project-ref your-project-ref
supabase db push
```

## 4. Environment Variables

Add your Supabase project keys to `.env.local` (never commit real production keys):

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

> **Demo Resilience**: If these environment variables are left blank or unconfigured, UpShift automatically runs in **Functional Demo Mode**, using an in-memory/JSON store pre-loaded with all 5 sources, 3 staff accounts, and 13 test scenarios so the entire platform remains testable and responsive.

## 5. Backup & Restore Procedures

### Automated Daily Backup
Supabase automatically generates daily WAL-level backups for Pro and Enterprise projects.

### Manual Backup (pg_dump)
```bash
pg_dump "postgres://postgres:[YOUR-PASSWORD]@db.[YOUR-PROJECT-REF].supabase.co:5432/postgres" \
  --schema=public \
  --file=upshift_backup_$(date +%Y%m%d).sql
```

### Manual Restore (psql)
```bash
psql "postgres://postgres:[YOUR-PASSWORD]@db.[YOUR-PROJECT-REF].supabase.co:5432/postgres" \
  < upshift_backup_20261130.sql
```
