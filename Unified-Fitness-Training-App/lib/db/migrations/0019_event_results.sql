-- Each event and workout may participate in only one result. Deleting either
-- removes the link without deleting the other or affecting plan completion.
BEGIN;

CREATE TABLE IF NOT EXISTS event_results (
  event_id integer PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  run_id integer CONSTRAINT event_results_run_id_unique UNIQUE REFERENCES runs(id) ON DELETE CASCADE,
  lift_session_id integer CONSTRAINT event_results_lift_session_id_unique UNIQUE REFERENCES lift_sessions(id) ON DELETE CASCADE,
  training_activity_id integer CONSTRAINT event_results_training_activity_id_unique UNIQUE REFERENCES training_activities(id) ON DELETE CASCADE,
  CONSTRAINT event_results_one_workout CHECK (num_nonnulls(run_id, lift_session_id, training_activity_id) = 1)
);

COMMIT;
