import { sql } from "drizzle-orm";
import { check, integer, pgTable } from "drizzle-orm/pg-core";
import { eventsTable } from "./events";
import { runsTable } from "./runs";
import { liftSessionsTable } from "./lift-sessions";
import { trainingActivitiesTable } from "./training-activities";

// Keep only the link. Actuals always come from the current workout.
export const eventResultsTable = pgTable("event_results", {
  eventId: integer("event_id").primaryKey().references(() => eventsTable.id, { onDelete: "cascade" }),
  runId: integer("run_id").unique().references(() => runsTable.id, { onDelete: "cascade" }),
  liftSessionId: integer("lift_session_id").unique().references(() => liftSessionsTable.id, { onDelete: "cascade" }),
  trainingActivityId: integer("training_activity_id").unique().references(() => trainingActivitiesTable.id, { onDelete: "cascade" }),
}, table => [
  check("event_results_one_workout", sql`num_nonnulls(${table.runId}, ${table.liftSessionId}, ${table.trainingActivityId}) = 1`),
]);
