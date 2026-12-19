BEGIN;

ALTER TABLE lift_sessions
  ADD COLUMN IF NOT EXISTS competition boolean NOT NULL DEFAULT false;
ALTER TABLE training_activities
  ADD COLUMN IF NOT EXISTS competition boolean NOT NULL DEFAULT false;

COMMIT;
