import { pgTable, serial, text, timestamp, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const liftSessionsTable = pgTable("lift_sessions", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertLiftSessionSchema = createInsertSchema(liftSessionsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertLiftSession = z.infer<typeof insertLiftSessionSchema>;
export type LiftSession = typeof liftSessionsTable.$inferSelect;
