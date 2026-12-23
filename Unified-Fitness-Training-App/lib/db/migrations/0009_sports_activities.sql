BEGIN;

ALTER TABLE training_activities
  ADD COLUMN IF NOT EXISTS sport_type text,
  ADD COLUMN IF NOT EXISTS sport_name text,
  ADD COLUMN IF NOT EXISTS sport_session text;

COMMIT;
