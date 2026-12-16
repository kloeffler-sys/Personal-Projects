-- No row represents a still-planned session. Leave all existing logs and plans alone.
CREATE TABLE IF NOT EXISTS plan_session_links (
  id serial PRIMARY KEY,
  plan_id integer NOT NULL REFERENCES training_plans(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  status text NOT NULL,
  run_id integer REFERENCES runs(id) ON DELETE SET NULL,
  lift_session_id integer REFERENCES lift_sessions(id) ON DELETE SET NULL,
  training_activity_id integer REFERENCES training_activities(id) ON DELETE SET NULL,
  skip_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT plan_session_links_target CHECK (
    (status = 'completed' AND skip_reason IS NULL AND num_nonnulls(run_id, lift_session_id, training_activity_id) = 1)
    OR (status = 'skipped' AND num_nonnulls(run_id, lift_session_id, training_activity_id) = 0)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS plan_session_links_session_idx ON plan_session_links(plan_id, session_id);
CREATE UNIQUE INDEX IF NOT EXISTS plan_session_links_run_idx ON plan_session_links(run_id);
CREATE UNIQUE INDEX IF NOT EXISTS plan_session_links_lift_idx ON plan_session_links(lift_session_id);
CREATE UNIQUE INDEX IF NOT EXISTS plan_session_links_activity_idx ON plan_session_links(training_activity_id);

-- A foreign key's SET NULL action would otherwise violate the completed-row
-- constraint. Remove that association during the action, before CHECK runs.
CREATE OR REPLACE FUNCTION reset_deleted_workout_link() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM plan_session_links WHERE id = OLD.id;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE TRIGGER plan_session_links_reset_deleted
BEFORE UPDATE OF run_id, lift_session_id, training_activity_id ON plan_session_links
FOR EACH ROW WHEN (
  pg_trigger_depth() > 0 AND OLD.status = 'completed' AND NEW.status = 'completed'
  AND NEW.run_id IS NULL AND NEW.lift_session_id IS NULL AND NEW.training_activity_id IS NULL
)
EXECUTE FUNCTION reset_deleted_workout_link();
