import { pgTable, serial, integer, numeric, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { exercisesTable } from "./exercises";

export const liftSetsTable = pgTable("lift_sets", {
  id: serial("id").primaryKey(),
  exerciseId: integer("exercise_id").notNull().references(() => exercisesTable.id, { onDelete: "cascade" }),
  setNumber: integer("set_number").notNull().default(1),
  weightLbs: numeric("weight_lbs", { precision: 8, scale: 2 }).notNull(),
  reps: integer("reps").notNull(),
  rpe: integer("rpe"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertLiftSetSchema = createInsertSchema(liftSetsTable).omit({ id: true, createdAt: true });
export type InsertLiftSet = z.infer<typeof insertLiftSetSchema>;
export type LiftSet = typeof liftSetsTable.$inferSelect;
