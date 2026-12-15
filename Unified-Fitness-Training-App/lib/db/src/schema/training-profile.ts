import { integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const trainingProfileTable = pgTable("training_profile", {
  id: integer("id").primaryKey().default(1),
  displayName: text("display_name"),
  dashboardModalities: jsonb("dashboard_modalities").$type<string[]>().notNull().default(["running", "strength"]),
  primarySport: text("primary_sport").notNull().default("running"),
  focusAreas: jsonb("focus_areas").$type<string[]>().notNull().default(["Endurance"]),
  favoriteModalities: jsonb("favorite_modalities").$type<string[]>().notNull().default(["running"]),
  trainingDaysPerWeek: integer("training_days_per_week").notNull().default(5),
  goalDescription: text("goal_description"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type TrainingProfile = typeof trainingProfileTable.$inferSelect;
