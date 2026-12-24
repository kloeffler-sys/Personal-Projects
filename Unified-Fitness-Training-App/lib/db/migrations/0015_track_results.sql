BEGIN;

-- A null activity identifies an independent result entered on the PRs page.
ALTER TABLE performance_results
  ADD COLUMN IF NOT EXISTS training_activity_id integer REFERENCES training_activities(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS order_index integer,
  ADD COLUMN IF NOT EXISTS timing text CONSTRAINT performance_results_timing_check CHECK (timing IN ('hand', 'gates'));

CREATE INDEX IF NOT EXISTS performance_results_training_activity_id_idx
  ON performance_results(training_activity_id);

COMMIT;
