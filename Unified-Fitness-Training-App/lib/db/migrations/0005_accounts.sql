-- Run on an existing database at 0004 before accepting new traffic.
-- Set the optional uft.bootstrap_email GUC as described in README.md.
-- Claiming the legacy history also requires UFT_BOOTSTRAP_TOKEN on the API.
BEGIN;

CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions (user_id);
CREATE INDEX IF NOT EXISTS user_sessions_expiry_idx ON user_sessions (expires_at);

DO $$
DECLARE
  owner_id integer;
  relation_name text;
  owner_email text := coalesce(nullif(lower(trim(current_setting('uft.bootstrap_email', true))), ''), 'owner@bootstrap.invalid');
BEGIN
  LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE;
  IF NOT EXISTS (SELECT 1 FROM users) THEN
    INSERT INTO users (email) VALUES (owner_email) RETURNING id INTO owner_id;
  ELSE
    SELECT id INTO owner_id FROM users ORDER BY id LIMIT 1;
  END IF;
  FOREACH relation_name IN ARRAY ARRAY['runs', 'lift_sessions', 'workout_templates',
      'training_activities', 'training_plans', 'training_profile', 'strava_tokens']
  LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS user_id integer REFERENCES users(id)', relation_name);
    EXECUTE format('UPDATE %I SET user_id = $1 WHERE user_id IS NULL', relation_name) USING owner_id;
    EXECUTE format('ALTER TABLE %I ALTER COLUMN user_id SET NOT NULL', relation_name);
  END LOOP;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
      AND table_name = 'training_profile' AND column_name = 'id') THEN
    ALTER TABLE training_profile DROP COLUMN id, ADD PRIMARY KEY (user_id);
  END IF;
END $$;

DROP INDEX IF EXISTS runs_client_session_id_idx;
DROP INDEX IF EXISTS lift_sessions_client_session_id_idx;
DROP INDEX IF EXISTS training_activities_client_session_id_idx;
CREATE UNIQUE INDEX IF NOT EXISTS runs_user_client_session_id_idx ON runs(user_id, client_session_id);
CREATE UNIQUE INDEX IF NOT EXISTS lift_sessions_user_client_session_id_idx ON lift_sessions(user_id, client_session_id);
CREATE UNIQUE INDEX IF NOT EXISTS training_activities_user_client_session_id_idx ON training_activities(user_id, client_session_id);
ALTER TABLE runs DROP CONSTRAINT IF EXISTS runs_strava_id_unique, DROP CONSTRAINT IF EXISTS runs_strava_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS runs_user_strava_id_idx ON runs(user_id, strava_id);

-- The old application could keep several different Strava athlete tokens.
-- Retain the newest as the active connection and preserve any others offline
-- from the app's read paths. Never silently discard a legacy connection.
ALTER TABLE strava_tokens DROP CONSTRAINT IF EXISTS strava_tokens_athlete_id_unique,
  DROP CONSTRAINT IF EXISTS strava_tokens_athlete_id_key;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM strava_tokens GROUP BY user_id HAVING count(*) > 1) THEN
    CREATE TABLE IF NOT EXISTS strava_tokens_legacy (LIKE strava_tokens);
    REVOKE ALL ON strava_tokens_legacy FROM PUBLIC;
    WITH ranked AS (
      SELECT id, row_number() OVER (PARTITION BY user_id ORDER BY updated_at DESC, id DESC) AS rank
      FROM strava_tokens
    ), archived AS (
      DELETE FROM strava_tokens WHERE id IN (SELECT id FROM ranked WHERE rank > 1) RETURNING *
    )
    INSERT INTO strava_tokens_legacy SELECT * FROM archived;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'strava_tokens'::regclass
      AND conname = 'strava_tokens_user_id_unique') THEN
    ALTER TABLE strava_tokens ADD CONSTRAINT strava_tokens_user_id_unique UNIQUE (user_id);
  END IF;
END $$;
COMMIT;
