import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

const owner = () => integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" });
const time = (name: string) => timestamp(name, { withTimezone: true });

export const calendarConnectionsTable = pgTable("calendar_connections", {
  userId: owner().primaryKey(),
  credentials: text("credentials"),
  calendarId: text("calendar_id"),
  timeZone: text("time_zone").notNull(),
  status: text("status", { enum: ["active", "needs_reconnect", "calendar_missing", "disconnected"] })
    .notNull().default("disconnected"),
  lastSuccess: time("last_success"), lastChanged: time("last_changed"),
  nextAttempt: time("next_attempt").notNull().defaultNow(),
  failures: integer("failures").notNull().default(0), errorCode: text("error_code"),
  leaseId: uuid("lease_id"), leaseUntil: time("lease_until"),
}, t => [
  index("calendar_due_idx").on(t.status, t.nextAttempt),
  check("calendar_connections_status_check", sql`${t.status} IN ('active','needs_reconnect','calendar_missing','disconnected')`),
]);

export const calendarEntriesTable = pgTable("calendar_entries", {
  userId: owner(), planId: integer("plan_id").notNull(), sessionId: uuid("session_id").notNull(),
  eventId: text("event_id").notNull(), date: date("date", { mode: "string" }).notNull(), hash: text("hash").notNull(),
}, t => [primaryKey({ columns: [t.userId, t.planId, t.sessionId] })]);
