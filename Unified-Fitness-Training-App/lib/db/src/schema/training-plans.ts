import { usersTable } from "./users";
import type { Programming } from "@workspace/planning";
import { pgTable, serial, text, integer, date, timestamp, jsonb, boolean } from "drizzle-orm/pg-core";

export const trainingPlansTable = pgTable("training_plans", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  name: text("name").notNull(),
  eventName: text("event_name"),
  targetDate: date("target_date", { mode: "string" }),
  totalWeeks: integer("total_weeks").notNull().default(12),
  focusAreas: jsonb("focus_areas").$type<string[]>().notNull().default([]),
  templateType: text("template_type").notNull().default("custom"), // 'custom' | 'prebuilt'
  prebuiltKey: text("prebuilt_key"),   // e.g. 'basic-5k', 'half-marathon-build'
  notes: text("notes"),
  startDate: date("start_date", { mode: "string" }),
  endedOn: date("ended_on", { mode: "string" }),
  forGroup: boolean("for_group").notNull().default(false),
  programming: jsonb("programming").$type<Programming>().notNull().default({ interval: "weeks", weeks: 1, sessions: [] }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type TrainingPlan = typeof trainingPlansTable.$inferSelect;
export type InsertTrainingPlan = typeof trainingPlansTable.$inferInsert;
