-- migrate:up
-- Remove schema objects the application never uses.
--  * jobs: a job-queue table that no code reads or writes. Discovery runs are tracked in discovery_runs.
--  * four settings rows that no code reads (the pre-publish recheck is always live; the health-check
--    cadence comes from HEALTH_SWEEP_CRON; learner notification channel comes from NOTIFY_LEARNER_WEBHOOK_URL).
DROP TABLE IF EXISTS jobs;
DELETE FROM settings WHERE key_name IN (
  'publish.recheck_max_age_minutes',
  'health.sweep_interval_hours',
  'raw.retention_days',
  'notifications.learner_channel_enabled'
);

-- migrate:down
CREATE TABLE jobs (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  job_type     ENUM('discovery_run','verify_gig','health_sweep','pre_publish_verify','send_notification','csv_import') NOT NULL,
  payload      JSON NOT NULL,
  status       ENUM('queued','running','succeeded','failed','dead') NOT NULL DEFAULT 'queued',
  attempts     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 3,
  run_after    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  locked_by    VARCHAR(80) NULL,
  locked_at    DATETIME(3) NULL,
  last_error   VARCHAR(1000) NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  finished_at  DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY ix_jobs_claim (status, run_after, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT INTO settings (key_name, value, description) VALUES
('publish.recheck_max_age_minutes', '10', 'A pre-publish verification older than this is not accepted'),
('health.sweep_interval_hours', '24', 'Re-check cadence for published gigs'),
('raw.retention_days', '30', 'Retention of raw_extracts content'),
('notifications.learner_channel_enabled', 'false', 'Learner-facing notification channel (webhook/email) on/off');