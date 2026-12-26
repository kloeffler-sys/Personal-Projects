import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { and, eq, gte, isNull, lte, ne, or } from "drizzle-orm";
import { db, calendarConnectionsTable as connections, calendarEntriesTable as entries } from "@workspace/db";
import { seal, unseal } from "./device-credentials";
import { GoogleClient, googleConfigured, GoogleError } from "./google-client";
import { calendarSchedule } from "./google-events";
import { logger } from "./logger";
import type { Tx } from "./plan-links";

const minute = 60_000;
const maxBackoff = 360 * minute;
const owner = (userId: number) => eq(connections.userId, userId);
const currentEntries = (userId: number, today: string) => and(eq(entries.userId, userId), gte(entries.date, today));
const running = new Map<number, AbortController>();
type Change = Partial<typeof connections.$inferInsert>;
type Planned = Awaited<ReturnType<typeof calendarSchedule>>["events"][number];
type Receipt = typeof entries.$inferSelect;
const key = (item: Planned | Receipt) => item.planId + ":" + item.sessionId;

export function cancelSync(userId: number) {
  running.get(userId)?.abort();
}

// Status never returns credentials, Google IDs, session content or provider responses.
export async function calendarStatus(userId: number, now = new Date()) {
  const [row] = await db.select({
    status: connections.status, timeZone: connections.timeZone, lastSuccess: connections.lastSuccess,
    lastChanged: connections.lastChanged, nextAttempt: connections.nextAttempt,
    errorCode: connections.errorCode, leaseUntil: connections.leaseUntil,
  }).from(connections).where(owner(userId));
  if (!row || row.status === "disconnected") return {
    status: "disconnected", timeZone: row?.timeZone ?? null, lastSuccess: null, lastChanged: null,
    nextAttempt: null, errorCode: null, count: 0, missing: [], syncing: false,
  };
  const { leaseUntil, ...status } = row;
  const { today, events, missing } = await calendarSchedule(userId, row.timeZone, now);
  const sent = await db.select({ planId: entries.planId, sessionId: entries.sessionId })
    .from(entries).where(currentEntries(userId, today));
  const ids = new Set(sent.map(r => r.planId + ":" + r.sessionId));
  return { ...status, missing, count: events.filter(e => ids.has(key(e))).length, syncing: !!leaseUntil && leaseUntil > now };
}

const hasCode = (err: unknown, code: GoogleError["code"]) => err instanceof GoogleError && err.code === code;

async function putEvent(client: GoogleClient, calendar: string, item: Planned, existing: boolean) {
  if (existing) {
    try { return await client.update(calendar, item.event); }
    catch (err) { if (!hasCode(err, "missing")) throw err; }
  }
  try { await client.insert(calendar, item.event); }
  catch (err) {
    // The insert may have succeeded just before a crash. A deleted event
    // in the trash can also retain its ID. PUT explicitly confirms it.
    if (!hasCode(err, "conflict")) throw err;
    await client.update(calendar, item.event);
  }
}

function failure(code: string, failures: number, now: number, retry?: number): Change {
  const delay = Math.min(maxBackoff, retry ?? minute * 2 ** Math.min(failures, 9));
  return {
    status: code === "missing" ? "calendar_missing" : code === "unauthorized" || code === "credentials"
      ? "needs_reconnect" : "active",
    errorCode: code, failures: failures + 1, nextAttempt: new Date(now + delay),
  };
}

// The durable lease serializes timers, manual requests and other processes.
// Recheck it before *each* network call and when committing each receipt.
// No database transaction spans an external request.
export async function syncCalendar(userId: number, manual = false, clock = Date.now,
  gap: () => Promise<void> = () => pause(250)) {
  if (!googleConfigured()) return;
  const now = new Date(clock());
  const leaseId = randomUUID();
  const expiry = () => new Date(clock() + 3 * minute);
  const [row] = await db.update(connections).set({ leaseId, leaseUntil: expiry() }).where(and(
    owner(userId), eq(connections.status, "active"),
    or(isNull(connections.leaseUntil), lte(connections.leaseUntil, now)),
    manual ? or(isNull(connections.errorCode), ne(connections.errorCode, "rate_limit"), lte(connections.nextAttempt, now))
      : lte(connections.nextAttempt, now),
  )).returning();
  if (!row) return;
  const controller = new AbortController();
  running.set(userId, controller);
  const held = and(owner(userId), eq(connections.leaseId, leaseId), eq(connections.status, "active"));
  async function commit(patch: Change, write?: (tx: Tx) => Promise<unknown>) {
    await db.transaction(async tx => {
      const [valid] = await tx.update(connections).set({ ...patch, leaseUntil: expiry() }).where(held)
        .returning({ id: connections.userId });
      if (!valid || controller.signal.aborted) throw new Error("Calendar sync canceled");
      await write?.(tx);
    });
  }
  let first = true;
  const guard = async () => {
    if (!first) await gap();
    first = false;
    await commit({});
  };
  let outcome: Change = {};
  try {
    const calendar = row.calendarId;
    if (!calendar || !row.credentials) throw new GoogleError("unauthorized");
    const schedule = await calendarSchedule(userId, row.timeZone, now);
    const saved = await db.select().from(entries).where(currentEntries(userId, schedule.today));
    const receipts = new Map(saved.map(e => [key(e), e]));
    const wanted = new Map(schedule.events.map(e => [key(e), e]));
    const tokens = await unseal(userId, "google", row.credentials).catch(() => null);
    if (!tokens) {
      outcome = failure("credentials", row.failures, clock());
      return;
    }
    const google = new GoogleClient(tokens, async fresh => {
      await commit({ credentials: await seal(userId, "google", fresh) });
    }, guard, controller.signal);
    let partial = false;
    // Only an event failure warrants asking whether the calendar is gone.
    // A clean comparison doesn't even need a token refresh.
    for (const item of [...schedule.events, ...saved.filter(e => !wanted.has(key(e)))]) {
      const previous = receipts.get(key(item));
      const createOrUpdate = "event" in item;
      if (createOrUpdate && previous?.hash === item.hash) continue;
      try {
        if (createOrUpdate) await putEvent(google, calendar, item, !!previous);
        else await google.remove(calendar, item.eventId);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (hasCode(error, "missing")) {
          if (!await google.getCalendar(calendar)) throw error;
          if (createOrUpdate) { partial = true; continue; }
          // A deleted event on an existing calendar is already gone.
        } else if (hasCode(error, "invalid") || hasCode(error, "conflict")) {
          partial = true;
          continue;
        } else throw error;
      }
      const { planId, sessionId, date, hash } = item;
      await commit({ lastChanged: new Date(clock()) }, tx => {
        if (createOrUpdate) {
          const eventId = item.event.id;
          return tx.insert(entries).values({ userId, planId, sessionId, date, hash, eventId })
            .onConflictDoUpdate({ target: [entries.userId, entries.planId, entries.sessionId], set: { date, hash, eventId } });
        }
        return tx.delete(entries).where(and(eq(entries.userId, userId), eq(entries.planId, planId),
          eq(entries.sessionId, sessionId), gte(entries.date, schedule.today)));
      });
    }
    outcome = partial ? failure("partial", 0, clock()) : {
      lastSuccess: new Date(clock()), errorCode: null, failures: 0, nextAttempt: new Date(clock()),
    };
  } catch (error) {
    const fault = error instanceof GoogleError ? error : new GoogleError("network");
    outcome = failure(fault.code, row.failures, clock(), fault.retryAfterMs);
  } finally {
    if (running.get(userId) === controller) running.delete(userId);
    await db.update(connections).set({ ...outcome, leaseId: null, leaseUntil: null }).where(held);
  }
}

export async function syncDueCalendars() {
  if (!googleConfigured()) return;
  const now = new Date();
  const due = await db.select({ id: connections.userId }).from(connections).where(and(
    eq(connections.status, "active"), lte(connections.nextAttempt, now),
    or(isNull(connections.leaseUntil), lte(connections.leaseUntil, now)),
  ));
  // Bound concurrency across accounts. Each individual calendar is serial.
  await Promise.all(Array.from({ length: Math.min(4, due.length) }, async () => {
    for (let user = due.pop(); user; user = due.pop()) {
      await syncCalendar(user.id).catch(() => logger.warn("Could not save a calendar sync. Will retry."));
    }
  }));
}

export function startCalendarTimer() {
  const tick = () => void syncDueCalendars().catch(() => logger.warn("Calendar sync unavailable. Check the database migration."));
  const timer = setInterval(tick, minute).unref();
  tick();
  return () => { clearInterval(timer); for (const controller of running.values()) controller.abort(); };
}
