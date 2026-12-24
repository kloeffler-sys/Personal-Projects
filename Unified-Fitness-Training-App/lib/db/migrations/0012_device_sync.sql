BEGIN;
CREATE TABLE IF NOT EXISTS device_connections (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  credentials text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  sync_from timestamptz NOT NULL,
  last_attempt timestamptz, last_success timestamptz, next_attempt timestamptz NOT NULL,
  failures integer NOT NULL DEFAULT 0, error_code text,
  lease_id uuid, lease_until timestamptz,
  day_signatures jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (user_id, provider)
);
CREATE INDEX IF NOT EXISTS device_due_idx ON device_connections(status,next_attempt);

-- Preserve reservations when disconnecting to prevent quota resets on reconnect.
CREATE TABLE IF NOT EXISTS device_downloads (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reserved_at timestamptz NOT NULL, files integer NOT NULL
);
CREATE INDEX IF NOT EXISTS device_download_idx ON device_downloads(user_id,reserved_at);

-- Intentionally no FK to a workout. Deletion leaves the import receipt intact.
CREATE TABLE IF NOT EXISTS device_activities (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL, activity_key text NOT NULL, start_time timestamptz NOT NULL,
  state text NOT NULL, reason text, summary jsonb,
  workout_kind text, workout_id integer, other_id integer, imported_at timestamptz,
  workout_updated_at timestamptz, pair_resolved boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS device_receipt_idx ON device_activities(user_id,provider,activity_key);
CREATE INDEX IF NOT EXISTS device_review_idx ON device_activities(user_id,state,start_time);
COMMIT;
