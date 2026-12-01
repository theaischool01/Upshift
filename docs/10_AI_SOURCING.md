# AI Gig Sourcing (Groq + Gemini)

Two **official-API** sources that find gigs on the web, show them in the back office, and validate each with the existing verification engine. Everything after "search" reuses the existing pipeline, so FRD rules (dedup, staging, human review, pre-publish recheck) apply unchanged.

## Flow (FRD s.29 steps 2-10)
```
Back office "Find gigs with AI" -> POST /api/v1/sourcing/runs
 1 search    Groq (openai/gpt-oss-20b) and/or Gemini (Gemini-3.8-flash)
 2 check     each answer: valid shape -> link is on the PUBLIC internet (SSRF guard) -> link/site was really searched (grounding)
 3 import    same code as the CSV importer: dedup by id / URL / similarity, versioning, human edits protected
 4 classify  existing classifier assigns M1-M6 or leaves it for a human
 5 validate  existing verifier reads the real page (robots.txt, rate limit, no login/CAPTCHA bypass)
             -> Active (open) | Paused | Stopped (closed) | Needs Review, with confidence + evidence
 6 claims    AI-reported pay and posted date are kept ONLY if the page shows them (verbatim excerpt stored as evidence)
 -> gigs appear in Review pending. A person still approves and publishes.
```
If the chosen provider fails (rate limit, outage, bad key, unreadable reply) the other one takes over automatically and both runs are shown (same primary/fallback idea as the reference project). The failure is still logged on the first run.

## Setup
1. `npm run migrate -w apps/api`: adds sources `GROQ_SEARCH` and `GEMINI_SEARCH` (disabled) and table `sourcing_run_gigs`. (011 + 012; if you applied an earlier 011 that named the source Grok, 012 converts it.)
2. In `.env`: `GROQ_API_KEY` and/or `GEMINI_API_KEY`; optionally `LLM_PRIMARY_PROVIDER` / `LLM_FALLBACK_PROVIDER` (`groq`|`gemini`), `GROQ_MODEL`, `GEMINI_MODEL`. Keys are server-only: never `VITE_*`.
3. Admin: **Sources** -> tick "terms reviewed" -> **Enable** each provider (the database refuses otherwise: SRC-02/04).
4. **Find gigs with AI** -> choose a provider -> **Find gigs**.

Keyless demo: `MOCK_AI_PORT=4100 npm run mock:ai -w apps/api`, then set `GROQ_BASE_URL`, `GEMINI_BASE_URL` (see `.env.example`) and `SOURCING_ALLOW_PRIVATE_HOSTS=true` with dummy keys. The mock returns open, closed, paused, login-walled, removed, invented, internal-address and redirecting links, and a gig whose claimed pay is false.

## FRD traceability
| FRD | How it is met |
|---|---|
| SRC-01/02/05 | Each provider is a source row with `access_method=official_api`; every gig keeps `source_id`; shown in queue and detail |
| SRC-03, T14 | Provider failure -> run `failed`, source `health=unavailable` + reason; existing gigs untouched |
| SRC-04, s.24 | No login/CAPTCHA/robots bypass (verifier). Server visits **public pages only**: private/loopback/metadata addresses, odd ports, credentials in URLs and redirects to internal hosts are refused |
| DISC-01..05 | Candidates carry origin URL; 19-column fields extracted; posted date stored or `not_found` |
| DISC-02 | Module left to the classifier: M1-M6 or "no module" for manual classification |
| DISC-06, DED-01..04 | Re-running creates nothing new (tested: Groq twice, Groq then Gemini, `?utm_` links) |
| DISC-07 | Rejections and failures are logged (`discovery_errors`) and listed on the page; a run with any is `partial`, never `succeeded` |
| VER-01..08 | Existing verifier; availability comes from the real page, not from the AI |
| s.13 / T07 / T08 | Nothing invented: doubtful values stored empty; AI pay/date removed unless found on the page; AI text fields listed in `ai_generated_fields`; AI evidence rows flagged `is_ai_generated` |
| s.23 Privacy | Prompt forbids personal data; e-mails and phone numbers are scrubbed from stored text |
| REV-01..08, s.21 | Gigs enter Review pending; queue now filters by module, **source**, status and **confidence** |
| Security / T15 | Keys only in env; `npm run verify:secrets` scans for keys, `.env` files and `VITE_` leaks |

## Known limitations
* The verifier needs explicit wording ("accepting applications") plus an Apply button for **Active**. Many real boards word it differently or render with JavaScript, so many real gigs will land in **Needs review**. That is the safe direction. An AI page assessor (architecture doc s.4) is not implemented.
* Gemini grounding links are Google redirects, so Gemini is checked at site level, weaker than Groq's exact-page check.
* The date check understands common written forms (ISO, "Nov 1, 2026", "1 November 2026"); relative dates ("3 days ago") are not accepted, so such dates are left unknown.
* SSRF guard resolves DNS then fetches, so a DNS-rebinding race is theoretically possible. Pinning the resolved IP would need a custom HTTP agent.
* Run progress is in memory; after an API restart a running run is closed as failed.
* Provider model ids and request formats change; they were confirmed against the providers' docs in November 2026 and are overridable (`GROQ_MODEL`, `GEMINI_MODEL`). Free-tier quotas apply.
* Tested against a mock of both providers and a real MySQL 8.0.46. **Not tested against live Groq or Gemini** (no keys available).
