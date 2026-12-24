import { randomUUID } from "node:crypto";
import { and, eq, isNull, lte, ne, or, sum } from "drizzle-orm";
import { db, deviceConnectionsTable as connections, deviceDownloadsTable as downloads } from "@workspace/db";
import type { DeviceProvider } from "@workspace/devices";
import { KeyUnavailable, seal, unseal } from "./device-credentials";
import { ProviderError, type Credentials } from "./device-providers";
import { logger } from "./logger";
import type { Tx } from "./plan-links";

const minute = 60_000;
const day = 1440 * minute;
export type SyncMode = "timer" | "sync" | "preview";

export const connectionOwner = (userId: number, provider: DeviceProvider) =>
  and(eq(connections.userId, userId), eq(connections.provider, provider));

// Both sync and individual downloads must own the same database lease before
// reading credentials. Only an actual sync advances the summary schedule.
export async function acquireDeviceLease(userId: number, provider: DeviceProvider,
  mode: SyncMode | "recording" | "disconnect", clock: () => number) {
  const now = new Date(clock());
  const leaseId = randomUUID();
  const leaseExpiry = () => new Date(clock() + 3 * minute);
  const account = connectionOwner(userId, provider);
  const sync = mode === "timer" || mode === "sync";
  const due = mode === "disconnect" ? undefined : and(
    eq(connections.status, "active"),
    or(isNull(connections.recordingRetryAt), lte(connections.recordingRetryAt, now)),
    mode === "timer" ? lte(connections.nextAttempt, now) :
      or(isNull(connections.errorCode), lte(connections.nextAttempt, now),
        mode === "recording" ? ne(connections.errorCode, "rate_limit") : undefined),
    sync ? or(isNull(connections.lastAttempt), lte(connections.lastAttempt, new Date(+now - 2 * minute))) : undefined,
  );
  const [record] = await db.update(connections)
    .set({ leaseId, leaseUntil: leaseExpiry(), ...(sync && { lastAttempt: now }) })
    .where(and(account, due, or(isNull(connections.leaseUntil), lte(connections.leaseUntil, now))))
    .returning();
  if (!record) return;

  const held = and(account, eq(connections.leaseId, leaseId));
  // Fence writes after disconnect, replacement or transfer to another worker.
  const withLease = <T>(write: (tx: Tx) => Promise<T>) => db.transaction(async tx => {
    const [current] = await tx.update(connections).set({ leaseUntil: leaseExpiry() }).where(held)
      .returning({ id: connections.leaseId });
    if (!current) throw new Error("Lease ended");
    return write(tx);
  });
  const heartbeat = setInterval(() => {
    void db.update(connections).set({ leaseUntil: leaseExpiry() }).where(held).execute().catch(() => {});
  }, minute).unref();

  const credentials = () => unseal(userId, provider, record.credentials).catch(error => {
    if (error instanceof KeyUnavailable) logger.error(error.message);
    throw new ProviderError("reconnect");
  });
  const saveCredentials = async (fresh: Credentials) => {
    const encrypted = await seal(userId, provider, fresh);
    await withLease(tx => tx.update(connections).set({ credentials: encrypted }).where(held));
  };
  const reserveDownloads = (count: number) => withLease(async tx => {
    if (!Number.isInteger(count) || count < 1) return false;
    const mine = eq(downloads.userId, userId);
    await tx.delete(downloads).where(and(mine, lte(downloads.reservedAt, new Date(clock() - day))));
    const [used] = await tx.select({ count: sum(downloads.files) }).from(downloads).where(mine);
    if (Number(used?.count ?? 0) + count > (sync ? 20 : 40)) return false;
    await tx.insert(downloads).values({ userId, reservedAt: new Date(clock()), files: count });
    return true;
  });
  const release = async (patch: Partial<typeof connections.$inferInsert> = {}) => {
    clearInterval(heartbeat);
    if (mode === "disconnect") await db.delete(connections).where(held);
    else await db.update(connections).set({ ...patch, leaseId: null, leaseUntil: null }).where(held);
  };
  return { now, record, held, withLease, credentials, saveCredentials, reserveDownloads, release };
}
