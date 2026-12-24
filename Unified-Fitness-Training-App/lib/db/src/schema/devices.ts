import { boolean, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

const owner = () => integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" });
const source = () => text("provider", { enum: ["garmin", "coros"] }).notNull();
const time = (name: string) => timestamp(name, { withTimezone: true });

export const deviceConnectionsTable = pgTable("device_connections", {
  userId: owner(), provider: source(), credentials: text("credentials").notNull(),
  status: text("status", { enum: ["active", "needs_reconnect"] }).notNull().default("active"),
  syncFrom: time("sync_from").notNull(),
  lastAttempt: time("last_attempt"), lastSuccess: time("last_success"), nextAttempt: time("next_attempt").notNull(),
  failures: integer("failures").notNull().default(0), errorCode: text("error_code"),
  recordingRetryAt: time("recording_retry_at"),
  leaseId: uuid("lease_id"), leaseUntil: time("lease_until"),
  daySignatures: jsonb("day_signatures").$type<Record<string, string>>().notNull().default({}),
}, t => [primaryKey({ columns: [t.userId, t.provider] }), index("device_due_idx").on(t.status, t.nextAttempt)]);

export const deviceDownloadsTable = pgTable("device_downloads", {
  userId: owner(), reservedAt: time("reserved_at").notNull(), files: integer("files").notNull(),
}, t => [index("device_download_idx").on(t.userId, t.reservedAt)]);

export const deviceActivitiesTable = pgTable("device_activities", {
  id: serial("id").primaryKey(), userId: owner(), provider: source(),
  recordingFailures: integer("recording_failures").notNull().default(0),
  activityKey: text("activity_key").notNull(), startTime: time("start_time").notNull(),
  state: text("state", { enum: ["imported", "review", "dismissed"] }).notNull(),
  reason: text("reason"), summary: jsonb("summary").$type<Record<string, unknown>>(),
  workoutKind: text("workout_kind", { enum: ["run", "strength", "activity"] }),
  workoutId: integer("workout_id"), otherId: integer("other_id"),
  importedAt: time("imported_at"), workoutUpdatedAt: time("workout_updated_at"),
  pairResolved: boolean("pair_resolved").notNull().default(false),
  updatedAt: time("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
}, t => [uniqueIndex("device_receipt_idx").on(t.userId, t.provider, t.activityKey),
  index("device_workout_idx").on(t.userId, t.workoutKind, t.workoutId),
  index("device_review_idx").on(t.userId, t.state, t.startTime)]);
