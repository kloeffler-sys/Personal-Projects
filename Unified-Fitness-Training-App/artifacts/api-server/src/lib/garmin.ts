import { z } from "zod";
import { localDay, ProviderError, retryAfterMs, type ProviderOptions, type WorkoutReference, type WorkoutSource } from "./device-providers.ts";

// The Personal API issues access tokens from the athlete's encrypted key.
// https://developer.garmin.com/gc-developer-program/personal/personal-faq/
// https://developer.garmin.com/gc-developer-program/personal/swagger-docs/
const base = "https://personal.connectapi.garmin.com";
const tokenPath = "/personalapitoken-service/personal-api/personal-api-key/token";
const activityPath = "/activitylist-service/activities/search/activities";

export type GarminConnection = { key: string; token: string; expiresAt: number };
export type GarminActivity = {
  sourceId: string;
  startTime: string;
  date: string;
  sportLabel: string;
  durationSeconds: number;
  name?: string;
  distanceMeters?: number;
  elevationMeters?: number;
  avgHr?: number;
  maxHr?: number;
  treadmill?: boolean;
};

export class GarminError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;

  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfter;
  }
}

const invalidResponse = () => new GarminError(502, "Garmin returned an unreadable response. Try again later.");

async function requestGarmin(path: string, credential: string) {
  const exchanging = path === tokenPath;
  try {
    const response = await fetch(base + path, {
      method: exchanging ? "POST" : "GET",
      headers: {
        Accept: exchanging ? "*/*" : "application/json",
        Authorization: (exchanging ? "ApiKey " : "Bearer ") + credential,
      },
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel();
      if ([401, 403].includes(response.status) || (exchanging && response.status === 400)) {
        throw new GarminError(401, exchanging
          ? "Garmin rejected this personal API key. Check the key and its expiration date."
          : "Your Garmin connection has expired or was revoked. Connect again.");
      }
      if (response.status === 429) throw new GarminError(429, "Garmin is limiting requests. Try again later.",
        retryAfterMs(response.headers.get("Retry-After")));
      throw new GarminError(502, "Garmin is unavailable. Try again later.");
    }
    if (!response.body) throw invalidResponse();
    const reader = response.body.getReader();
    const limit = exchanging ? 16_384 : 2_097_152;
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw invalidResponse();
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8").trim();
  } catch (error) {
    // Never propagate provider error bodies, auth headers, or fetch diagnostics.
    if (error instanceof GarminError) throw error;
    throw new GarminError(502, "Couldn’t reach Garmin. Try again later.");
  }
}

export async function connectGarmin(key: string): Promise<GarminConnection> {
  const clean = key.trim();
  if (!/^[!-~]{1,4096}$/.test(clean)) throw new GarminError(400, "Enter a valid Garmin personal API key.");
  const token = await requestGarmin(tokenPath, clean);
  // Garmin returns a raw JWT. Like Garmin's reference client, read exp only
  // for local eviction. Garmin validates the credential on every data request.
  try {
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw invalidResponse();
    const { exp } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    const now = Date.now();
    if (!Number.isSafeInteger(exp) || exp * 1000 <= now) throw invalidResponse();
    return { key: clean, token, expiresAt: Math.min(exp * 1000, now + 24 * 3600_000) };
  } catch {
    throw invalidResponse();
  }
}

// Only select the few summary fields needed by the log. In particular, keep
// location, social/profile fields and route geometry out of server responses.
const timestamp = z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/).refine(value => {
  const iso = value.replace(" ", "T");
  const date = new Date(iso + "Z");
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso);
});
const summary = z.object({
  activityId: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]),
  activityName: z.string().nullish(),
  activityType: z.object({ typeKey: z.string().nullish() }).nullish(),
  startTimeGMT: timestamp,
  startTimeLocal: timestamp,
  duration: z.number().min(0.5).max(2147483647),
  distance: z.number().nonnegative().nullish(),
  averageHR: z.number().nonnegative().nullish(),
  maxHR: z.number().nonnegative().nullish(),
  elevationGain: z.number().nonnegative().nullish(),
});

function failure(error: unknown, exchanging = false) {
  if (error instanceof GarminError) {
    if (exchanging && [400, 401].includes(error.status)) return new ProviderError("reconnect");
    if (error.status === 429) return new ProviderError("rate_limit", error.retryAfterMs);
  }
  return new ProviderError("unavailable");
}

async function listGarmin(connection: GarminConnection, options: ProviderOptions): Promise<WorkoutReference[]> {
  async function renew() {
    const next = await connectGarmin(connection.key).catch(error => { throw failure(error, true); });
    await options.saveCredentials(next);
    Object.assign(connection, next);
  }
  if (connection.expiresAt <= Date.now() + 60_000) await renew();
  const startDate = localDay(options.since);
  const endDate = localDay(options.until);
  const limit = 10;
  let retried = false;
  const rows = new Map<string, GarminActivity>();
  for (let start = 0; ; start += limit) {
    const query = new URLSearchParams({ start: String(start), limit: String(limit), sortOrder: "desc", startDate, endDate });
    const request = () => requestGarmin(activityPath + "?" + query, connection.token);
    const body = await request().catch(async error => {
      if (!(error instanceof GarminError && error.status === 401) || retried) throw failure(error);
      retried = true;
      await renew();
      return request().catch(retry => { throw failure(retry); });
    });
    let records: unknown;
    try { records = JSON.parse(body); } catch { throw new ProviderError("invalid_response"); }
    if (!Array.isArray(records)) throw new ProviderError("invalid_response");
    const previous = rows.size;
    for (const item of records.slice(0, limit)) {
      const parsed = summary.safeParse(item);
      if (!parsed.success) continue;
      const row = parsed.data;
      const date = row.startTimeLocal.slice(0, 10);
      if (date < startDate || date > endDate) continue;
      const sportLabel = row.activityType?.typeKey?.trim().slice(0, 80) || "Unknown";
      rows.set(String(row.activityId), {
        sourceId: String(row.activityId),
        startTime: row.startTimeGMT.replace(" ", "T") + "Z",
        date,
        sportLabel,
        name: row.activityName?.trim().slice(0, 120) || undefined,
        durationSeconds: Math.round(row.duration),
        distanceMeters: row.distance ?? undefined,
        elevationMeters: row.elevationGain ?? undefined,
        avgHr: row.averageHR ?? undefined,
        maxHr: row.maxHR ?? undefined,
        treadmill: sportLabel === "treadmill_running",
      });
    }
    // A repeated full page means the provider ignored the offset.
    if (records.length && previous === rows.size) {
      if (!rows.size) throw new ProviderError("invalid_response");
      break;
    }
    if (options.manual || records.length < limit) break;
  }
  // This endpoint already returns the full workout summary.
  return Array.from(rows.values(), activity => ({
    key: activity.sourceId, readWorkout: async () => ({ rows: [activity] }),
  }));
}

export function garminSource(connection: GarminConnection): WorkoutSource {
  return {
    listWorkouts: options => listGarmin(connection, options),
    async close() {},
    // Garmin Personal API keys can only be revoked in Garmin Connect.
    async disconnect() {},
  };
}
