import { and, desc, eq, exists, gte, lt, lte, ne, notExists, or, sql } from "drizzle-orm";
import {
  db, deviceActivitiesTable as receipts, deviceConnectionsTable as connections,
  runsTable as runs, liftSessionsTable as lifts, trainingActivitiesTable as activities,
  workoutRecordingsTable as recordings, trainingProfileTable as profiles,
} from "@workspace/db";
import { deviceMarker, recordedStart, transientDetection, type DeviceProvider, type WorkoutRecording } from "@workspace/devices";
import type { WorkoutKind } from "@workspace/planning";
import { acquireDeviceLease, connectionOwner } from "./device-lease";
import { fetchRecording, ProviderError } from "./device-providers";
import type { Tx } from "./plan-links";
import { analyzeRecording, currentDetection, savedSeries, type Analysis, type DetectionInput } from "./workout-detection";
import { recordingSchema } from "./recording-schema";

type Target = { kind: WorkoutKind; id: number };
type Saved = typeof recordings.$inferSelect;
type Receipt = typeof receipts.$inferSelect;
type Watch = { provider: DeviceProvider; startTime: Date; key?: string };
type Ready = Analysis & { status: "ready"; recording: WorkoutRecording; provider: Saved["source"] };
type Status = Ready | {
  status: "none" | "can_load" | "not_from_watch" | "not_connected" | "needs_reconnect" | "busy" | "limit" | "error";
  provider?: DeviceProvider;
  retryAfter?: number;
};
const tables = { run: runs, lift: lifts, activity: activities };
const columns = { run: "runId", lift: "liftSessionId", activity: "trainingActivityId" } as const;
const receiptKind = (kind: WorkoutKind) => kind === "lift" ? "strength" : kind;
const workoutKind = (kind: NonNullable<Receipt["workoutKind"]>): WorkoutKind => kind === "strength" ? "lift" : kind;
const byTarget = (userId: number, { kind, id }: Target) =>
  and(eq(recordings.userId, userId), eq(recordings[columns[kind]], id));

async function cached(store: typeof db | Tx, target: Target, row: Saved,
  context?: { sport: string; max: number | null }): Promise<Status> {
  const { source } = row;
  if (row.state === "none") return { status: "none", provider: source === "file" ? undefined : source };
  const recording = savedSeries(row);
  const previous = context && currentDetection(row.detection, row.detectionVersion, context.sport);
  const analysis = previous && previous.maxHeartRate === context?.max
    ? { detection: previous } : await analyzeRecording(store, row.userId, target, recording);
  return { status: "ready", provider: source, recording, ...analysis };
}

function watchFromReceipt(row: Pick<Receipt, "startTime" | "activityKey" | "provider">): Watch {
  const { startTime, provider, activityKey } = row;
  const key = activityKey === recordedStart({ startTime: startTime.toISOString() }) ? undefined : activityKey;
  return { provider, startTime, key };
}

// Never use the athlete's editable log date or distance for the provider match.
async function lookup(userId: number, target: Target): Promise<Status | Watch | undefined> {
  const table = tables[target.kind];
  const [row] = await db.select({
    notes: table.notes, saved: recordings, max: profiles.maxHeartRate,
    ...(target.kind === "run" ? { stravaId: runs.stravaId } : {}),
    ...(target.kind === "activity" ? { sport: activities.activityType } : {}),
  }).from(table)
    .leftJoin(profiles, eq(profiles.userId, table.userId))
    .leftJoin(recordings, and(eq(recordings.userId, table.userId), eq(recordings[columns[target.kind]], table.id)))
    .where(and(eq(table.userId, userId), eq(table.id, target.id)));
  if (!row) return;
  if (row.saved) return cached(db, target, row.saved, { sport: row.sport ?? target.kind, max: row.max });
  // A Strava activity title is arbitrary text, even when it looks like a marker.
  if (row.stravaId != null) return { status: "not_from_watch" };
  const [receipt] = await db.select({
    startTime: receipts.startTime, activityKey: receipts.activityKey, provider: receipts.provider,
  }).from(receipts).where(and(eq(receipts.userId, userId), ne(receipts.state, "dismissed"),
    eq(receipts.workoutKind, receiptKind(target.kind)), eq(receipts.workoutId, target.id)))
    .orderBy(desc(receipts.id)).limit(1);
  if (receipt) return watchFromReceipt(receipt);
  const marker = row.notes?.match(deviceMarker);
  if (marker && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(marker[2])) {
    const startTime = new Date(marker[2]);
    if (Number.isFinite(+startTime)) return { provider: marker[1] === "Garmin" ? "garmin" : "coros", startTime };
  }
  return { status: "not_from_watch" };
}

async function availability(userId: number, provider: DeviceProvider, blockedAt?: number): Promise<Status> {
  const [connection] = await db.select({
    status: connections.status, retry: connections.recordingRetryAt, error: connections.errorCode, next: connections.nextAttempt,
  }).from(connections).where(connectionOwner(userId, provider));
  if (!connection) return { status: "not_connected", provider };
  if (connection.status !== "active") return { status: "needs_reconnect", provider };
  if (blockedAt === undefined) return { status: "can_load", provider };
  const until = Math.max(Number(connection.retry), connection.error === "rate_limit" ? +connection.next : 0);
  if (until > blockedAt) return { status: "error", provider, retryAfter: Math.ceil((until - blockedAt) / 1000) };
  return { status: "busy", provider, retryAfter: 2 };
}

export async function recordingStatus(userId: number, target: Target) {
  const result = await lookup(userId, target);
  return result && "startTime" in result ? availability(userId, result.provider) : result;
}

// Recheck ownership after network IO. Serialize writers on the workout itself,
// including a file upload racing a provider download or a duplicate review.
export async function saveRecording(tx: Tx, userId: number, target: Target, source: Saved["source"],
  recording: WorkoutRecording | null, full?: DetectionInput): Promise<Status | undefined> {
  const table = tables[target.kind];
  const [owned] = await tx.select({ id: table.id }).from(table)
    .where(and(eq(table.userId, userId), eq(table.id, target.id))).for("update");
  if (!owned) return;
  const [existing] = await tx.select().from(recordings).where(byTarget(userId, target));
  if (existing?.state === "ready" || (existing && !recording)) return cached(tx, target, existing);
  const data = recording ? { state: "ready" as const, source, ...recording }
    : { state: "none" as const, source, version: 1 };
  if (existing) await tx.update(recordings).set(data).where(byTarget(userId, target));
  else await tx.insert(recordings).values({ ...data, userId, [columns[target.kind]]: target.id });
  return recording ? { status: "ready", provider: source, recording,
    ...await analyzeRecording(tx, userId, target, recording, full) }
    : { status: "none", provider: source === "file" ? undefined : source };
}

// Both workouts are already owned and locked by the review transaction.
export async function moveWatchRecording(tx: Tx, userId: number, kind: WorkoutKind, watch: number, keep: number) {
  const from = byTarget(userId, { kind, id: watch });
  const to = byTarget(userId, { kind, id: keep });
  const [ready] = await tx.select({ id: recordings.id }).from(recordings).where(and(from, eq(recordings.state, "ready")));
  if (!ready) return;
  const [existing] = await tx.select({ state: recordings.state }).from(recordings).where(to);
  if (existing?.state === "ready") return;
  if (existing) await tx.delete(recordings).where(to);
  await tx.update(recordings).set({ [columns[kind]]: keep }).where(from);
}

// A compact COROS day may include both new workouts and ones already in the log.
export async function saveSyncedRecording(tx: Tx, userId: number, key: string, input: WorkoutRecording) {
  const full = transientDetection(input);
  const parsed = recordingSchema.safeParse(input);
  if (!parsed.success) return;
  const [receipt] = await tx.select({ id: receipts.workoutId, kind: receipts.workoutKind }).from(receipts)
    .where(and(eq(receipts.userId, userId), eq(receipts.provider, "coros"),
      eq(receipts.activityKey, key), ne(receipts.state, "dismissed")));
  if (receipt?.id && receipt.kind) {
    await saveRecording(tx, userId, { kind: workoutKind(receipt.kind), id: receipt.id }, "coros", parsed.data, full);
  }
}

export async function loadRecording(userId: number, target: Target, fetcher = fetchRecording, clock = Date.now,
  automatic?: Pick<Receipt, "id" | "activityKey" | "startTime" | "provider">): Promise<Status | undefined> {
  const watch = automatic ? watchFromReceipt(automatic) : await lookup(userId, target);
  if (!watch || "status" in watch) return watch;
  const { provider } = watch;
  const lease = await acquireDeviceLease(userId, provider, "recording", clock);
  if (!lease) return availability(userId, provider, clock());
  const patch: Partial<typeof connections.$inferInsert> = {};
  try {
    // A previous page request may have finished just before we acquired the lease.
    const current = await lookup(userId, target);
    if (!current || "status" in current) return current;
    if (current.provider !== provider && !automatic) return { status: "busy", provider, retryAfter: 1 };
    const raw = await fetcher(provider, await lease.credentials(), {
      key: watch.key, startTime: watch.startTime,
      saveCredentials: lease.saveCredentials, reserveDownloads: lease.reserveDownloads,
    });
    const full = raw ? transientDetection(raw) : undefined;
    const recording = raw === null ? null : recordingSchema.parse(raw);
    return await lease.withLease(tx => saveRecording(tx, userId, target, provider, recording, full));
  } catch (error) {
    if (automatic) {
      await lease.withLease(tx => tx.update(receipts).set({ recordingFailures: sql`${receipts.recordingFailures} + 1` })
        .where(and(eq(receipts.userId, userId), eq(receipts.id, automatic.id))));
    }
    if (error instanceof ProviderError) {
      if (error.code === "reconnect") {
        patch.status = "needs_reconnect";
        return { status: "needs_reconnect", provider };
      }
      if (error.code === "quota") return { status: "limit", provider };
      if (error.code === "rate_limit") {
        const wait = error.retryAfterMs ?? 60_000;
        patch.recordingRetryAt = new Date(clock() + wait);
        return { status: "error", provider, retryAfter: Math.ceil(wait / 1000) };
      }
    }
    return { status: "error", provider };
  } finally {
    await lease.release(patch);
  }
}

// Exclude deleted workouts and both kinds of cached results before the limit.
// A deleted workout retains its device receipt to prevent duplicate imports.
function pending(kind: WorkoutKind) {
  const table = tables[kind];
  return and(eq(receipts.workoutKind, receiptKind(kind)),
    exists(db.select({ id: table.id }).from(table)
      .where(and(eq(table.userId, receipts.userId), eq(table.id, receipts.workoutId)))),
    notExists(db.select({ id: recordings.id }).from(recordings)
      .where(and(eq(recordings.userId, receipts.userId), eq(recordings[columns[kind]], receipts.workoutId)))));
}

export async function loadRecentGarmin(userId: number, clock = Date.now, fetcher = fetchRecording) {
  const now = clock();
  const rows = await db.select({
    id: receipts.id, provider: receipts.provider, startTime: receipts.startTime, activityKey: receipts.activityKey,
    kind: receipts.workoutKind, workoutId: receipts.workoutId,
  }).from(receipts).where(and(eq(receipts.userId, userId), eq(receipts.provider, "garmin"),
    ne(receipts.state, "dismissed"), lt(receipts.recordingFailures, 3), lte(receipts.startTime, new Date(now)),
    gte(receipts.startTime, new Date(now - 7 * 86400_000)), or(pending("run"), pending("activity"), pending("lift"))))
    .orderBy(desc(receipts.startTime), desc(receipts.id)).limit(5);
  for (const row of rows) {
    if (!row.workoutId || !row.kind) continue;
    const target = { kind: workoutKind(row.kind), id: row.workoutId };
    const result = await loadRecording(userId, target, fetcher, clock, row);
    if (result && result.status !== "ready" && (result.retryAfter || result.status === "needs_reconnect" || result.status === "not_connected")) break;
  }
}
