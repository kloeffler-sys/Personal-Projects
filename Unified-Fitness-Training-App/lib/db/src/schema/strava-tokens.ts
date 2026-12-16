import { usersTable } from "./users";
import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";

export const stravaTokensTable = pgTable("strava_tokens", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().unique().references(() => usersTable.id),
  athleteId: integer("athlete_id").notNull(),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token").notNull(),
  expiresAt: integer("expires_at").notNull(), // Unix timestamp seconds
  scope: text("scope"),
  athleteName: text("athlete_name"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type StravaToken = typeof stravaTokensTable.$inferSelect;
