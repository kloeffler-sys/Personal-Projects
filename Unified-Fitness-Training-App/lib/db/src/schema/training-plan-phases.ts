import type { VolumeTarget } from "@workspace/planning";
import { pgTable, serial, text, integer, numeric, timestamp, jsonb } from "drizzle-orm/pg-core";
import { trainingPlansTable } from "./training-plans";

export const trainingPlanPhasesTable = pgTable("training_plan_phases", {
  id: serial("id").primaryKey(),
  planId: integer("plan_id").notNull().references(() => trainingPlansTable.id, { onDelete: "cascade" }),
  phaseName: text("phase_name").notNull(), // Base | Build | Peak | Taper
  weekStart: integer("week_start").notNull(),
  weekEnd: integer("week_end").notNull(),
  volumeTargets: jsonb("volume_targets").$type<VolumeTarget[]>().notNull().default([]),
  weeklyMileageTarget: numeric("weekly_mileage_target", { precision: 6, scale: 1 }),
  weeklyStrengthSessions: integer("weekly_strength_sessions"),
  // Retired. Keep the column so schema pushes preserve existing values.
  weeklySpeedSessions: integer("weekly_speed_sessions"),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type TrainingPlanPhase = typeof trainingPlanPhasesTable.$inferSelect;
export type InsertTrainingPlanPhase = typeof trainingPlanPhasesTable.$inferInsert;
