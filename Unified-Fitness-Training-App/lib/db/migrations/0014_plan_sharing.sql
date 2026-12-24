BEGIN;

CREATE TABLE IF NOT EXISTS plan_invites (
  plan_id integer PRIMARY KEY REFERENCES training_plans(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plan_follows (
  id serial PRIMARY KEY,
  source_plan_id integer NOT NULL REFERENCES training_plans(id) ON DELETE CASCADE,
  copy_plan_id integer NOT NULL UNIQUE REFERENCES training_plans(id) ON DELETE CASCADE,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  share_progress boolean NOT NULL,
  joined_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_plan_id, user_id)
);

CREATE TABLE IF NOT EXISTS plan_follow_templates (
  follow_id integer NOT NULL REFERENCES plan_follows(id) ON DELETE CASCADE,
  source_template_id integer NOT NULL,
  template_id integer REFERENCES workout_templates(id) ON DELETE SET NULL,
  PRIMARY KEY (follow_id, source_template_id)
);

COMMIT;
