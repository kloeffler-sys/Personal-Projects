BEGIN;

ALTER TABLE training_activities
  ADD COLUMN IF NOT EXISTS floors_climbed integer,
  ADD COLUMN IF NOT EXISTS steps_climbed integer;

COMMIT;
