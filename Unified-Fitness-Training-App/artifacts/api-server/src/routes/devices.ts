import { randomBytes } from "node:crypto";
import cookieParser from "cookie-parser";
import { Router, type ErrorRequestHandler } from "express";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, deviceActivitiesTable as receipts, deviceConnectionsTable as connections } from "@workspace/db";
import { detectionSchema, deviceSessionSchema, reviewActionSchema } from "@workspace/devices";
import { localDevelopment, loopbackOrigin, trustedOrigin } from "../lib/origin";
import { connectGarmin, GarminError } from "../lib/garmin";
import { finishConnection, revokeCoros, startConnection, type CorosPending } from "../lib/coros";
import { connectDevice, disconnectDevice, savePreview, syncConnection } from "../lib/device-sync";
import { recordingSchema } from "../lib/recording-schema";
import { loadRecording, recordingStatus, saveRecording } from "../lib/workout-recordings";
import { listDeviceReviews, resolveDeviceReview } from "../lib/device-log";
import { credentialKey, KeyUnavailable } from "../lib/device-credentials";
import { logger } from "../lib/logger";

const router = Router();
const returnPath = "/settings/connected-apps";
const cookie = "uft_devices";
const provider = z.enum(["garmin", "coros"]);
const lifetime = 10 * 60_000;
// Only one-time OAuth handshakes are browser-bound. Never store tokens here.
const pending = new Map<string, {
  userId: number; sessionHash: string; expires: number; auth: CorosPending; used: boolean;
}>();

router.use("/devices", cookieParser(), (req, res, next) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  if (req.method !== "GET" && (!trustedOrigin(req) || !req.is("application/json"))) {
    res.status(403).json({ error: "Connect from the configured app address or use an activity file." });
    return;
  }
  for (const [key, entry] of pending) if (entry.expires <= Date.now()) pending.delete(key);
  next();
});

const recordingPath = "/devices/recordings/:kind/:id";
const target = z.object({
  kind: z.enum(["run", "lift", "activity"]),
  id: z.coerce.number().int().positive().max(2147483647),
});
const missingWorkout = { error: "Workout not found." };

router.get(recordingPath, async (req, res) => {
  const result = await recordingStatus(req.userId, target.parse(req.params));
  if (!result) return void res.status(404).json(missingWorkout);
  res.json(result);
});

router.post(recordingPath + "/load", async (req, res) => {
  const result = await loadRecording(req.userId, target.parse(req.params));
  if (!result) return void res.status(404).json(missingWorkout);
  if ("retryAfter" in result && result.retryAfter) res.set("Retry-After", String(result.retryAfter));
  res.json(result);
});

router.post(recordingPath + "/file", async (req, res) => {
  const workout = target.parse(req.params);
  const { detection, ...payload } = z.object({ detection: detectionSchema.optional() }).passthrough().parse(req.body);
  const data = recordingSchema.parse(payload);
  const result = await db.transaction(tx => saveRecording(tx, req.userId, workout, "file", data, detection));
  if (!result) return void res.status(404).json(missingWorkout);
  res.json(result);
});

router.get("/devices/status", async (req, res) => {
  const after = z.string().regex(/^\d{1,15}$/).transform(Number).pipe(z.number().max(253402300799999))
    .optional().parse(req.query.after);
  const rows = await db.select({ provider: connections.provider, status: connections.status,
    lastAttempt: connections.lastAttempt, lastSuccess: connections.lastSuccess,
    nextAttempt: connections.nextAttempt, errorCode: connections.errorCode,
  }).from(connections).where(eq(connections.userId, req.userId));
  const [stats] = await db.select({
    reviewCount: sql<number>`count(*) filter (where ${receipts.state} = 'review')::int`,
    hasPairs: sql<boolean>`bool_or(${receipts.state} = 'review' and ${receipts.otherId} is not null)`,
    dismissed: sql<number>`count(*) filter (where ${receipts.state} = 'dismissed' and ${receipts.workoutId} is not null)::int`,
    latestImportAt: sql<number>`coalesce(extract(epoch from max(${receipts.importedAt})) * 1000, 0)::bigint`.mapWith(Number),
    // The cursor and its delta come from the same snapshot. An initial status
    // establishes the cursor silently, without replaying historical records.
    imported: sql`coalesce(json_agg(json_build_object(
      'source', case when ${receipts.workoutKind} = 'strength' then 'lift' else ${receipts.workoutKind} end,
      'sourceId', ${receipts.workoutId},
      'importedAt', (extract(epoch from ${receipts.importedAt}) * 1000)::bigint
    ) order by ${receipts.importedAt}) filter (
      where ${receipts.importedAt} > ${after == null ? null : new Date(after).toISOString()}::timestamptz
      and ${receipts.state} <> 'dismissed' and ${receipts.workoutId} is not null
    ), '[]'::json)`,
  }).from(receipts).where(eq(receipts.userId, req.userId));
  // A pair can become stale if one of its workouts is deleted in another tab.
  const items = stats?.hasPairs ? await Promise.all(provider.options.map(p => listDeviceReviews(req.userId, p))) : null;
  const { latestImportAt, dismissed, imported, reviewCount } = stats!;
  res.json({ connections: rows, reviewCount: items ? items.flat().length : reviewCount,
    revision: latestImportAt + "/" + dismissed, latestImportAt, imported });
});

router.get("/devices/:provider/status", async (req, res) => {
  const p = provider.parse(req.params.provider);
  const [row] = await db.select({ status: connections.status }).from(connections)
    .where(and(eq(connections.userId, req.userId), eq(connections.provider, p)));
  res.json({ connected: row?.status === "active" });
});

router.post("/devices/garmin/connect", async (req, res) => {
  const { key } = z.object({ key: z.string().trim().min(1).max(4096) }).parse(req.body);
  await credentialKey();
  await connectDevice(req.userId, "garmin", await connectGarmin(key));
  res.json({ connected: true });
});

router.post("/devices/coros/connect", async (req, res) => {
  const origin = trustedOrigin(req)!;
  if (localDevelopment() && !loopbackOrigin.test(origin)) {
    res.status(403).json({ error: "Connect COROS from localhost on the computer running the app." });
    return;
  }
  await credentialKey();
  if (pending.size >= 100) return void res.sendStatus(429);
  const auth = await startConnection(origin + "/api/devices/coros/callback");
  const id = randomBytes(32).toString("base64url");
  pending.set(id, { userId: req.userId, sessionHash: req.sessionHash, expires: Date.now() + lifetime, auth, used: false });
  res.cookie(cookie, id, {
    path: "/api/devices", httpOnly: true, sameSite: "lax", secure: origin.startsWith("https://"), maxAge: lifetime,
  });
  res.json({ url: auth.url });
});

router.get("/devices/coros/callback", async (req, res) => {
  const key = req.cookies[cookie];
  const flow = pending.get(key);
  const failed = returnPath + "?coros=failed";
  if (!flow || flow.used || req.query.state !== flow.auth.state ||
      !req.sessionHash || flow.sessionHash !== req.sessionHash) return res.redirect(failed);
  flow.used = true;
  try {
    if (req.query.error || typeof req.query.code !== "string" || !req.query.code) return res.redirect(failed);
    const grant = await finishConnection(flow.auth, req.query.code);
    if (pending.get(key) !== flow) {
      await revokeCoros(grant).catch(() => undefined);
      return res.redirect(failed);
    }
    await connectDevice(flow.userId, "coros", grant);
    res.redirect(returnPath + "?coros=connected");
  } catch {
    res.redirect(failed);
  } finally { pending.delete(key); }
});

router.post("/devices/:provider/preview", async (req, res) => {
  const preview = await syncConnection(req.userId, provider.parse(req.params.provider), "preview");
  if (preview.skipped || preview.failed) return void res.status(409).json({ error: "Check your connection and try again." });
  res.json({ activities: preview.activities });
});

router.post("/devices/:provider/import", async (req, res) => {
  const { session } = z.object({ session: deviceSessionSchema }).parse(req.body);
  res.json({ added: await savePreview(req.userId, provider.parse(req.params.provider), session) });
});

router.post("/devices/:provider/sync", async (req, res) => {
  z.object({ foreground: z.boolean().optional() }).strict().parse(req.body);
  const { added, skipped } = await syncConnection(req.userId, provider.parse(req.params.provider));
  res.json({ added, skipped });
});

router.get("/devices/review", async (req, res) => {
  const items = await Promise.all(provider.options.map(p => listDeviceReviews(req.userId, p)));
  res.json({ items: items.flat() });
});

router.post("/devices/review/:id", async (req, res) => {
  const id = z.coerce.number().int().positive().max(2147483647).parse(req.params.id);
  const action = reviewActionSchema.parse(req.body);
  const [row] = await db.select({ provider: receipts.provider }).from(receipts)
    .where(and(eq(receipts.userId, req.userId), eq(receipts.id, id)));
  if (!row) return void res.sendStatus(404);
  const issue = await db.transaction(tx => resolveDeviceReview(tx, req.userId, row.provider, id, action));
  if (issue) return void res.status(issue.status).json({ error: issue.error });
  res.sendStatus(204);
});

router.post("/devices/:provider/disconnect", async (req, res) => {
  const p = provider.parse(req.params.provider);
  if (p === "coros") for (const [key, flow] of pending) if (flow.userId === req.userId) pending.delete(key);
  try {
    await disconnectDevice(req.userId, p);
    res.json({ connected: false });
  } catch {
    const [remaining] = await db.select({ id: connections.userId }).from(connections)
      .where(and(eq(connections.userId, req.userId), eq(connections.provider, p)));
    if (remaining) return void res.sendStatus(503);
    res.json({ connected: false, warning: "Disconnected here. Check your COROS authorizations to revoke any remaining access." });
  }
});

// No raw exceptions, provider bodies, requests, query parameters or secrets in diagnostics.
const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof KeyUnavailable) {
    logger.error(error.message);
    res.status(503).json({ error: "Watch connections need an encryption key on the server." });
  } else if (error instanceof z.ZodError) res.status(400).json({ error: "Check the workout or connection details." });
  else if (error instanceof GarminError) res.status(error.status === 401 ? 409 : error.status).json({ error: "Check your Garmin key and try again." });
  else res.status(502).json({ error: "Watch connection unavailable. Try again." });
};
router.use("/devices", handleError);
export default router;
