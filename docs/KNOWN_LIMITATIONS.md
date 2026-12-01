# UpShift Platform — Known Limitations & Operational Considerations

## 1. External Source Web Reading & Anti-Bot Protection
* **Permitted Access Restrictions**: Per Section 5 of the UpShift specification, the platform strictly prohibits login bypass, CAPTCHA bypass, paywall evasion, rate-limit evasion, and scraping prohibited pages.
* **JavaScript-Heavy Portals**: External job boards that render application state purely via client-side JavaScript or WebSockets without an official API or public RSS feed cannot be fully scraped automatically. In these cases, UpShift marks the source as `manual_only` or routes the record to the human Analyzer queue.
* **Rate Limits**: Configured rate limits (10–20 requests/min) prevent IP blocking. If a source encounters temporary 429 errors, the adapter logs the incident to `source_fetch_logs` and continues processing remaining sources.

## 2. Dual-Stage AI Validation
* **Grounding in Real Page Text**: The AI stage extracts compensation and availability signals only when explicit evidence exists. If a portal does not disclose compensation, the field remains `null` and displays as "Not disclosed". The AI never invents dates or rates.
* **Uncertain Classification**: If an opportunity does not clearly map to M1 through M6, confidence drops below 0.70 and the record is routed to `NEEDS_REVIEW`.

## 3. Human Referral Management
* **Zero Automated Actions**: The platform never automatically creates accounts on external portals, clicks referral links on behalf of users, or submits applications. The Analyzer must click **OPEN ORIGINAL GIG**, perform the external action directly in their browser, and paste the referral ID/URL.

## 4. Environment & Deployment
* **Supabase Local Fallback**: When `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are not set in `.env`, the system runs in Functional Demo Mode with an in-memory/JSON store. In production on Vercel, Supabase connection variables should be provided in Vercel Project Settings.
