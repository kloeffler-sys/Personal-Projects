import { sql } from "drizzle-orm";
import { usersTable } from "./users";
import { check, pgTable, serial, text, integer, numeric, timestamp, date, boolean, uuid, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const runsTable = pgTable("runs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  clientSessionId: uuid("client_session_id"),
  date: date("date", { mode: "string" }).notNull(),
  distanceMiles: numeric("distance_miles", { precision: 8, scale: 3 }).notNull(),
  durationSeconds: integer("duration_seconds").notNull(),
  avgHr: integer("avg_hr"),
  maxHr: integer("max_hr"),
  type: text("type").notNull().default("Easy"),
  typeSource: text("type_source", { enum: ["athlete", "plan", "import", "detected"] }),
  typeConfirmed: boolean("type_confirmed").notNull().default(false),
  // Allow an athlete editing the previous revision to win over detection.
  detectedFromAt: timestamp("detected_from_at", { withTimezone: true }),
  detectedFromType: text("detected_from_type"),
  treadmill: boolean("treadmill").notNull().default(false),
  inclinePercent: numeric("incline_percent", { precision: 4, scale: 1 }),
  elevationGainFeet: integer("elevation_gain_feet"),
  notes: text("notes"),
  rpe: integer("rpe"),
  stravaId: text("strava_id"), // Strava activity ID — null for manually logged runs
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("runs_type_source_check", sql`${table.typeSource} IN ('athlete', 'plan', 'import', 'detected')`),
  uniqueIndex("runs_user_strava_id_idx").on(table.userId, table.stravaId),
  uniqueIndex("runs_user_client_session_id_idx").on(table.userId, table.clientSessionId),
]);

export const insertRunSchema = createInsertSchema(runsTable).omit({ id: true, userId: true, createdAt: true, updatedAt: true });
export type InsertRun = z.infer<typeof insertRunSchema>;
export type Run = typeof runsTable.$inferSelect;
