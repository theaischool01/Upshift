-- migrate:up
-- AI search sources: Grok (xAI) and Gemini (Google) are used as official-API gig finders.
-- They start DISABLED. chk_sources_enable_requires_review means an admin must record the access method
-- and review the provider's terms (Sources page) before either can be switched on.
INSERT INTO sources (code, name, base_url, access_method, access_method_notes, adapter_key, rate_limit_per_minute, enablement, health, referral_required) VALUES
('GROK_SEARCH','Grok (xAI) web search','https://api.x.ai/v1','official_api',
 'Official xAI Responses API with the web_search tool. Returns candidate listings with cited URLs. Review xAI terms, then enable.',
 'grok', 6, 'disabled', 'unknown', 0),
('GEMINI_SEARCH','Gemini (Google) grounded search','https://generativelanguage.googleapis.com/v1beta','official_api',
 'Official Gemini API with Grounding with Google Search. Returns candidate listings with grounding sources. Review Google terms, then enable.',
 'gemini', 6, 'disabled', 'unknown', 0);

INSERT INTO settings (key_name, value, description) VALUES
('sourcing.max_candidates_per_run', '10',   'Most gigs one AI sourcing run may ask a provider for'),
('sourcing.require_grounding',      'true', 'If true, a gig whose link/site was not among the provider''s search citations is rejected, not saved');

-- Which gigs each AI run found (a gig's own last_run_id moves on every later run, so history needs its own record)
CREATE TABLE sourcing_run_gigs (
  run_id BIGINT UNSIGNED NOT NULL,
  gig_id BIGINT UNSIGNED NOT NULL,
  is_new TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (run_id, gig_id),
  KEY ix_srg_gig (gig_id),
  CONSTRAINT fk_srg_run FOREIGN KEY (run_id) REFERENCES discovery_runs(id),
  CONSTRAINT fk_srg_gig FOREIGN KEY (gig_id) REFERENCES gigs(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- migrate:down
DROP TABLE IF EXISTS sourcing_run_gigs;
DELETE FROM settings WHERE key_name IN ('sourcing.max_candidates_per_run','sourcing.require_grounding');
DELETE FROM sources WHERE code IN ('GROK_SEARCH','GEMINI_SEARCH');
