import { pgTable, serial, text, integer, numeric, timestamp, date, uuid, uniqueIndex } from "drizzle-orm/pg-core";

export const trainingActivitiesTable = pgTable("training_activities", {
  id: serial("id").primaryKey(),
  clientSessionId: uuid("client_session_id"),
  durationSeconds: integer("duration_seconds"),
  date: date("date", { mode: "string" }).notNull(),
  activityType: text("activity_type").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  distanceMiles: numeric("distance_miles", { precision: 8, scale: 2 }),
  rpe: integer("rpe"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("training_activities_client_session_id_idx").on(table.clientSessionId),
]);

export type TrainingActivity = typeof trainingActivitiesTable.$inferSelect;
export type InsertTrainingActivity = typeof trainingActivitiesTable.$inferInsert;
