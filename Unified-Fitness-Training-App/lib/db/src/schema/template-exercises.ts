import { pgTable, serial, text, integer, numeric, timestamp } from "drizzle-orm/pg-core";
import { workoutTemplatesTable } from "./workout-templates";

export const templateExercisesTable = pgTable("template_exercises", {
  id: serial("id").primaryKey(),
  templateId: integer("template_id").notNull().references(() => workoutTemplatesTable.id, { onDelete: "cascade" }),
  exerciseName: text("exercise_name").notNull(),
  orderIndex: integer("order_index").notNull().default(0),
  defaultSets: integer("default_sets").notNull().default(3),
  defaultReps: integer("default_reps").notNull().default(8),
  defaultWeightLbs: numeric("default_weight_lbs", { precision: 8, scale: 2 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type TemplateExercise = typeof templateExercisesTable.$inferSelect;
