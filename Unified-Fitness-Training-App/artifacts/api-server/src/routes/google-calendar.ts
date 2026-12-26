import { randomBytes } from "node:crypto";
import { Router, type ErrorRequestHandler } from "express";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db, calendarConnectionsTable as connections } from "@workspace/db";
import { localDevelopment, loopbackOrigin, trustedOrigin } from "../lib/origin";
import { credentialKey, KeyUnavailable } from "../lib/device-credentials";
import { googleConfigured, GoogleError, startGoogle } from "../lib/google-client";
import { connectGoogle, disconnectGoogle, type CalendarFlow } from "../lib/google-connect";
import { validTimeZone } from "../lib/google-events";
import { calendarStatus, cancelSync, syncCalendar } from "../lib/google-sync";

const router = Router();
const cookie = "uft_google_calendar";
const path = "/api/google-calendar";
const lifetime = 10 * 60_000;
const pending = new Map<string, CalendarFlow>();
const zoneBody = z.object({ timeZone: z.string().refine(validTimeZone) }).strict();
const launchSync = (userId: number) => {
  // Sync records its own error status. Never send raw provider errors to a logger.
  void syncCalendar(userId, true).catch(() => {});
};

router.use((req, res, next) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  if (req.method !== "GET" && (!trustedOrigin(req) || !req.is("application/json")))
    return void res.status(403).json({ error: "Open the app at its configured address." });
  for (const [key, flow] of pending) if (flow.expires <= Date.now()) pending.delete(key);
  next();
});

router.get("/status", async (req, res) => {
  res.json({ ...await calendarStatus(req.userId), configured: googleConfigured(), local: localDevelopment() });
});

router.post("/connect", async (req, res) => {
  const origin = trustedOrigin(req)!;
  if (localDevelopment() && !loopbackOrigin.test(origin))
    return void res.status(403).json({ error: "Open http://localhost:5173 on your Mac to connect Google Calendar. It will then work for this account everywhere." });
  const { timeZone } = zoneBody.parse(req.body);
  if (!googleConfigured()) return void res.status(503).json({ error: "Google Calendar setup required." });
  if (pending.size >= 100) return void res.sendStatus(429);
  await credentialKey();
  const auth = startGoogle(origin);
  const key = randomBytes(32).toString("base64url");
  pending.set(key, {
    auth, timeZone, used: false, expires: Date.now() + lifetime,
    userId: req.userId, sessionHash: req.sessionHash,
  });
  res.cookie(cookie, key, { path, maxAge: lifetime, httpOnly: true, sameSite: "lax", secure: origin.startsWith("https://") });
  res.json({ url: auth.url });
});

router.get("/callback", async (req, res) => {
  const redirect = (outcome: "connected" | "canceled" | "failed" | "disabled") =>
    res.redirect("/settings/connected-apps?google=" + outcome + "#google-calendar");
  const key = req.cookies?.[cookie];
  const flow = pending.get(key);
  if (!flow || flow.used || flow.auth.state !== req.query.state || flow.sessionHash !== req.sessionHash)
    return redirect("failed");
  flow.used = true;
  res.clearCookie(cookie, { path, httpOnly: true, sameSite: "lax", secure: flow.auth.redirectUri.startsWith("https://") });
  try {
    if (req.query.error === "access_denied") return redirect("canceled");
    if (req.query.error || typeof req.query.code !== "string" || !req.query.code) return redirect("failed");
    await connectGoogle(flow, req.query.code, () => pending.get(key) === flow);
    launchSync(flow.userId);
    redirect("connected");
  } catch (error) {
    redirect(error instanceof GoogleError && error.code === "disabled" ? "disabled" : "failed");
  } finally {
    pending.delete(key);
  }
});

router.post("/sync", (req, res) => {
  z.object({}).strict().parse(req.body);
  launchSync(req.userId);
  res.json({ ok: true });
});

router.patch("/time-zone", async (req, res) => {
  const { timeZone } = zoneBody.parse(req.body);
  const [changed] = await db.update(connections).set({ timeZone, leaseId: null, leaseUntil: null })
    .where(and(eq(connections.userId, req.userId), eq(connections.status, "active"), ne(connections.timeZone, timeZone)))
    .returning({ id: connections.userId });
  if (changed) {
    cancelSync(req.userId);
    launchSync(req.userId);
  }
  res.json({ ok: true });
});

router.post("/disconnect", async (req, res) => {
  const { remove } = z.object({ remove: z.boolean() }).strict().parse(req.body);
  for (const [key, flow] of pending) if (flow.userId === req.userId) pending.delete(key);
  res.json({ warning: await disconnectGoogle(req.userId, remove) });
});

const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof z.ZodError) res.status(400).json({ error: "Check your calendar settings." });
  else if (error instanceof KeyUnavailable) res.status(503).json({ error: "Google Calendar needs an encryption key on the server." });
  else res.status(503).json({ error: "Google Calendar is unavailable. Try again." });
};
router.use(handleError);
export default router;
