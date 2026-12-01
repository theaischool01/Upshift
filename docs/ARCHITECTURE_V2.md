# UpShift Platform — Architecture & Workflow Specification (v2.0)

## 1. Executive Summary

UpShift is an AI-powered gig discovery, analysis, verification, and publishing platform connecting learners with verified opportunities across five external job sources (`Micro1`, `Mercor`, `Aligner`, `Trainplex`, `Turing`).

The platform enforces a strict multi-stage verification pipeline where **discovery is automated**, **verification is evidence-based**, and **publishing remains an audited human decision**.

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
Analyzer Opens Original Gig on External Portal ("OPEN ORIGINAL GIG" in new tab)
    ↓
Human-Controlled Portal Account / Referral ID Process (No automated bot logins/submissions)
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

## 2. Six Track Modules

| Module ID | Module Name | Tagline | Scope & Classification Rule |
|---|---|---|---|
| **M1** | ReelRush | Reels & Short-Form Video | Reels, TikToks, Shorts, vertical video editing, CapCut/Runway pacing |
| **M2** | Visual Forge | Design, Brand Assets & AI Images | Brand kits, logo marks, Midjourney graphics, Figma visual design |
| **M3** | Deep Annotator | Data Annotation & AI Evaluation | RLHF benchmarks, prompt red-teaming, safety grading, multimodal labeling |
| **M4** | Vibe Coding | Apps, Websites & Tools | Full-stack web applications, tools directly operated by human users |
| **M5** | Brand Buzz | Marketing & Sales | Automated outreach, Clay lead enrichment, B2B copy, growth sequences |
| **M6** | Agentic Handle | AI Agents, Bots & Workflow Automation | Autonomous multi-agent systems, LangGraph graphs, n8n bots, voice agents |

> **Classification Rule**: Autonomous agents and workflows are classified as **M6**. Tools or applications directly used by people are classified as **M4**. Uncertain classification routes to **Needs Review**.

## 3. Four Public Opportunity Doors

1. **Digital Gigs** (Primary active door)
2. **Startups**
3. **Local Businesses**
4. **Ideas**

## 4. Role-Based Access Control (RBAC)

| Capability | Analyzer | Reviewer | Admin | Public Learner |
|---|:---:|:---:|:---:|:---:|
| Browse Public Opportunities | ✓ | ✓ | ✓ | ✓ |
| Tracked Apply Link (`/go/[id]`) | ✓ | ✓ | ✓ | ✓ |
| View Analyzer Queue | ✓ | ✗ | ✓ | ✗ |
| Open Original External Portal | ✓ | ✓ | ✓ | ✗ |
| Enter & Submit Referral Info | ✓ | ✗ | ✓ | ✗ |
| View Reviewer Queue | ✗ | ✓ | ✓ | ✗ |
| Edit Gig Fields (Title/Comp/Module) | ✗ | ✓ | ✓ | ✗ |
| Approve / Reject / Pause / Stop | ✗ | ✓ | ✓ | ✗ |
| Execute Publishing Gate | ✗ | ✓ | ✓ | ✗ |
| Manage 5 Sources & Trigger Fetches | ✗ | ✗ | ✓ | ✗ |
| Run n8n Workflow Simulations | ✗ | ✗ | ✓ | ✗ |
| Access Raw Listings & Private Notes | ✗ | ✗ | ✓ | ✗ |

## 5. Twelve Pre-Publish Verification Gates

Before any gig can transition to `LIVE`, the server verifies all 12 criteria:
1. `stage1Complete`: Stage 1 AI validation completed.
2. `analyzerProcessComplete`: Human analyzer process completed.
3. `referralRequirementsMet`: Referral information present if mandatory.
4. `stage2Passed`: Stage 2 AI validation passed.
5. `reviewerApproved`: Human reviewer approval exists.
6. `requiredFieldsPresent`: Mandatory CSV fields (title, track_id, origin_url, short_description, overview) present.
7. `sourceTraceable`: Source ID and external listing ID recorded.
8. `gigStillActive`: Verification status is `ACTIVE`.
9. `gigStillAccepting`: Opportunity accepting applications where verifiable.
10. `urlValid`: Origin URL reachable through permitted access.
11. `noUnresolvedDuplicate`: No unresolved duplicates or duplicate flags.
12. `noBlockingErrors`: Zero blocking errors or conflicting details.
