import { randomUUID } from "node:crypto";
import cookieParser from "cookie-parser";
import { Router, type IRouter } from "express";
import { db, runsTable, stravaTokensTable } from "@workspace/db";
import { and, eq, inArray } from "drizzle-orm";
import {
  getStoredToken,
  refreshTokenIfNeeded,
  fetchStravaActivities,
  isRunActivity,
  metersToMiles,
  metersToFeet,
  getCallbackUrl,
} from "../lib/strava-client";
import { mapStravaType } from "../lib/strava-run";

const router: IRouter = Router();

const stateCookie = "uft_strava_state";
const callbackPath = "/api/strava/callback";
const grants = new Map<string, { userId: number; sessionHash: string; expires: number }>();
setInterval(() => {
  for (const [id, grant] of grants) if (grant.expires <= Date.now()) grants.delete(id);
}, 60_000).unref();

function settingsUrl(status: "connected" | "denied" | "misconfigured" | "error"): string {
  // A relative Location keeps the browser on the same preview host and port.
  const base = process.env["BASE_PATH"]?.replace(/^\/+|\/+$/g, "") ?? "";
  const prefix = base && /^[a-zA-Z0-9_/-]+$/.test(base) ? `/${base}` : "";
  return `${prefix}/settings/connected-apps?strava=${status}`;
}

function credentials() {
  const clientId = process.env["STRAVA_CLIENT_ID"]?.trim();
  const clientSecret = process.env["STRAVA_CLIENT_SECRET"]?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

router.get("/strava/status", async (req, res): Promise<void> => {
  const token = await getStoredToken(req.userId);
  res.set("Cache-Control", "no-store").json({
    configured: Boolean(credentials() && getCallbackUrl(req.get("host"))),
    connected: Boolean(token),
    athleteName: token?.athleteName ?? null,
  });
});

router.get("/strava/auth", (req, res): void => {
  const auth = credentials();
  const callback = getCallbackUrl(req.get("host"));
  if (!auth || !callback) {
    res.redirect(settingsUrl("misconfigured"));
    return;
  }
  const state = randomUUID();
  if (grants.size >= 1000) { res.redirect(settingsUrl("error")); return; }
  grants.set(state, { userId: req.userId, sessionHash: req.sessionHash, expires: Date.now() + 600_000 });
  res.cookie(stateCookie, state, {
    path: callbackPath, sameSite: "lax", httpOnly: true, secure: callback.startsWith("https:"), maxAge: 10 * 60_000,
  });
  const params = new URLSearchParams({
    client_id: auth.clientId,
    redirect_uri: callback,
    state,
    response_type: "code",
    approval_prompt: "auto",
    scope: "activity:read_all",
  });
  res.redirect(`https://www.strava.com/oauth/authorize?${params.toString()}`);
});

// GET /strava/callback — exchange code for tokens, persist, redirect to frontend
router.get("/strava/callback", cookieParser(), async (req, res): Promise<void> => {
  const { code, error, state } = req.query;
  const expectedState = req.cookies[stateCookie];
  res.clearCookie(stateCookie, { path: callbackPath });

  if (error || typeof code !== "string" || !code) {
    res.redirect(settingsUrl("denied"));
    return;
  }
  const auth = credentials();
  if (!auth) {
    res.redirect(settingsUrl("misconfigured"));
    return;
  }
  const grant = typeof state === "string" ? grants.get(state) : undefined;
  if (!grant || grant.expires <= Date.now() || grant.sessionHash !== req.sessionHash ||
      typeof state !== "string" || state !== expectedState) {
    res.redirect(settingsUrl("error"));
    return;
  }

  try {
    grants.delete(state);
    const { userId } = grant;
    const tokenResp = await fetch("https://www.strava.com/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: auth.clientId,
        client_secret: auth.clientSecret,
        code,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenResp.ok) {
      res.redirect(settingsUrl("error"));
      return;
    }

    const data = await tokenResp.json() as {
      access_token: string;
      refresh_token: string;
      expires_at: number;
      athlete: { id: number; firstname: string; lastname: string };
    };

    const athleteName = `${data.athlete.firstname} ${data.athlete.lastname}`.trim();

    await db
      .insert(stravaTokensTable)
      .values({
        userId,
        athleteId: data.athlete.id,
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: data.expires_at,
        scope: "activity:read_all",
        athleteName,
      })
      .onConflictDoUpdate({
        target: stravaTokensTable.userId,
        set: {
          athleteId: data.athlete.id,
          accessToken: data.access_token,
          refreshToken: data.refresh_token,
          expiresAt: data.expires_at,
          athleteName,
          updatedAt: new Date(),
        },
      });

    res.redirect(settingsUrl("connected"));
  } catch {
    res.redirect(settingsUrl("error"));
  }
});

// POST /strava/import?days=90 — pull recent Strava runs, skip duplicates
router.post("/strava/import", async (req, res): Promise<void> => {
  let token = await getStoredToken(req.userId);
  if (!token) {
    res.status(409).json({ error: "Not connected to Strava. Connect first." });
    return;
  }

  try {
    token = await refreshTokenIfNeeded(token);
  } catch {
    res.status(409).json({ error: "Token refresh failed. Please reconnect Strava." });
    return;
  }

  const rawDays = parseInt(String(req.query["days"] ?? "90"), 10);
  const days = isNaN(rawDays) ? 90 : Math.min(Math.max(rawDays, 1), 180);

  const nowSecs = Math.floor(Date.now() / 1000);
  const afterSecs = nowSecs - days * 86400;

  let allActivities;
  try {
    allActivities = await fetchStravaActivities(token.accessToken, afterSecs, nowSecs);
  } catch {
    res.status(502).json({ error: "Failed to fetch activities from Strava. Try again shortly." });
    return;
  }

  const runActivities = allActivities.filter(isRunActivity);

  if (runActivities.length === 0) {
    res.json({ imported: 0, skipped: 0, message: "No running activities found in the selected period." });
    return;
  }

  // Deduplication: check which Strava IDs we already have
  const stravaIds = runActivities.map((a) => String(a.id));
  const existing = await db
    .select({ stravaId: runsTable.stravaId })
    .from(runsTable)
    .where(and(eq(runsTable.userId, req.userId), inArray(runsTable.stravaId, stravaIds)));
  const existingIds = new Set(existing.map((r) => r.stravaId));

  const toInsert = runActivities.filter((a) => !existingIds.has(String(a.id)));

  if (toInsert.length === 0) {
    res.json({ imported: 0, skipped: runActivities.length, message: "All activities already imported." });
    return;
  }

  const rows = toInsert.map((a) => ({
    userId: req.userId,
    date: a.start_date_local.slice(0, 10),
    distanceMiles: String(metersToMiles(a.distance).toFixed(3)),
    durationSeconds: a.moving_time,
    avgHr: a.average_heartrate != null ? Math.round(a.average_heartrate) : null,
    maxHr: a.max_heartrate != null ? Math.round(a.max_heartrate) : null,
    type: mapStravaType(a),
    typeSource: "import" as const,
    elevationGainFeet: Math.round(metersToFeet(a.total_elevation_gain)),
    notes: a.name || null,
    stravaId: String(a.id),
  }));

  const inserted = await db.insert(runsTable).values(rows).onConflictDoNothing({
    target: [runsTable.userId, runsTable.stravaId],
  }).returning({ id: runsTable.id });

  res.json({
    imported: inserted.length,
    skipped: runActivities.length - inserted.length,
    message: `Imported ${inserted.length} run${inserted.length !== 1 ? "s" : ""} from Strava.`,
  });
});

// DELETE /strava/disconnect
router.delete("/strava/disconnect", async (req, res): Promise<void> => {
  await db.delete(stravaTokensTable).where(eq(stravaTokensTable.userId, req.userId));
  res.sendStatus(204);
});

export default router;
