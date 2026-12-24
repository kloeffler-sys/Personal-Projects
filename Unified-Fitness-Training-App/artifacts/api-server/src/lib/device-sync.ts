import { and, eq, lte } from "drizzle-orm";
import { db, deviceActivitiesTable as receipts, deviceConnectionsTable as connections } from "@workspace/db";
import { deviceDistanceUnit, normalizeDeviceSession, recordedStart, storedMiles, type DeviceProvider, type DeviceSession } from "@workspace/devices";
import { activityLabel, formatActivityDistance } from "@workspace/planning";
import { seal } from "./device-credentials";
import { disconnectProvider, fetchWorkouts, ProviderError, type Credentials } from "./device-providers";
import { recheckWatchCopies, saveDeviceActivity } from "./device-log";
import { acquireDeviceLease, connectionOwner as owner, type SyncMode } from "./device-lease";
import { loadRecentGarmin, saveSyncedRecording } from "./workout-recordings";
import { logger } from "./logger";

const minute = 60_000;
const day = 1440 * minute;

export async function connectDevice(userId: number, provider: DeviceProvider, credentials: Credentials, now = new Date()) {
  const encrypted = await seal(userId, provider, credentials);
  const nextAttempt = new Date(now.getTime() + 15 * minute);
  await db.insert(connections).values({ userId, provider, credentials: encrypted, syncFrom: now, nextAttempt })
    .onConflictDoUpdate({ target: [connections.userId, connections.provider],
      // Renewing an expired credential must keep the original start and last success.
      set: { credentials: encrypted, status: "active", failures: 0, errorCode: null, recordingRetryAt: null, leaseId: null, leaseUntil: null,
        lastAttempt: null, nextAttempt: now } });
}

export async function disconnectDevice(userId: number, provider: DeviceProvider) {
  if (provider === "garmin") {
    await db.delete(connections).where(owner(userId, provider));
    return;
  }
  const lease = await acquireDeviceLease(userId, provider, "disconnect", Date.now);
  if (!lease) {
    // A worker may be rotating the token. Fence it locally without using its
    // credentials concurrently. The route warns that remote access may remain.
    const [old] = await db.delete(connections).where(owner(userId, provider)).returning({ id: connections.userId });
    if (old) throw new Error("COROS revocation could not be confirmed.");
    return;
  }
  try {
    await disconnectProvider(provider, await lease.credentials());
  } finally {
    await lease.release();
  }
}

function label(session: DeviceSession) {
  const miles = storedMiles(session);
  const name = activityLabel(session.sport!, session);
  return (miles ? formatActivityDistance(miles, session.sport!, session.activityDetail, undefined, deviceDistanceUnit(session)) + " " : "") +
    (session.sport === "run" ? "run" : name);
}

export async function savePreview(userId: number, provider: DeviceProvider, session: DeviceSession) {
  return db.transaction(async tx => {
    const [account] = await tx.select({ status: connections.status }).from(connections)
      .where(owner(userId, provider)).for("update");
    if (account?.status !== "active") return false;
    return await saveDeviceActivity(tx, userId, provider, session, session.sourceId ?? recordedStart(session), true) === "imported";
  });
}

export async function syncConnection(userId: number, provider: DeviceProvider, mode: SyncMode = "sync",
  fetcher = fetchWorkouts, clock = Date.now, afterSync = fetcher === fetchWorkouts ? loadRecentGarmin : undefined) {
  const preview = mode === "preview";
  const result = { added: [] as string[], activities: [] as DeviceSession[], skipped: false, failed: false };
  const lease = await acquireDeviceLease(userId, provider, mode, clock);
  if (!lease) return { ...result, skipped: true };
  const { now, record, withLease, held } = lease;
  const patch: Partial<typeof connections.$inferInsert> = {};
  const since = new Date(preview ? +now - 7 * day
    : Math.max(+record.syncFrom, +now - 30 * day, +(record.lastSuccess ?? record.syncFrom) - 2 * day));
  const signatures = { ...record.daySignatures };
  async function seen(key: string) {
    const [row] = await db.select({ id: receipts.id }).from(receipts).where(and(eq(receipts.userId, userId),
      eq(receipts.provider, provider), eq(receipts.activityKey, key)));
    return !!row;
  }
  let incomplete = false;
  try {
    await fetcher(provider, await lease.credentials(), {
      since, until: now, manual: preview, seen,
      saveCredentials: lease.saveCredentials, reserveDownloads: lease.reserveDownloads,
      daySeen: async (date, signature) => signatures[date] === signature,
      markDaySeen: async (date, signature) => {
        if (incomplete) return;
        signatures[date] = signature;
        const recent = Object.fromEntries(Object.entries(signatures).sort(([a], [b]) => b.localeCompare(a)).slice(0, 35));
        await withLease(tx => tx.update(connections).set({ daySignatures: recent }).where(held));
      },
      onWorkout: async raw => {
        let session: DeviceSession;
        try { session = normalizeDeviceSession(raw); }
        catch { incomplete = true; return; }
        const time = Date.parse(session.startTime);
        if (!preview && (time < +since || time > +now)) return;
        const key = session.sourceId ?? recordedStart(session);
        const known = await seen(key);
        if (preview) {
          if (!known && result.activities.length < 10) result.activities.push(session);
          return;
        }
        const recording = provider === "coros" ? raw.recording : undefined;
        if (known && !recording) return;
        try {
          const state = await withLease(async tx => {
            const saved = known ? "existing" : await saveDeviceActivity(tx, userId, provider, session, key);
            if (recording) await saveSyncedRecording(tx, userId, key, recording);
            return saved;
          });
          if (state === "imported") result.added.push(label(session));
        } catch {
          // Roll back only the offending workout. Leave the cursor in place for retry.
          incomplete = true;
        }
      },
    });
    if (!preview) await withLease(tx => recheckWatchCopies(tx, userId, provider, new Date(+now - 2 * day)));
    if (incomplete) throw new ProviderError("unavailable");
    Object.assign(patch, { failures: 0, errorCode: null,
      ...(!preview && { lastSuccess: now, nextAttempt: new Date(clock() + (15 + Math.random() - 0.5) * minute) }),
    });
  } catch (error) {
    const problem = error instanceof ProviderError ? error : new ProviderError("unavailable");
    const wait = problem.retryAfterMs ?? Math.min(360, 15 * 2 ** record.failures) * minute;
    Object.assign(patch, { failures: record.failures + 1, errorCode: problem.code,
      status: problem.code === "reconnect" ? "needs_reconnect" : "active",
      nextAttempt: new Date(clock() + wait) });
    result.failed = true;
  } finally {
    await lease.release(patch);
  }

  // Summary success and the next sync time are durable before any download.
  // Each background request reacquires the lease so a page may go first.
  if (!preview && !result.failed && provider === "garmin" && afterSync) {
    void afterSync(userId, clock).catch(() => logger.warn("Could not load recent watch recordings."));
  }
  return result;
}

export async function syncDue(fetcher = fetchWorkouts, clock = Date.now) {
  const due = await db.select({ userId: connections.userId, provider: connections.provider }).from(connections)
    .where(and(eq(connections.status, "active"), lte(connections.nextAttempt, new Date(clock()))));
  await Promise.all(due.map(async ({ userId, provider }) => {
    try { await syncConnection(userId, provider, "timer", fetcher, clock); }
    catch { logger.warn("Unable to check a watch connection. Will retry."); }
  }));
}

export function startDeviceTimer() {
  const tick = () => void syncDue().catch(() => logger.warn("Watch sync unavailable. Check the database and device migration."));
  const timer = setInterval(tick, minute).unref();
  tick();
  return () => clearInterval(timer);
}
