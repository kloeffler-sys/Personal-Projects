import { randomUUID } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import {
  db, calendarConnectionsTable as connections, calendarEntriesTable as entries,
  userSessionsTable as sessions, usersTable as users,
} from "@workspace/db";
import { seal, unseal } from "./device-credentials";
import { finishGoogle, GoogleClient, GoogleError, revokeGoogle, type startGoogle } from "./google-client";
import { cancelSync } from "./google-sync";

export interface CalendarFlow {
  userId: number;
  sessionHash: string;
  timeZone: string;
  auth: ReturnType<typeof startGoogle>;
  expires: number;
  used: boolean;
}

const owner = (id: number) => eq(connections.userId, id);
const unlocked = { leaseId: null, leaseUntil: null };

// Keep provider I/O outside transactions. Lock the user briefly at commit so
// even concurrent first connections cannot leave two calendars behind.
export async function connectGoogle(flow: CalendarFlow, code: string, current: () => boolean) {
  const { userId, sessionHash } = flow;
  const tokens = await finishGoogle(flow.auth, code);
  const google = new GoogleClient(tokens, async () => {});
  let created: string | undefined;
  try {
    const [prior] = await db.select().from(connections).where(owner(userId));
    if (!current() || (prior?.status === "disconnected" && prior.leaseUntil && +prior.leaseUntil > Date.now()))
      throw new GoogleError("invalid");
    const keep = prior?.calendarId && await google.getCalendar(prior.calendarId);
    if (!keep) created = await google.createCalendar(flow.timeZone);
    const credentials = await seal(userId, "google", tokens);
    await db.transaction(async tx => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("no key update");
      const [session] = await tx.select({ id: sessions.userId }).from(sessions).where(and(
        eq(sessions.userId, userId), eq(sessions.tokenHash, sessionHash), gt(sessions.expiresAt, new Date()),
      )).for("share");
      const [existing] = await tx.select().from(connections).where(owner(userId)).for("update");
      if (!current() || !session || existing?.calendarId !== prior?.calendarId || existing?.status !== prior?.status)
        throw new GoogleError("invalid");

      const changes = {
        credentials, status: "active" as const, calendarId: created ?? existing!.calendarId,
        timeZone: created ? flow.timeZone : existing!.timeZone,
        ...unlocked, nextAttempt: new Date(), failures: 0, errorCode: null,
        ...(created && { lastSuccess: null, lastChanged: null }),
      };
      if (created) await tx.delete(entries).where(eq(entries.userId, userId));
      await tx.insert(connections).values({ userId, ...changes }).onConflictDoUpdate({
        target: connections.userId, set: changes,
      });
    });
  } catch (error) {
    if (created) await google.deleteCalendar(created).catch(() => {});
    // A disconnect during the OAuth exchange must also cancel this new grant.
    // Never revoke an ordinary failed renewal, which could revoke the old grant.
    if (!current()) await revokeGoogle(tokens).catch(() => {});
    throw error;
  }
}

export async function disconnectGoogle(userId: number, remove: boolean) {
  cancelSync(userId);
  const leaseId = randomUUID();
  const saved = await db.transaction(async tx => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("no key update");
    const [record] = await tx.select().from(connections).where(owner(userId)).for("update");
    if (!record || record.status === "disconnected") return;
    // Fence in-flight syncs and erase credentials before any outside call.
    // A brief lease also prevents reconnecting while revocation is underway.
    await tx.update(connections).set({
      status: "disconnected", credentials: null, errorCode: null, failures: 0,
      leaseId, leaseUntil: new Date(Date.now() + 120_000),
    }).where(owner(userId));
    return record;
  });
  if (!saved) return false;
  let removed = false, warning = false;
  try {
    if (!saved.credentials) return true;
    const tokens = await unseal(userId, "google", saved.credentials);
    if (remove && saved.calendarId) {
      try {
        await new GoogleClient(tokens, async () => {}).deleteCalendar(saved.calendarId);
        removed = true;
      } catch (error) {
        removed = error instanceof GoogleError && error.code === "missing";
        if (!removed) warning = true;
      }
    }
    await revokeGoogle(tokens);
  } catch {
    warning = true;
  } finally {
    // If removal failed, keep the ID for a later reconnect to avoid duplicates.
    await db.transaction(async tx => {
      const [disconnected] = await tx.update(connections)
        .set({ ...unlocked, ...(removed && { calendarId: null, lastChanged: null, lastSuccess: null }) })
        .where(and(owner(userId), eq(connections.leaseId, leaseId))).returning({ id: connections.userId });
      if (removed && disconnected) await tx.delete(entries).where(eq(entries.userId, userId));
    });
  }
  return warning;
}
