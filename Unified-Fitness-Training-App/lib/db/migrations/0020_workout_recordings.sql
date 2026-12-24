BEGIN;

CREATE TABLE IF NOT EXISTS workout_recordings (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  run_id integer CONSTRAINT workout_recordings_run_id_unique UNIQUE REFERENCES runs(id) ON DELETE CASCADE,
  lift_session_id integer CONSTRAINT workout_recordings_lift_session_id_unique UNIQUE REFERENCES lift_sessions(id) ON DELETE CASCADE,
  training_activity_id integer CONSTRAINT workout_recordings_training_activity_id_unique UNIQUE REFERENCES training_activities(id) ON DELETE CASCADE,
  source text NOT NULL,
  state text NOT NULL,
  version integer NOT NULL,
  stats jsonb, laps jsonb, readings jsonb, split_type text,
  CONSTRAINT workout_recordings_one_workout CHECK (num_nonnulls(run_id, lift_session_id, training_activity_id) = 1),
  CONSTRAINT workout_recordings_source CHECK (source IN ('garmin', 'coros', 'file')),
  CONSTRAINT workout_recordings_state CHECK (
    (state = 'ready' AND num_nonnulls(stats, laps, readings, split_type) = 4 AND split_type IN ('laps', 'splits')) OR
    (state = 'none' AND source <> 'file' AND num_nonnulls(stats, laps, readings, split_type) = 0)
  )
);

ALTER TABLE device_activities ADD COLUMN IF NOT EXISTS recording_failures integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS device_workout_idx ON device_activities(user_id, workout_kind, workout_id);
-- A provider cooldown is independent of the summary sync schedule.
ALTER TABLE device_connections ADD COLUMN IF NOT EXISTS recording_retry_at timestamptz;

COMMIT;
