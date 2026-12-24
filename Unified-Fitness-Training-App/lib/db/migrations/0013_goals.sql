BEGIN;

CREATE TABLE IF NOT EXISTS goals (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport text NOT NULL,
  metric text NOT NULL,
  activity_detail text,
  distance_meters numeric(10,2),
  exercise_name text,
  reps integer,
  target_value numeric(12,3) NOT NULL,
  target_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS goals_user_id_idx ON goals(user_id);

CREATE TABLE IF NOT EXISTS performance_results (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport text NOT NULL,
  metric text NOT NULL,
  activity_detail text,
  distance_meters numeric(10,2),
  exercise_name text,
  reps integer,
  value numeric(12,3) NOT NULL,
  date date NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS performance_results_user_id_idx ON performance_results(user_id);

ALTER TABLE training_activities ADD COLUMN IF NOT EXISTS distance_unit text;

COMMIT;
