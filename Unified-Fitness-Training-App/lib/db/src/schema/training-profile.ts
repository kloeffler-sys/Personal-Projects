import { sql } from "drizzle-orm";
import { usersTable } from "./users";
import { check, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

const notificationDefaults = {
  workoutReminders: false,
  activityImports: false,
  weeklySummary: false,
};

export const trainingProfileTable = pgTable("training_profile", {
  userId: integer("user_id").primaryKey().references(() => usersTable.id),
  maxHeartRate: integer("max_heart_rate"),
  weekStartsOn: integer("week_starts_on").$type<1 | 0 | 6>().notNull().default(1),
  displayName: text("display_name"),
  dashboardModalities: jsonb("dashboard_modalities").$type<string[]>().notNull().default(["running", "strength"]),
  notificationPreferences: jsonb("notification_preferences").$type<typeof notificationDefaults>()
    .notNull().default(notificationDefaults),
  primarySport: text("primary_sport").notNull().default("running"),
  focusAreas: jsonb("focus_areas").$type<string[]>().notNull().default(["Endurance"]),
  favoriteModalities: jsonb("favorite_modalities").$type<string[]>().notNull().default(["running"]),
  trainingDaysPerWeek: integer("training_days_per_week").notNull().default(5),
  goalDescription: text("goal_description"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, table => [
  check("training_profile_week_starts_on_check", sql`${table.weekStartsOn} IN (1, 0, 6)`),
  check("training_profile_max_heart_rate_check", sql`${table.maxHeartRate} BETWEEN 120 AND 230`),
]);

export type TrainingProfile = typeof trainingProfileTable.$inferSelect;
