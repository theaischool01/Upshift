# UpShift — AI-Powered Gig Discovery, Verification & Publishing System

An independent gig discovery and review system with its own API, MySQL database, and review interface.

> Discovery is automated. Verification is evidence-based. Publishing remains a human decision.

## 1. Technology stack

| Layer              | Technology                   |
|--------------------|------------------------------|
| API                | Node.js, Fastify, TypeScript |
| Back office        | Vite, React, TypeScript      |
| Public website     | Next.js                      |
| Database           | MySQL 8+                     |
| Package management | npm workspaces               |
| Testing            | Vitest                       |

## 2. Repository structure

- `apps/api/` — API, discovery/import, verification, classification, review and publishing logic, plus command-line tools.
- `apps/backoffice/` — review dashboard (React).
- `apps/website/` — public opportunities website (Next.js).
- `db/migrations/` — version-controlled database migrations (`NNN_name.sql`, each with `migrate:up` and `migrate:down` sections).
- `data/sample/` — sample CSV datasets.
- `docs/` — architecture, ERD, API, CSV contract, test plan and results, demo guide, limitations.
- `.env.example` — template for local configuration. `.env` is local only and never committed.

## 3. Prerequisites

- Node.js 20 or newer (with npm)
- MySQL 8.0 or newer, running locally
- Git

The `mysql` and `mysqldump` command-line tools are needed for the backup steps in section 9. On Windows they are usually in `C:\Program Files\MySQL\MySQL Server 8.x\bin`.

## 4. First-time setup

Run all commands from the repository root. Examples use PowerShell.

### 4.1 Install dependencies

```powershell
npm install
```

### 4.2 Create the database and a database user

Open a MySQL shell as an administrator (for example `mysql -u root -p`) and run:

```sql
CREATE DATABASE upshift_gigs_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'upshift_gigs'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
GRANT ALL PRIVILEGES ON upshift_gigs_dev.* TO 'upshift_gigs'@'localhost';
FLUSH PRIVILEGES;
```

The migrations create triggers. If MySQL has binary logging enabled (the default on MySQL 8) and migration 009 fails with a message about SUPER or `log_bin_trust_function_creators`, run this once as an administrator and retry:

```sql
SET GLOBAL log_bin_trust_function_creators = 1;
```

### 4.3 Configure environment variables

```powershell
Copy-Item .env.example .env
```

Edit `.env` and set at least:

| Variable | What to put |
|---|---|
| `DB_USER`, `DB_PASSWORD`, `DB_NAME` | The database and user created above |
| `JWT_SECRET`, `COOKIE_SECRET` | Long random strings (16+ characters) |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | The first admin login (password 8+ characters) |
| `REVALIDATE_SECRET` | Any random string (shared by the API and the website) |

`LLM_API_KEY` and `LLM_MODEL` are optional. With them empty the system runs in rules-only mode and any gig the keyword rules cannot place goes to a human. Never commit `.env`.

### 4.4 Create the tables

```powershell
npm run db:migrate:status     # optional: shows applied and pending migrations
npm run db:migrate
```

### 4.5 Create the first admin user

```powershell
npm run db:seed:admin
```

More users can be added with:

```powershell
npm run create:user -w apps/api -- reviewer1@example.com Passw0rd123 reviewer "Rita Reviewer"
```

Roles are `admin`, `reviewer` and `publisher`.

### 4.6 Start the applications

Use three separate terminals.

```powershell
npm run dev:api          # API on http://localhost:4000
npm run dev:backoffice   # back office on http://localhost:5173
npm run dev:website      # public site on http://localhost:3000
```

Check the API and database: open `http://localhost:4000/health`. It should return `{"status":"ok", ...}`.

Sign in to the back office at `http://localhost:5173` with the admin email and password from `.env`.

### 4.7 Load the sample data

Keep the API running first. The sample gigs point to test pages that the API itself serves under `/fixtures/`, and the verification step fetches them.

```powershell
npm run pipeline -- data\sample\sample_gigs.csv
```

This imports the CSV, classifies gigs that have no module, verifies every new gig, and leaves them in Review Pending. Open the back office to review them.

Other sample files:

- `data\sample\sample_gigs_changes.csv` — changed versions of existing gigs (tests the update/version logic).
- `data\sample\sample_gigs_unclassified.csv` — gigs without a module (tests classification).

## 5. Everyday commands

| Command | Purpose |
|---|---|
| `npm run dev:api` / `dev:backoffice` / `dev:website` | Start a development server |
| `npm run build:website` | Build the website |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:migrate:status` | Show applied and pending migrations |
| `npm run db:seed:admin` | Create the first admin from `.env` |
| `npm run import:csv -- <file>` | Import a CSV only |
| `npm run pipeline -- <file>` | Import, classify and verify |
| `npm run health-sweep` | Re-check every published gig; closed ones go offline |
| `npm run typecheck` | TypeScript check for the API and back office |
| `npm test` | Run the automated tests |

## 6. Demo workflow

1. Check API and database health.
2. Review the configured discovery sources.
3. Load the sample data with the pipeline command.
4. Inspect verification status and evidence on a gig.
5. Review a candidate: edit, approve, reject, pause or stop.
6. Enter a referral where a source requires it.
7. Publish an approved gig and see the pre-publish verification run.
8. Export the 19-column CSV.
9. Run the health sweep to show gigs that have closed being taken offline.

See `docs/08_DEMO_GUIDE.md` for the detailed walkthrough. Use a disposable database when you want to repeat the demo from a clean state.

## 7. Security

- Keep `.env` and credentials out of version control.
- Use development credentials only; no production credentials are needed anywhere.
- The verifier obeys `robots.txt`, rate limits, and never bypasses login pages, CAPTCHAs or paywalls; such pages are flagged for human review.
- Review and publication are human-authorised actions.

## 8. Documentation index

- `docs/02_ARCHITECTURE.md` — system architecture.
- `docs/03_ERD.md` — database entity-relationship documentation.
- `docs/04_API.md` — API documentation.
- `docs/05_CSV_CONTRACT.md` — CSV contract.
- `docs/06_TEST_PLAN.md` — test plan mapped to FRD scenarios T01–T15.
- `docs/07_TEST_EXECUTION_RECORD.md` — observed test results.
- `docs/08_DEMO_GUIDE.md` — demo walkthrough.
- `docs/09_LIMITATIONS_AND_FUTURE_IMPROVEMENTS.md` — known limitations and future work.

## 9. Database backup and recovery

Back up (the file name must start with `backup` so Git ignores it):

```powershell
mysqldump -u upshift_gigs -p --routines --triggers --single-transaction --result-file=backup_upshift_gigs_dev.sql upshift_gigs_dev
```

Use `--result-file` rather than `>` in PowerShell, which can write the file in the wrong encoding.

Restore into an empty database:

```powershell
mysql -u root -p -e "DROP DATABASE IF EXISTS upshift_gigs_dev; CREATE DATABASE upshift_gigs_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
cmd /c "mysql -u root -p upshift_gigs_dev < backup_upshift_gigs_dev.sql"
```

Alternatively, rebuild an empty database from the repository: create the database (section 4.2), then run `npm run db:migrate`, `npm run db:seed:admin` and the pipeline command.

## 10. Testing status

See `docs/06_TEST_PLAN.md` and `docs/07_TEST_EXECUTION_RECORD.md` for what has been run and what is outstanding. Unrun scenarios must not be read as passed.

## 11. Troubleshooting

| Symptom | Likely cause |
|---|---|
| API exits with "JWT_SECRET is missing or too short" | `.env` missing or `JWT_SECRET` under 16 characters |
| Migration 009 fails (SUPER / `log_bin_trust_function_creators`) | See section 4.2 |
| Every gig verifies as Needs Review with "Network error: ECONNREFUSED" | The API is not running while the pipeline or verify command runs |
| Back office login fails with 401 | Admin not created; run `npm run db:seed:admin`, and check the email and password |
| Public website shows no gigs | Nothing is published yet; publish a gig from the back office |
