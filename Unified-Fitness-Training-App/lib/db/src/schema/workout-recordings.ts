import { sql } from "drizzle-orm";
import { boolean, check, integer, jsonb, pgTable, serial, text } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { runsTable } from "./runs";
import { liftSessionsTable } from "./lift-sessions";
import { trainingActivitiesTable } from "./training-activities";

// Store the private, normalized series separately from all summary queries.
export const workoutRecordingsTable = pgTable("workout_recordings", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  runId: integer("run_id").unique().references(() => runsTable.id, { onDelete: "cascade" }),
  liftSessionId: integer("lift_session_id").unique().references(() => liftSessionsTable.id, { onDelete: "cascade" }),
  trainingActivityId: integer("training_activity_id").unique().references(() => trainingActivitiesTable.id, { onDelete: "cascade" }),
  source: text("source", { enum: ["garmin", "coros", "file"] }).notNull(),
  state: text("state", { enum: ["ready", "none"] }).notNull(),
  version: integer("version").notNull(),
  detection: jsonb("detection"),
  detectionVersion: integer("detection_version"),
  highestHeld: integer("highest_held"),
  heartRateChecked: boolean("heart_rate_checked").notNull().default(false),
  stats: jsonb("stats"),
  laps: jsonb("laps"),
  readings: jsonb("readings"),
  splitType: text("split_type", { enum: ["laps", "splits"] }),
}, t => [
  check("workout_recordings_one_workout", sql`num_nonnulls(${t.runId}, ${t.liftSessionId}, ${t.trainingActivityId}) = 1`),
  check("workout_recordings_source", sql`${t.source} IN ('garmin', 'coros', 'file')`),
  check("workout_recordings_state", sql`
    (${t.state} = 'ready' AND num_nonnulls(${t.stats}, ${t.laps}, ${t.readings}, ${t.splitType}) = 4 AND ${t.splitType} IN ('laps', 'splits')) OR
    (${t.state} = 'none' AND ${t.source} <> 'file' AND num_nonnulls(${t.stats}, ${t.laps}, ${t.readings}, ${t.splitType}) = 0)`),
]);
