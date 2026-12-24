import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, numeric, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import type { EventDistanceUnit, WorkoutType } from "@workspace/planning";
import { usersTable } from "./users";

export const eventsTable = pgTable("events", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  startTime: text("start_time"),
  sport: text("sport").$type<WorkoutType>(),
  distanceMeters: numeric("distance_meters", { precision: 10, scale: 2, mode: "number" }),
  distanceUnit: text("distance_unit").$type<EventDistanceUnit>(),
  goalTimeSeconds: integer("goal_time_seconds"),
  goal: text("goal"),
  location: text("location"),
  notes: text("notes"),
  planPromptHidden: boolean("plan_prompt_hidden").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, table => [
  index("events_user_id_idx").on(table.userId),
  check("events_distance_meters_check", sql`${table.distanceMeters} > 0 AND ${table.distanceMeters} <= 99999999.99`),
  check("events_distance_unit_check", sql`${table.distanceUnit} IN ('mi', 'km', 'm', 'yd')`),
  check("events_distance_pair_check", sql`(${table.distanceMeters} IS NULL) = (${table.distanceUnit} IS NULL)`),
  check("events_goal_time_check", sql`${table.goalTimeSeconds} BETWEEN 1 AND 359999`),
  check("events_goal_check", sql`length(btrim(${table.goal})) <= 100`),
]);
