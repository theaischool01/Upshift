-- migrate:up
-- SAMPLE_CSV gigs point at this project's own local test pages (/fixtures), so a polite default of
-- 10 requests/minute only makes the demo slow (150 gigs would take 15 minutes). 600/min is still throttled.
UPDATE sources SET rate_limit_per_minute = 600 WHERE code = 'SAMPLE_CSV' AND rate_limit_per_minute = 10;

-- migrate:down
UPDATE sources SET rate_limit_per_minute = 10 WHERE code = 'SAMPLE_CSV' AND rate_limit_per_minute = 600;
