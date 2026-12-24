import { boolean, date, index, integer, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import type { WorkoutType } from "@workspace/planning";
import { usersTable } from "./users";

export const eventsTable = pgTable("events", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  startTime: text("start_time"),
  sport: text("sport").$type<WorkoutType>(),
  location: text("location"),
  notes: text("notes"),
  planPromptHidden: boolean("plan_prompt_hidden").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, table => [index("events_user_id_idx").on(table.userId)]);
