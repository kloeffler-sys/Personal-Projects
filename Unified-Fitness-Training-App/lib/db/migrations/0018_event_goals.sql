BEGIN;

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS distance_meters numeric(10,2)
    CONSTRAINT events_distance_meters_check CHECK (distance_meters > 0 AND distance_meters <= 99999999.99),
  ADD COLUMN IF NOT EXISTS distance_unit text
    CONSTRAINT events_distance_unit_check CHECK (distance_unit IN ('mi', 'km', 'm', 'yd'))
    CONSTRAINT events_distance_pair_check CHECK ((distance_meters IS NULL) = (distance_unit IS NULL)),
  ADD COLUMN IF NOT EXISTS goal_time_seconds integer
    CONSTRAINT events_goal_time_check CHECK (goal_time_seconds BETWEEN 1 AND 359999),
  ADD COLUMN IF NOT EXISTS goal text
    CONSTRAINT events_goal_check CHECK (length(btrim(goal)) <= 100);

COMMIT;
