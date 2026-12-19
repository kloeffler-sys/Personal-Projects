import { usersTable } from "./users";
import { pgTable, boolean, serial, text, timestamp, date, index, uuid, uniqueIndex, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const liftSessionsTable = pgTable("lift_sessions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  clientSessionId: uuid("client_session_id"),
  name: text("name"),
  durationSeconds: integer("duration_seconds"),
  competition: boolean("competition").notNull().default(false),
  date: date("date", { mode: "string" }).notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("lift_sessions_user_client_session_id_idx").on(table.userId, table.clientSessionId),
  index("lift_sessions_date_id_idx").on(table.date, table.id),
]);

export const insertLiftSessionSchema = createInsertSchema(liftSessionsTable).omit({ id: true, userId: true, createdAt: true, updatedAt: true });
export type InsertLiftSession = z.infer<typeof insertLiftSessionSchema>;
export type LiftSession = typeof liftSessionsTable.$inferSelect;
