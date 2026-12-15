-- For an existing Replit database. Run once instead of pushing the Drizzle schema.
-- Old workouts keep NULL for fields that were never recorded.
BEGIN;

ALTER TABLE runs ADD COLUMN IF NOT EXISTS client_session_id uuid;
ALTER TABLE training_activities
  ADD COLUMN IF NOT EXISTS client_session_id uuid,
  ADD COLUMN IF NOT EXISTS duration_seconds integer;
ALTER TABLE lift_sessions
  ADD COLUMN IF NOT EXISTS client_session_id uuid,
  ADD COLUMN IF NOT EXISTS name text,
  ADD COLUMN IF NOT EXISTS duration_seconds integer;

-- A missing id is allowed on any number of manually entered historical workouts.
CREATE UNIQUE INDEX IF NOT EXISTS runs_client_session_id_idx ON runs (client_session_id);
CREATE UNIQUE INDEX IF NOT EXISTS training_activities_client_session_id_idx ON training_activities (client_session_id);
CREATE UNIQUE INDEX IF NOT EXISTS lift_sessions_client_session_id_idx ON lift_sessions (client_session_id);
CREATE INDEX IF NOT EXISTS lift_sessions_date_id_idx ON lift_sessions (date, id);
CREATE INDEX IF NOT EXISTS exercises_session_order_idx ON exercises (session_id, order_index);
CREATE INDEX IF NOT EXISTS lift_sets_exercise_number_idx ON lift_sets (exercise_id, set_number);

COMMIT;
