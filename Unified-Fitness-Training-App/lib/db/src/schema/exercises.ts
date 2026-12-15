import { pgTable, serial, text, integer, timestamp, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { liftSessionsTable } from "./lift-sessions";

export const exercisesTable = pgTable("exercises", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").notNull().references(() => liftSessionsTable.id, { onDelete: "cascade" }),
  exerciseName: text("exercise_name").notNull(),
  orderIndex: integer("order_index").notNull().default(0),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("exercises_session_order_idx").on(table.sessionId, table.orderIndex),
]);

export const insertExerciseSchema = createInsertSchema(exercisesTable).omit({ id: true, createdAt: true });
export type InsertExercise = z.infer<typeof insertExerciseSchema>;
export type Exercise = typeof exercisesTable.$inferSelect;
