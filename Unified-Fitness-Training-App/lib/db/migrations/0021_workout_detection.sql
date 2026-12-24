BEGIN;

ALTER TABLE training_profile ADD COLUMN IF NOT EXISTS max_heart_rate integer
  CONSTRAINT training_profile_max_heart_rate_check CHECK (max_heart_rate BETWEEN 120 AND 230);

ALTER TABLE runs
  ADD COLUMN IF NOT EXISTS type_source text
    CONSTRAINT runs_type_source_check CHECK (type_source IN ('athlete', 'plan', 'import', 'detected')),
  ADD COLUMN IF NOT EXISTS type_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS detected_from_at timestamptz,
  ADD COLUMN IF NOT EXISTS detected_from_type text;

ALTER TABLE workout_recordings
  ADD COLUMN IF NOT EXISTS detection jsonb,
  ADD COLUMN IF NOT EXISTS detection_version integer,
  ADD COLUMN IF NOT EXISTS highest_held integer,
  ADD COLUMN IF NOT EXISTS heart_rate_checked boolean NOT NULL DEFAULT false;

-- Leave unknown provenance untouched. Receipt revisions use JavaScript
-- milliseconds, even when the run was created with PostgreSQL microseconds.
UPDATE runs AS r SET type_source = 'import'
WHERE r.type_source IS NULL AND r.type = 'Other' AND r.strava_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM plan_session_links l WHERE l.run_id = r.id)
  AND NOT EXISTS (SELECT 1 FROM event_results e WHERE e.run_id = r.id)
  AND EXISTS (
    SELECT 1 FROM device_activities d
    WHERE d.user_id = r.user_id AND d.workout_kind = 'run' AND d.workout_id = r.id
      AND d.state <> 'dismissed'
      -- A later sync can adopt an existing file and copy its current revision.
      -- In that case require the original creation revision as well.
      AND (d.imported_at IS NOT NULL OR r.created_at = r.updated_at)
      AND date_trunc('milliseconds', r.updated_at) = date_trunc('milliseconds', d.workout_updated_at)
      AND split_part(r.notes, chr(10), 1) = 'Imported from ' ||
        CASE d.provider WHEN 'garmin' THEN 'Garmin' WHEN 'coros' THEN 'COROS' END ||
        ' · ' || to_char(d.start_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  );

COMMIT;
