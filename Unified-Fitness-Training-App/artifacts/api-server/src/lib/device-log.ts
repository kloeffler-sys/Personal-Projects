import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import {
  db, deviceActivitiesTable as receipts, usersTable as users,
  runsTable as runs, liftSessionsTable as lifts, trainingActivitiesTable as activities,
} from "@workspace/db";
import {
  canImport, deviceMarker, deviceReviewSchema, deviceSessionSchema, importId, logEntry, matchesWorkout,
  metersPerMile, recordedStart, startMarker, storedMiles, type DeviceProvider, type DeviceReview,
  type DeviceSession, type ImportEntry, type Logged, type ReviewAction,
} from "@workspace/devices";
import { activityLabel, plannedRunType } from "@workspace/planning";
import { moveWatchRecording } from "./workout-recordings";
import { autoLinkWorkout, moveWatchLink, type Tx } from "./plan-links";

type Receipt = typeof receipts.$inferSelect;
type Kind = NonNullable<Receipt["workoutKind"]>;
type Log = Logged & {
  kind: Kind; id: number; createdAt: Date; updatedAt: Date; label: string;
  activityDetail?: DeviceSession["activityDetail"]; sportType?: DeviceSession["sportType"];
};
const owner = (userId: number, provider: DeviceProvider) =>
  and(eq(receipts.userId, userId), eq(receipts.provider, provider));
const owned = (receipt: Receipt) => and(owner(receipt.userId, receipt.provider), eq(receipts.id, receipt.id));

// Garmin and COROS have separate connection leases. Serialize their short
// database writes for one athlete so each sees the other's possible duplicates.
async function lockLog(tx: Tx, userId: number) {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("no key update");
}

// Exact identity must survive a manual edit to the date or activity. The
// date-only branch is for fuzzy matching and never silently merges workouts.
async function readLog(tx: Tx, userId: number, filter: {
  date?: string; clientSessionId?: string; marker?: string; kind?: Kind; ids?: number[]; lock?: boolean;
}) {
  const where = (table: typeof runs | typeof lifts | typeof activities) => and(eq(table.userId, userId), or(
    filter.date ? eq(table.date, filter.date) : undefined,
    filter.clientSessionId ? eq(table.clientSessionId, filter.clientSessionId) : undefined,
    filter.marker ? sql`split_part(${table.notes}, chr(10), 1) = ${filter.marker}` : undefined,
    filter.ids ? inArray(table.id, filter.ids) : undefined,
  ));
  const rows: Log[] = [];
  if (!filter.kind || filter.kind === "run") {
    const q = tx.select().from(runs).where(where(runs)).orderBy(runs.id);
    for (const run of await (filter.lock ? q.for("update") : q)) {
      rows.push({ ...run, kind: "run", sport: "run", distanceMiles: Number(run.distanceMiles), label: run.type + " run" });
    }
  }
  if (!filter.kind || filter.kind === "strength") {
    const q = tx.select().from(lifts).where(where(lifts)).orderBy(lifts.id);
    for (const lift of await (filter.lock ? q.for("update") : q)) {
      rows.push({ ...lift, kind: "strength", sport: "strength", label: lift.name || "Strength" });
    }
  }
  if (!filter.kind || filter.kind === "activity") {
    const q = tx.select().from(activities).where(where(activities)).orderBy(activities.id);
    for (const activity of await (filter.lock ? q.for("update") : q)) {
      rows.push({ ...activity, kind: "activity", sport: activity.activityType,
        label: activityLabel(activity.activityType, activity),
        distanceMiles: activity.distanceMiles == null ? null : Number(activity.distanceMiles),
        durationSeconds: activity.durationSeconds ?? activity.durationMinutes * 60 });
    }
  }
  return rows;
}

async function writeWorkout(tx: Tx, userId: number, entry: ImportEntry) {
  if (entry.kind === "run") {
    const { distanceMiles, ...body } = entry.body;
    const [run] = await tx.insert(runs).values({ ...body, userId, typeSource: "import", distanceMiles: String(distanceMiles) })
      .onConflictDoNothing({ target: [runs.userId, runs.clientSessionId] }).returning();
    if (!run) return;
    const session = await autoLinkWorkout(tx, userId, "run", run.id, run.date, "run");
    if (session && run.type === "Other") {
      const [updated] = await tx.update(runs).set({ type: plannedRunType(session), typeSource: "plan" })
        .where(and(eq(runs.userId, userId), eq(runs.id, run.id))).returning();
      return updated;
    }
    return run;
  }
  if (entry.kind === "strength") {
    const { exercises: _empty, ...body } = entry.body;
    const [lift] = await tx.insert(lifts).values({ ...body, userId })
      .onConflictDoNothing({ target: [lifts.userId, lifts.clientSessionId] }).returning();
    return lift;
  }
  const { distanceMiles, ...body } = entry.body;
  const [activity] = await tx.insert(activities)
    .values({ ...body, userId, distanceMiles: distanceMiles == null ? null : String(distanceMiles) })
    .onConflictDoNothing({ target: [activities.userId, activities.clientSessionId] }).returning();
  if (activity) await autoLinkWorkout(tx, userId, "activity", activity.id, activity.date, activity.activityType);
  return activity;
}

async function saveOrReview(tx: Tx, receipt: Receipt, session: DeviceSession, confirmed: boolean) {
  const { userId, provider } = receipt;
  const clientSessionId = await importId(provider, session);
  const row = { ...session, clientSessionId, selected: true };
  const marker = startMarker(provider, row);
  const history = await readLog(tx, userId, { date: session.date, clientSessionId, marker });
  // An earlier file or on-demand import may already exist in any of the three logs.
  const existing = history.find(log => log.clientSessionId === clientSessionId || log.notes?.match(deviceMarker)?.[0] === marker);
  let saved: { id: number; updatedAt: Date } | undefined = existing;
  let kind = existing?.kind;
  let inserted = false;
  if (!existing) {
    const candidate = { ...row, sport: row.sport ?? "", notes: marker, distanceMiles: storedMiles(row) };
    const reason = !canImport(row) ? row.sport === "run" ? "no_distance" : "choose_activity"
      : !confirmed && history.some(other => matchesWorkout(candidate, other)) ? "possible_duplicate" : null;
    if (reason) {
      await tx.update(receipts).set({ state: "review", reason, summary: session }).where(owned(receipt));
      return "review" as const;
    }
    const entry = logEntry(provider, row);
    kind = entry.kind;
    saved = await writeWorkout(tx, userId, entry);
    inserted = !!saved;
    // A file import may have won the unique-index race. Don't alter or relink it.
    if (!saved) [saved] = await readLog(tx, userId, { kind, clientSessionId });
  }
  if (!saved || !kind) throw new Error("Workout could not be confirmed.");
  // lockLog serializes writes per athlete, including reviewed rows created long
  // before they were accepted. Give only new workouts a distinct import time so
  // a later sync of a previously imported file cannot repeat a goal notice.
  const importedAt = inserted ? sql`greatest(date_trunc('milliseconds', clock_timestamp()),
    (select max(imported_at) + interval '1 millisecond' from device_activities where user_id = ${userId}))` : null;
  await tx.update(receipts).set({
    state: "imported", reason: null, summary: null, workoutKind: kind, workoutId: saved.id,
    importedAt, workoutUpdatedAt: saved.updatedAt,
  }).where(owned(receipt));
  return inserted ? "imported" as const : "existing" as const;
}

export async function saveDeviceActivity(tx: Tx, userId: number, provider: DeviceProvider,
  input: DeviceSession, activityKey = input.sourceId ?? recordedStart(input), manual = false) {
  const session = deviceSessionSchema.parse(input);
  await lockLog(tx, userId);
  // Claim the provider key in the same transaction as the log write. Even a
  // deleted log entry keeps this receipt, so it can never be imported again.
  const [receipt] = await tx.insert(receipts).values({
    userId, provider, activityKey, startTime: new Date(session.startTime), state: "review",
  }).onConflictDoNothing().returning();
  if (!receipt) return "existing" as const;
  return saveOrReview(tx, receipt, session, manual);
}

export async function recheckWatchCopies(tx: Tx, userId: number, provider: DeviceProvider, since: Date) {
  const recent = await tx.select().from(receipts).where(and(owner(userId, provider),
    eq(receipts.state, "imported"), eq(receipts.pairResolved, false), gte(receipts.startTime, since))).for("update");
  let count = 0;
  for (const receipt of recent) {
    const { workoutId, workoutKind: kind } = receipt;
    if (!workoutId || !kind) continue;
    const [watch] = await readLog(tx, userId, { kind, ids: [workoutId] });
    if (!watch || !watch.durationSeconds) continue;
    const sameDay = await readLog(tx, userId, { kind, date: watch.date });
    const other = sameDay.find(row => row.id !== workoutId && row.createdAt >= watch.createdAt &&
      !row.notes?.match(deviceMarker) && matchesWorkout(watch, row));
    if (!other) continue;
    // Reconstruct only the small review summary, never editable notes or raw device data.
    const summary = deviceSessionSchema.safeParse({
      startTime: receipt.startTime.toISOString(), date: watch.date, sport: watch.sport,
      sportLabel: watch.label, durationSeconds: watch.durationSeconds,
      distanceMeters: watch.distanceMiles == null ? undefined : watch.distanceMiles * metersPerMile,
      activityDetail: watch.activityDetail, sportType: watch.sportType,
    });
    if (!summary.success) continue;
    await tx.update(receipts).set({
      state: "review", reason: "possible_duplicate", otherId: other.id, summary: summary.data,
    }).where(owned(receipt));
    count++;
  }
  return count;
}

async function readPair(tx: Tx, receipt: Receipt, lock = false) {
  const { userId, workoutId, workoutKind: kind, otherId } = receipt;
  if (!kind || !workoutId || !otherId) return {};
  const pair = await readLog(tx, userId, { kind, ids: [workoutId, otherId], lock });
  return { watch: pair.find(w => w.id === workoutId), other: pair.find(w => w.id === otherId) };
}

const edited = (watch: Log, receipt: Receipt) => watch.updatedAt.getTime() !== receipt.workoutUpdatedAt?.getTime();

export function listDeviceReviews(userId: number, provider: DeviceProvider): Promise<DeviceReview[]> {
  return db.transaction(async tx => {
    const rows = await tx.select().from(receipts).where(and(owner(userId, provider), eq(receipts.state, "review")))
      .orderBy(desc(receipts.startTime));
    const reviews: DeviceReview[] = [];
    for (const row of rows) {
      const { watch, other } = await readPair(tx, row);
      if (row.otherId && (!watch || !other)) continue;
      const pair = watch && other ? { edited: edited(watch, row), otherLabel: other.label } : null;
      reviews.push(deviceReviewSchema.parse({ id: row.id, provider, reason: row.reason, session: row.summary, pair }));
    }
    return reviews;
  });
}

export async function resolveDeviceReview(tx: Tx, userId: number, provider: DeviceProvider, id: number, action: ReviewAction) {
  await lockLog(tx, userId);
  const [row] = await tx.select().from(receipts).where(and(owner(userId, provider),
    eq(receipts.id, id), eq(receipts.state, "review"))).for("update");
  if (!row) return { status: 404, error: "Review item not found." };
  if (action.action === "add" && !row.workoutId) {
    const session = deviceSessionSchema.parse(row.summary);
    const selected = deviceSessionSchema.parse({
      ...session, sport: action.sport, activityDetail: action.activityDetail,
      sportType: action.sportType, sportName: action.sportName, sportSession: action.sportSession,
      distanceMeters: action.distanceMiles == null ? session.distanceMeters : action.distanceMiles * metersPerMile,
    });
    if (!canImport(selected))
      return { status: 400, error: "Choose an activity and enter a valid distance for a run." };
    await saveOrReview(tx, row, selected, true);
    return;
  }

  if (row.workoutId && row.workoutKind && row.otherId) {
    if (action.action !== "keep_both" && action.action !== "remove_watch")
      return { status: 400, error: "Choose whether to keep both workouts." };
    if (action.action === "remove_watch") {
      const { watch, other } = await readPair(tx, row, true);
      if (!watch || !other || watch.sport !== other.sport)
        return { status: 409, error: "The workouts changed. Keep both to close this review." };
      if (edited(watch, row) && !action.editedAcknowledged)
        return { status: 409, error: "The watch workout was edited after import. Review it again before removing it." };
      const kind = row.workoutKind === "strength" ? "lift" : row.workoutKind;
      await moveWatchLink(tx, userId, kind, watch.id, other.id);
      await moveWatchRecording(tx, userId, kind, watch.id, other.id);
      const table = kind === "run" ? runs : kind === "lift" ? lifts : activities;
      await tx.delete(table).where(and(eq(table.id, watch.id), eq(table.userId, userId)));
    }
  } else if (action.action !== "dismiss") {
    return { status: 400, error: "Choose an activity or dismiss this workout." };
  }
  await tx.update(receipts).set({
    state: action.action === "keep_both" ? "imported" : "dismissed",
    pairResolved: !!row.otherId, otherId: null, reason: null, summary: null,
  }).where(owned(row));
  return;
}
