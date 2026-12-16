import { sql } from "drizzle-orm";
import { check, integer, pgTable, serial, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { trainingPlansTable } from "./training-plans";
import { runsTable } from "./runs";
import { liftSessionsTable } from "./lift-sessions";
import { trainingActivitiesTable } from "./training-activities";

// No row means planned. Completed rows point to exactly one source of actuals.
export const planSessionLinksTable = pgTable("plan_session_links", {
  id: serial("id").primaryKey(),
  planId: integer("plan_id").notNull().references(() => trainingPlansTable.id, { onDelete: "cascade" }),
  sessionId: uuid("session_id").notNull(),
  status: text("status", { enum: ["completed", "skipped"] }).notNull(),
  runId: integer("run_id").references(() => runsTable.id, { onDelete: "set null" }),
  liftSessionId: integer("lift_session_id").references(() => liftSessionsTable.id, { onDelete: "set null" }),
  trainingActivityId: integer("training_activity_id").references(() => trainingActivitiesTable.id, { onDelete: "set null" }),
  skipReason: text("skip_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, table => [
  uniqueIndex("plan_session_links_session_idx").on(table.planId, table.sessionId),
  uniqueIndex("plan_session_links_run_idx").on(table.runId),
  uniqueIndex("plan_session_links_lift_idx").on(table.liftSessionId),
  uniqueIndex("plan_session_links_activity_idx").on(table.trainingActivityId),
  check("plan_session_links_target", sql`
    (${table.status} = 'completed' AND ${table.skipReason} IS NULL AND
      num_nonnulls(${table.runId}, ${table.liftSessionId}, ${table.trainingActivityId}) = 1)
    OR (${table.status} = 'skipped' AND
      num_nonnulls(${table.runId}, ${table.liftSessionId}, ${table.trainingActivityId}) = 0)
  `),
]);
