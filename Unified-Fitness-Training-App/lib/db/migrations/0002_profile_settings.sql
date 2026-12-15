-- Existing profiles keep their training goals, favorite modalities and weekly targets.
ALTER TABLE training_profile
  ADD COLUMN IF NOT EXISTS display_name text,
  ADD COLUMN IF NOT EXISTS dashboard_modalities jsonb NOT NULL DEFAULT '["running","strength"]'::jsonb;
