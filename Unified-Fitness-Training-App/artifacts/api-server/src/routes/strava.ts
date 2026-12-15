import { Router, type IRouter } from "express";
import { db, runsTable, stravaTokensTable } from "@workspace/db";
import { inArray } from "drizzle-orm";
import {
  getStoredToken,
  refreshTokenIfNeeded,
  fetchStravaActivities,
  isRunActivity,
  metersToMiles,
  metersToFeet,
  mapStravaType,
  getCallbackUrl,
  getFrontendUrl,
} from "../lib/strava-client";

const router: IRouter = Router();

function profileUrlWithStravaStatus(status: "connected" | "denied" | "misconfigured" | "error"): string {
  const frontendBase = getFrontendUrl().replace(/\/+$/, "");
  return `${frontendBase}/profile?strava=${status}`;
}

// GET /strava/status
router.get("/strava/status", async (_req, res): Promise<void> => {
  const token = await getStoredToken();
  if (!token) {
    res.json({ connected: false });
    return;
  }
  res.json({ connected: true, athleteName: token.athleteName });
});

// GET /strava/auth — redirect user to Strava OAuth consent page
router.get("/strava/auth", (_req, res): void => {
  const clientId = process.env["STRAVA_CLIENT_ID"];
  if (!clientId) {
    res.status(500).json({ error: "STRAVA_CLIENT_ID not configured" });
    return;
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getCallbackUrl(),
    response_type: "code",
    approval_prompt: "auto",
    scope: "activity:read_all",
  });
  res.redirect(`https://www.strava.com/oauth/authorize?${params.toString()}`);
});

// GET /strava/callback — exchange code for tokens, persist, redirect to frontend
router.get("/strava/callback", async (req, res): Promise<void> => {
  const { code, error } = req.query as { code?: string; error?: string };

  if (error || !code) {
    res.redirect(profileUrlWithStravaStatus("denied"));
    return;
  }

  const clientId = process.env["STRAVA_CLIENT_ID"];
  const clientSecret = process.env["STRAVA_CLIENT_SECRET"];
  if (!clientId || !clientSecret) {
    res.redirect(profileUrlWithStravaStatus("misconfigured"));
    return;
  }

  try {
    const tokenResp = await fetch("https://www.strava.com/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenResp.ok) {
      res.redirect(profileUrlWithStravaStatus("error"));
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
        athleteId: data.athlete.id,
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: data.expires_at,
        scope: "activity:read_all",
        athleteName,
      })
      .onConflictDoUpdate({
        target: stravaTokensTable.athleteId,
        set: {
          accessToken: data.access_token,
          refreshToken: data.refresh_token,
          expiresAt: data.expires_at,
          athleteName,
          updatedAt: new Date(),
        },
      });

    res.redirect(profileUrlWithStravaStatus("connected"));
  } catch {
    res.redirect(profileUrlWithStravaStatus("error"));
  }
});

// POST /strava/import?days=90 — pull recent Strava runs, skip duplicates
router.post("/strava/import", async (req, res): Promise<void> => {
  let token = await getStoredToken();
  if (!token) {
    res.status(401).json({ error: "Not connected to Strava. Connect first." });
    return;
  }

  try {
    token = await refreshTokenIfNeeded(token);
  } catch {
    res.status(401).json({ error: "Token refresh failed. Please reconnect Strava." });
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
    .where(inArray(runsTable.stravaId, stravaIds));
  const existingIds = new Set(existing.map((r) => r.stravaId));

  const toInsert = runActivities.filter((a) => !existingIds.has(String(a.id)));

  if (toInsert.length === 0) {
    res.json({ imported: 0, skipped: runActivities.length, message: "All activities already imported." });
    return;
  }

  const rows = toInsert.map((a) => ({
    date: a.start_date_local.slice(0, 10),
    distanceMiles: String(metersToMiles(a.distance).toFixed(3)),
    durationSeconds: a.moving_time,
    avgHr: a.average_heartrate != null ? Math.round(a.average_heartrate) : null,
    maxHr: a.max_heartrate != null ? Math.round(a.max_heartrate) : null,
    type: mapStravaType(a.sport_type ?? a.type),
    elevationGainFeet: Math.round(metersToFeet(a.total_elevation_gain)),
    notes: a.name || null,
    stravaId: String(a.id),
  }));

  await db.insert(runsTable).values(rows);

  res.json({
    imported: toInsert.length,
    skipped: runActivities.length - toInsert.length,
    message: `Imported ${toInsert.length} run${toInsert.length !== 1 ? "s" : ""} from Strava.`,
  });
});

// DELETE /strava/disconnect
router.delete("/strava/disconnect", async (_req, res): Promise<void> => {
  await db.delete(stravaTokensTable);
  res.sendStatus(204);
});

export default router;
