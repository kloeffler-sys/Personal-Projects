import { sql } from "drizzle-orm";
import { check, date, index, integer, numeric, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import type { Measure, TrackTiming } from "@workspace/planning";
import { trainingActivitiesTable } from "./training-activities";
import { usersTable } from "./users";

function measureColumns() {
  return {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    sport: text("sport").$type<Measure["sport"]>().notNull(),
    metric: text("metric").$type<Measure["metric"]>().notNull(),
    activityDetail: text("activity_detail").$type<NonNullable<Measure["activityDetail"]>>(),
    distanceMeters: numeric("distance_meters", { precision: 10, scale: 2, mode: "number" }),
    exerciseName: text("exercise_name"),
    reps: integer("reps"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  };
}

export const goalsTable = pgTable("goals", {
  ...measureColumns(),
  targetValue: numeric("target_value", { precision: 12, scale: 3, mode: "number" }).notNull(),
  targetDate: date("target_date", { mode: "string" }),
}, table => [index("goals_user_id_idx").on(table.userId)]);

export const performanceResultsTable = pgTable("performance_results", {
  ...measureColumns(),
  trainingActivityId: integer("training_activity_id").references(() => trainingActivitiesTable.id, { onDelete: "cascade" }),
  orderIndex: integer("order_index"),
  timing: text("timing").$type<TrackTiming>(),
  value: numeric("value", { precision: 12, scale: 3, mode: "number" }).notNull(),
  date: date("date", { mode: "string" }).notNull(),
  notes: text("notes"),
}, table => [
  index("performance_results_user_id_idx").on(table.userId),
  index("performance_results_training_activity_id_idx").on(table.trainingActivityId),
  check("performance_results_timing_check", sql`${table.timing} IN ('hand', 'gates')`),
]);
