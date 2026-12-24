import { randomUUID } from "node:crypto";
import { and, eq, isNull, lte, or, sum } from "drizzle-orm";
import { db, deviceActivitiesTable as receipts, deviceConnectionsTable as connections, deviceDownloadsTable as downloads } from "@workspace/db";
import { deviceDistanceUnit, normalizeDeviceSession, recordedStart, storedMiles, type DeviceProvider, type DeviceSession } from "@workspace/devices";
import { activityLabel, formatActivityDistance } from "@workspace/planning";
import { KeyUnavailable, seal, unseal } from "./device-credentials";
import { disconnectProvider, fetchWorkouts, ProviderError, type Credentials } from "./device-providers";
import { recheckWatchCopies, saveDeviceActivity } from "./device-log";
import { logger } from "./logger";

const minute = 60_000;
const day = 1440 * minute;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Mode = "timer" | "sync" | "preview";
const owner = (userId: number, provider: DeviceProvider) =>
  and(eq(connections.userId, userId), eq(connections.provider, provider));

export async function connectDevice(userId: number, provider: DeviceProvider, credentials: Credentials, now = new Date()) {
  const encrypted = await seal(userId, provider, credentials);
  const nextAttempt = new Date(now.getTime() + 15 * minute);
  await db.insert(connections).values({ userId, provider, credentials: encrypted, syncFrom: now, nextAttempt })
    .onConflictDoUpdate({ target: [connections.userId, connections.provider],
      // Renewing an expired credential must keep the original start and last success.
      set: { credentials: encrypted, status: "active", failures: 0, errorCode: null, leaseId: null, leaseUntil: null,
        lastAttempt: null, nextAttempt: now } });
}

export async function disconnectDevice(userId: number, provider: DeviceProvider) {
  const [old] = await db.delete(connections).where(owner(userId, provider)).returning({ data: connections.credentials });
  if (old && provider === "coros") await disconnectProvider(provider, await unseal(userId, provider, old.data));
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

export async function syncConnection(userId: number, provider: DeviceProvider, mode: Mode = "sync",
  fetcher = fetchWorkouts, clock = Date.now) {
  const preview = mode === "preview";
  const now = new Date(clock());
  const result = { added: [] as string[], activities: [] as DeviceSession[], skipped: false, failed: false };
  const leaseId = randomUUID();
  const leaseExpiry = () => new Date(clock() + 3 * minute);
  const account = owner(userId, provider);
  const [record] = await db.update(connections)
    .set({ leaseId, leaseUntil: leaseExpiry(), ...(!preview && { lastAttempt: now }) })
    .where(and(account, eq(connections.status, "active"),
      or(isNull(connections.leaseUntil), lte(connections.leaseUntil, now)),
      mode === "timer" ? lte(connections.nextAttempt, now) :
        or(isNull(connections.errorCode), lte(connections.nextAttempt, now)),
      preview ? undefined : or(isNull(connections.lastAttempt), lte(connections.lastAttempt, new Date(+now - 2 * minute)))))
    .returning();
  if (!record) return { ...result, skipped: true };

  const held = and(account, eq(connections.leaseId, leaseId));
  const release = { leaseId: null, leaseUntil: null };
  // Fencing token prevents stale workers writing after disconnect, replacement or expiry.
  const withLease = <T>(write: (tx: Tx) => Promise<T>) => db.transaction(async tx => {
    const [current] = await tx.update(connections).set({ leaseUntil: leaseExpiry() }).where(held)
      .returning({ id: connections.leaseId });
    if (!current) throw new Error("Lease ended");
    return write(tx);
  });
  const heartbeat = setInterval(() => {
    void db.update(connections).set({ leaseUntil: leaseExpiry() }).where(held).execute().catch(() => {});
  }, minute).unref();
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
    const credentials = await unseal(userId, provider, record.credentials).catch(error => {
      if (error instanceof KeyUnavailable) logger.error(error.message);
      throw new ProviderError("reconnect");
    });
    await fetcher(provider, credentials, {
      since, until: now, manual: preview, seen,
      saveCredentials: async fresh => {
        const encrypted = await seal(userId, provider, fresh);
        await withLease(tx => tx.update(connections).set({ credentials: encrypted }).where(held));
      },
      reserveDownloads: count => withLease(async tx => {
        if (!Number.isInteger(count) || count < 1) return false;
        const mine = eq(downloads.userId, userId);
        await tx.delete(downloads).where(and(mine, lte(downloads.reservedAt, new Date(clock() - day))));
        const [used] = await tx.select({ count: sum(downloads.files) }).from(downloads).where(mine);
        if (Number(used?.count ?? 0) + count > 20) return false;
        await tx.insert(downloads).values({ userId, reservedAt: new Date(clock()), files: count });
        return true;
      }),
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
        if (await seen(key)) return;
        if (preview) {
          if (result.activities.length < 10) result.activities.push(session);
          return;
        }
        try {
          const state = await withLease(tx => saveDeviceActivity(tx, userId, provider, session, key));
          if (state === "imported") result.added.push(label(session));
        } catch {
          // Roll back only the offending workout. Leave the cursor in place for retry.
          incomplete = true;
        }
      },
    });
    if (!preview) await withLease(tx => recheckWatchCopies(tx, userId, provider, new Date(+now - 2 * day)));
    if (incomplete) throw new ProviderError("unavailable");
    await db.update(connections).set({ ...release, failures: 0, errorCode: null,
      ...(!preview && { lastSuccess: now, nextAttempt: new Date(clock() + (15 + Math.random() - 0.5) * minute) }),
    }).where(held);
  } catch (error) {
    const problem = error instanceof ProviderError ? error : new ProviderError("unavailable");
    const wait = problem.retryAfterMs ?? Math.min(360, 15 * 2 ** record.failures) * minute;
    await db.update(connections).set({ ...release, failures: record.failures + 1, errorCode: problem.code,
      status: problem.code === "reconnect" ? "needs_reconnect" : "active",
      nextAttempt: new Date(clock() + wait) }).where(held);
    result.failed = true;
  } finally {
    clearInterval(heartbeat);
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
