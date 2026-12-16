import { usersTable } from "./users";
import { pgTable, integer, serial, text, timestamp } from "drizzle-orm/pg-core";

export const workoutTemplatesTable = pgTable("workout_templates", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type WorkoutTemplate = typeof workoutTemplatesTable.$inferSelect;
