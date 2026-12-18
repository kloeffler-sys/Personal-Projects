import { db, stravaTokensTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { localDevelopment } from "./origin";

const STRAVA_API_BASE = "https://www.strava.com/api/v3";
const STRAVA_TOKEN_URL = "https://www.strava.com/oauth/token";

export interface StravaActivity {
  id: number;
  name: string;
  type: string;
  sport_type: string;
  start_date_local: string; // ISO 8601, local time
  distance: number;          // meters
  moving_time: number;       // seconds
  elapsed_time: number;      // seconds
  average_heartrate?: number;
  max_heartrate?: number;
  total_elevation_gain: number; // meters
}

export interface StoredToken {
  userId: number;
  athleteId: number;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  athleteName: string | null;
}

export async function getStoredToken(userId: number): Promise<StoredToken | null> {
  const [row] = await db.select().from(stravaTokensTable).where(eq(stravaTokensTable.userId, userId));
  if (!row) return null;
  return {
    userId,
    athleteId: row.athleteId,
    accessToken: row.accessToken,
    refreshToken: row.refreshToken,
    expiresAt: row.expiresAt,
    athleteName: row.athleteName,
  };
}

export async function refreshTokenIfNeeded(token: StoredToken): Promise<StoredToken> {
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (token.expiresAt > nowSeconds + 300) {
    return token; // Valid for at least 5 more minutes
  }

  const clientId = process.env["STRAVA_CLIENT_ID"];
  const clientSecret = process.env["STRAVA_CLIENT_SECRET"];
  if (!clientId || !clientSecret) throw new Error("Strava credentials not configured");

  const resp = await fetch(STRAVA_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: token.refreshToken,
    }),
  });

  if (!resp.ok) throw new Error(`Token refresh failed: ${resp.status}`);

  const data = await resp.json() as {
    access_token: string;
    refresh_token: string;
    expires_at: number;
  };

  await db
    .update(stravaTokensTable)
    .set({
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: data.expires_at,
      updatedAt: new Date(),
    })
    .where(and(eq(stravaTokensTable.userId, token.userId), eq(stravaTokensTable.athleteId, token.athleteId)));

  return { ...token, accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: data.expires_at };
}

export async function fetchStravaActivities(
  accessToken: string,
  afterTimestamp: number,
  beforeTimestamp: number,
): Promise<StravaActivity[]> {
  const all: StravaActivity[] = [];
  let page = 1;

  while (true) {
    const url = new URL(`${STRAVA_API_BASE}/athlete/activities`);
    url.searchParams.set("after", String(afterTimestamp));
    url.searchParams.set("before", String(beforeTimestamp));
    url.searchParams.set("per_page", "100");
    url.searchParams.set("page", String(page));

    const resp = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!resp.ok) throw new Error(`Strava API error: ${resp.status}`);

    const batch = await resp.json() as StravaActivity[];
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < 100) break;
    page++;
  }

  return all;
}

const METERS_PER_MILE = 1609.344;
const FEET_PER_METER = 3.28084;

export function metersToMiles(m: number): number {
  return m / METERS_PER_MILE;
}

export function metersToFeet(m: number): number {
  return m * FEET_PER_METER;
}

const RUN_SPORT_TYPES = new Set([
  "Run", "TrailRun", "VirtualRun",
]);

export function isRunActivity(activity: StravaActivity): boolean {
  return RUN_SPORT_TYPES.has(activity.sport_type) || RUN_SPORT_TYPES.has(activity.type);
}

export function mapStravaType(sportType: string): string {
  const map: Record<string, string> = {
    TrailRun: "Trail",
    Race: "Race",
    VirtualRun: "Easy",
    Run: "Easy",
  };
  return map[sportType] ?? "Easy";
}

// Vite preserves the host and port. In local development even an explicitly
// configured phone URL must not replace the computer's callback address.
export function getCallbackUrl(host: string | undefined): string | null {
  if (!localDevelopment()) {
    const origin = process.env.UFT_APP_ORIGIN;
    if (origin) return origin + "/api/strava/callback";
    const domain = process.env["REPLIT_DEV_DOMAIN"]?.trim();
    if (domain) return `https://${domain}/api/strava/callback`;
  }
  if (!host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host)) return null;
  const callback = `http://${host}/api/strava/callback`;
  return URL.canParse(callback) ? callback : null;
}
