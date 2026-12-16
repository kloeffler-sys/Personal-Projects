ALTER TABLE training_plan_phases
  ADD COLUMN IF NOT EXISTS volume_targets jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Preserve zero targets and keep speed work separate. Reapplying the migration
-- cannot replace targets added since the first run, including different units.
UPDATE training_plan_phases
SET volume_targets =
  CASE WHEN weekly_mileage_target IS NULL THEN '[]'::jsonb ELSE
    jsonb_build_array(jsonb_build_object('sport', 'run', 'metric', 'miles', 'value', weekly_mileage_target))
  END ||
  CASE WHEN weekly_strength_sessions IS NULL THEN '[]'::jsonb ELSE
    jsonb_build_array(jsonb_build_object('sport', 'strength', 'metric', 'sessions', 'value', weekly_strength_sessions))
  END
WHERE volume_targets = '[]'::jsonb
  AND (weekly_mileage_target IS NOT NULL OR weekly_strength_sessions IS NOT NULL);
