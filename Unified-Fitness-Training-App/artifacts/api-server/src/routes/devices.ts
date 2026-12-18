import { localDevelopment, loopbackOrigin, trustedOrigin } from "../lib/origin";
import { randomBytes } from "node:crypto";
import cookieParser from "cookie-parser";
import { Router, type Request, type Response } from "express";
import { connectGarmin, GarminError, previewGarmin, type GarminConnection } from "../lib/garmin";
import { finishConnection, previewCoros, revokeCoros, startConnection, type CorosConnection, type CorosPending } from "../lib/coros";

const router = Router();
const returnPath = "/settings/connected-apps";
const cookie = "uft_devices";
const lifetime = 24 * 60 * 60 * 1000;
type DeviceSession = {
  userId: number;
  sessionHash: string;
  expires: number;
  garmin?: GarminConnection;
  coros?: CorosConnection;
  pending?: { auth: CorosPending; expires: number };
  exchanging?: CorosPending;
};

// Tokens stay in this process, never in settings,
// persistent storage, URLs or browser-readable cookies. Restarting clears them.
const sessions = new Map<string, DeviceSession>();
function purge() {
  const now = Date.now();
  for (const [key, session] of sessions) {
    if (session.pending && session.pending.expires <= now) delete session.pending;
    if (session.garmin && session.garmin.expiresAt <= now) delete session.garmin;
    if (session.expires <= now || !(session.pending || session.exchanging || session.garmin || session.coros)) sessions.delete(key);
  }
}
setInterval(purge, 60_000).unref();

function lookup(req: Request) {
  const session = sessions.get(req.cookies[cookie]);
  return session && session.userId === req.userId && session.sessionHash === req.sessionHash ? session : undefined;
}

function sessionFor(req: Request, res: Response, origin: string) {
  const current = lookup(req);
  if (current) return current;
  const id = randomBytes(32).toString("base64url");
  const session: DeviceSession = { userId: req.userId, sessionHash: req.sessionHash, expires: Date.now() + lifetime };
  if (sessions.size >= 100) throw new Error("Connection limit reached");
  sessions.set(id, session);
  res.cookie(cookie, id, {
    path: "/api/devices", httpOnly: true, sameSite: "lax", secure: origin.startsWith("https://"), maxAge: lifetime,
  });
  return session;
}

router.use("/devices", cookieParser(), (req, res, next) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  if (req.method !== "GET" && (!trustedOrigin(req) || !req.is("application/json"))) {
    res.status(403).json({ error: "Connect from the configured app address or use an activity file." });
    return;
  }
  purge();
  next();
});

router.get("/devices/:provider/status", (req, res) => {
  const session = lookup(req);
  const connected = req.params.provider === "garmin" ? !!session?.garmin : req.params.provider === "coros" && !!session?.coros;
  res.json({ connected });
});

router.post("/devices/garmin/connect", async (req, res) => {
  try {
    const connection = await connectGarmin(typeof req.body?.key === "string" ? req.body.key : "");
    sessionFor(req, res, trustedOrigin(req)!).garmin = connection;
    res.json({ connected: true });
  } catch (error) {
    if (error instanceof GarminError) res.status(error.status === 401 ? 409 : error.status).json({ error: error.message });
    else res.status(502).json({ error: "Couldn’t connect to Garmin. Try again." });
  }
});

router.post("/devices/coros/connect", async (req, res) => {
  try {
    const origin = trustedOrigin(req)!;
    if (localDevelopment() && !loopbackOrigin.test(origin)) {
      res.status(403).json({ error: "Connect COROS from localhost on the computer running the app." });
      return;
    }
    const auth = await startConnection(origin + "/api/devices/coros/callback");
    const session = sessionFor(req, res, origin);
    delete session.exchanging;
    session.pending = { auth, expires: Date.now() + 10 * 60_000 };
    res.json({ url: auth.url });
  } catch {
    res.status(502).json({ error: "Couldn’t start COROS authorization. Try again or import an activity file." });
  }
});

router.get("/devices/coros/callback", async (req, res) => {
  const session = sessions.get(req.cookies[cookie]);
  const pending = session?.pending;
  const failed = returnPath + "?coros=failed";
  if (!session || !pending || req.query.state !== pending.auth.state ||
      !req.sessionHash || session.sessionHash !== req.sessionHash) return res.redirect(failed);
  req.userId = session.userId;
  delete session.pending;
  if (req.query.error || typeof req.query.code !== "string" || !req.query.code) return res.redirect(failed);
  session.exchanging = pending.auth;
  try {
    const connection = await finishConnection(pending.auth, req.query.code);
    if (session.exchanging !== pending.auth || sessions.get(req.cookies[cookie]) !== session) {
      await revokeCoros(connection).catch(() => undefined);
      return res.redirect(failed);
    }
    session.coros = connection;
    res.redirect(returnPath + "?coros=connected");
  } catch {
    res.redirect(failed);
  } finally {
    if (session.exchanging === pending.auth) delete session.exchanging;
  }
});

router.post("/devices/:provider/preview", async (req, res) => {
  const session = lookup(req);
  try {
    if (req.params.provider === "garmin" && session?.garmin) res.json({ activities: await previewGarmin(session.garmin) });
    else if (req.params.provider === "coros" && session?.coros) res.json({ activities: await previewCoros(session.coros) });
    else res.status(409).json({ error: "Connect your account again to see recent activities." });
  } catch (error) {
    if (error instanceof GarminError) {
      if (session && error.status === 401) delete session.garmin;
      res.status(error.status === 401 ? 409 : error.status).json({ error: error.message });
    } else res.status(502).json({ error: "Couldn’t read COROS activities. Try reconnecting or import a file." });
  }
});

router.post("/devices/:provider/disconnect", async (req, res) => {
  const session = lookup(req);
  if (session && req.params.provider === "garmin") delete session.garmin;
  if (session && req.params.provider === "coros") {
    const connection = session.coros;
    delete session.pending;
    delete session.exchanging;
    delete session.coros;
    if (connection) {
      try { await revokeCoros(connection); }
      catch {
        res.json({ connected: false, warning: "Disconnected here. Check your COROS authorizations to revoke any remaining access." });
        return;
      }
    }
  }
  res.json({ connected: false });
});

export default router;
