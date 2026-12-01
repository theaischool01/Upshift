# UpShift Platform — API Specifications (v2.0)

## 1. Public Endpoints

### `GET /opportunities`
Returns the public opportunities board UI.
- Filters: `q`, `track` (M1–M6), `level` (Beginner/Intermediate/Expert), `compensationType` (hourly/fixed/disclosed/undisclosed), `sort` (priority/recent).
- **Security**: Only returns gigs with `publication_status = 'LIVE'`. Never exposes private notes, audit history, or referral IDs.

### `GET /opportunities/[id]`
Returns public gig detail page.
- Shows all 19 standardized fields, overview, responsibilities, deliverables, requirements, and proof specification.
- Direct Apply button linking to `/go/[id]`.

### `GET /opportunities/closed`
Returns opportunities closed in the past 30 days.

### `GET /go/[gig_id]`
Tracked apply redirect handler:
1. Validates gig exists and `publication_status == 'LIVE'`.
2. Retrieves approved referral URL if available, else original source URL.
3. Inserts click record into `gig_clicks` (gig_id, source_id, destination_url, user_agent, ip, timestamp).
4. Returns **HTTP 302 Redirect** to the destination.

---

## 2. Back-Office & Processing APIs

### `POST /api/sources/fetch`
Triggers permitted discovery fetch across the five sources.
- **Request Body** (optional):
```json
{
  "slug": "micro1" // Optional: fetches all 5 if omitted
}
```
- **Response**:
```json
{
  "success": true,
  "totalFetched": 2,
  "newGigsCreated": 2,
  "failures": []
}
```

### `POST /api/analyzer/submit`
Submits Analyzer referral attribution and triggers independent AI Stage 2 verification.
- **Request Body**:
```json
{
  "gigId": "c0000000-0000-0000-0000-000000000004",
  "analyzerId": "a0000000-0000-0000-0000-000000000002",
  "referralData": {
    "referral_id": "REF-ALI-104",
    "referral_url": "https://aligner.work/apply?ref=upshift_104",
    "referral_applicable": "Yes",
    "referral_requirement": "Mandatory",
    "terms_confirmed": true,
    "analyzer_notes": "Verified partner portal link.",
    "evidence_note": "Attribution tag confirmed."
  }
}
```
- **Response**:
```json
{
  "success": true,
  "gig": { ... },
  "stage2": {
    "passed": true,
    "newInternalStatus": "REVIEW_PENDING",
    "newVerificationStatus": "ACTIVE",
    "confidence": 0.96,
    "evidence": "Stage 2 AI recheck passed..."
  }
}
```

### `POST /api/reviewer/action`
Executes Reviewer decisions or the 12-point Pre-Publish Validation Gate.
- **Request Body (Approve / Reject / Pause / Stop)**:
```json
{
  "gigId": "c0000000-0000-0000-0000-000000000003",
  "reviewerId": "a0000000-0000-0000-0000-000000000003",
  "action": "approve", // or reject, pause, stop
  "comments": "Reviewed Stage 1 and Stage 2 reports; evidence confirmed."
}
```
- **Request Body (Publish)**:
```json
{
  "gigId": "c0000000-0000-0000-0000-000000000003",
  "reviewerId": "a0000000-0000-0000-0000-000000000003",
  "action": "publish"
}
```
- **Response (Pre-Publish Pass)**:
```json
{
  "success": true,
  "action": "publish",
  "gig": { "publication_status": "LIVE", "internal_status": "PUBLISHED" },
  "gatePassed": true
}
```
- **Response (Pre-Publish Gate Failure - HTTP 422)**:
```json
{
  "success": false,
  "error": "Pre-publish verification gate failed. Gig cannot be published.",
  "blockingReasons": [
    "Mandatory Reviewer approval has not been granted",
    "Mandatory referral information is missing"
  ],
  "checks": { ... }
}
```

### `POST /api/workflows/run`
Executes simulated n8n pipeline workflows:
- Supported `workflowId`s:
  * `wf1_source_fetch`
  * `wf2_ai_stage1`
  * `wf3_deduplication`
  * `wf4_ai_stage2`
  * `wf5_pre_publish`
  * `wf6_health_sweep`
  * `wf7_notifications`

### `GET /api/csv/export?scope=approved|live|all`
Streams an RFC-4180 compliant CSV file matching the exact 19-column data contract.
