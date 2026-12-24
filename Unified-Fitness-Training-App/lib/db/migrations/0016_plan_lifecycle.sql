BEGIN;

ALTER TABLE training_plans
  ADD COLUMN IF NOT EXISTS ended_on date,
  ADD COLUMN IF NOT EXISTS for_group boolean NOT NULL DEFAULT false;

COMMIT;
