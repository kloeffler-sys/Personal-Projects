-- Calendar display only. Training weeks remain Monday through Sunday.
ALTER TABLE training_profile
  ADD COLUMN IF NOT EXISTS week_starts_on integer NOT NULL DEFAULT 1
    CONSTRAINT training_profile_week_starts_on_check CHECK (week_starts_on IN (1, 0, 6));
