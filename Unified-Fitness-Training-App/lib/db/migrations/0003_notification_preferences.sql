-- New and existing profiles start with all mobile notification preferences off.
ALTER TABLE training_profile
  ADD COLUMN IF NOT EXISTS notification_preferences jsonb NOT NULL
    DEFAULT '{"workoutReminders":false,"activityImports":false,"weeklySummary":false}'::jsonb;
