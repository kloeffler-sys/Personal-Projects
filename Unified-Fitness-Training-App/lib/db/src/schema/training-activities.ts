import { usersTable } from "./users";
import type { ActivityDetail, SportType, SportSession } from "@workspace/planning";
import { pgTable, boolean, serial, text, integer, numeric, timestamp, date, uuid, uniqueIndex } from "drizzle-orm/pg-core";

export const trainingActivitiesTable = pgTable("training_activities", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  clientSessionId: uuid("client_session_id"),
  durationSeconds: integer("duration_seconds"),
  competition: boolean("competition").notNull().default(false),
  date: date("date", { mode: "string" }).notNull(),
  activityType: text("activity_type").notNull(),
  activityDetail: text("activity_detail").$type<ActivityDetail>(),
  carriedWeightLbs: numeric("carried_weight_lbs", { precision: 5, scale: 1, mode: "number" }),
  sportType: text("sport_type").$type<SportType>(),
  sportName: text("sport_name"),
  sportSession: text("sport_session").$type<SportSession>(),
  floorsClimbed: integer("floors_climbed"),
  stepsClimbed: integer("steps_climbed"),
  durationMinutes: integer("duration_minutes").notNull(),
  distanceMiles: numeric("distance_miles", { precision: 11, scale: 5 }),
  distanceUnit: text("distance_unit").$type<"m" | "yd">(),
  rpe: integer("rpe"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("training_activities_user_client_session_id_idx").on(table.userId, table.clientSessionId),
]);

export type TrainingActivity = typeof trainingActivitiesTable.$inferSelect;
export type InsertTrainingActivity = typeof trainingActivitiesTable.$inferInsert;
