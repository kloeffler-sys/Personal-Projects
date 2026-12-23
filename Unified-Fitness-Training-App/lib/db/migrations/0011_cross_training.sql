BEGIN;

ALTER TABLE training_activities
  ADD COLUMN IF NOT EXISTS activity_detail text,
  ADD COLUMN IF NOT EXISTS carried_weight_lbs numeric(5,1),
  ALTER COLUMN distance_miles TYPE numeric(11,5);

COMMIT;
