-- Existing plans keep their phases and start with an empty weekly schedule.
ALTER TABLE training_plans ADD COLUMN IF NOT EXISTS programming jsonb
  NOT NULL DEFAULT '{"interval":"weeks","weeks":1,"sessions":[]}'::jsonb;
