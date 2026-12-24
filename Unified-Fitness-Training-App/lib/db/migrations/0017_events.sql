BEGIN;

CREATE TABLE IF NOT EXISTS events (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  date date NOT NULL,
  start_time text,
  sport text,
  location text,
  notes text,
  plan_prompt_hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_user_id_idx ON events(user_id);

COMMIT;
