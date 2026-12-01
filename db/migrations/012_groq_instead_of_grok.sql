-- migrate:up
-- The provider is Groq (groq.com), not xAI Grok. Convert the source created by 011 so existing runs and gigs keep their link.
UPDATE sources
   SET code = 'GROQ_SEARCH', name = 'Groq web search (compound)', base_url = 'https://api.groq.com/openai/v1', adapter_key = 'groq',
       access_method_notes = 'Official Groq API (OpenAI-compatible) using a groq/compound model with built-in web search; cited pages come back with the answer. Review Groq terms, then enable.'
 WHERE adapter_key = 'grok';
UPDATE gigs SET external_gig_id = CONCAT('groq-', SUBSTRING(external_gig_id, 6)) WHERE external_gig_id LIKE 'grok-%';

-- migrate:down
UPDATE gigs SET external_gig_id = CONCAT('grok-', SUBSTRING(external_gig_id, 6)) WHERE external_gig_id LIKE 'groq-%';
UPDATE sources SET code = 'GROK_SEARCH', name = 'Grok (xAI) web search', base_url = 'https://api.x.ai/v1', adapter_key = 'grok' WHERE adapter_key = 'groq';
