BEGIN;

CREATE TABLE IF NOT EXISTS calendar_connections (
  user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  credentials text,
  calendar_id text,
  time_zone text NOT NULL,
  status text NOT NULL DEFAULT 'disconnected'
    CONSTRAINT calendar_connections_status_check CHECK (status IN ('active','needs_reconnect','calendar_missing','disconnected')),
  last_success timestamptz,
  last_changed timestamptz,
  next_attempt timestamptz NOT NULL DEFAULT now(),
  failures integer NOT NULL DEFAULT 0,
  error_code text,
  lease_id uuid,
  lease_until timestamptz
);
CREATE INDEX IF NOT EXISTS calendar_due_idx ON calendar_connections(status, next_attempt);

-- The remote event still needs removing after the local plan is deleted.
CREATE TABLE IF NOT EXISTS calendar_entries (
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id integer NOT NULL,
  session_id uuid NOT NULL,
  event_id text NOT NULL,
  date date NOT NULL,
  hash text NOT NULL,
  PRIMARY KEY (user_id, plan_id, session_id)
);
COMMIT;
