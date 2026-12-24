import { decodeFit, fitRecording } from "@workspace/devices";
import { Unzip, UnzipInflate, unzipSync } from "fflate";
import { z } from "zod";
import { localDay, ProviderError, retryAfterMs, type ProviderOptions, type WorkoutSource } from "./device-providers.ts";

// The Personal API issues access tokens from the athlete's encrypted key.
// https://developer.garmin.com/gc-developer-program/personal/personal-faq/
// https://developer.garmin.com/gc-developer-program/personal/swagger-docs/
const base = "https://personal.connectapi.garmin.com";
const tokenPath = "/personalapitoken-service/personal-api/personal-api-key/token";
const activityPath = "/activitylist-service/activities/search/activities";
const zipLimit = 25 * 1024 * 1024;
const unpackedLimit = 64 * 1024 * 1024;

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

function requestGarmin(path: string, credential: string): Promise<string>;
function requestGarmin(path: string, credential: string, download: true): Promise<Uint8Array | null>;
async function requestGarmin(path: string, credential: string, download = false): Promise<string | Uint8Array | null> {
  const exchanging = path === tokenPath;
  try {
    const response = await fetch(base + path, {
      method: exchanging ? "POST" : "GET",
      headers: {
        Accept: exchanging || download ? "*/*" : "application/json",
        Authorization: (exchanging ? "ApiKey " : "Bearer ") + credential,
      },
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (download && response.status === 404) return null;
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
    const limit = download ? zipLimit : exchanging ? 16_384 : 2_097_152;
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
    const bytes = Buffer.concat(chunks);
    return download ? bytes : bytes.toString("utf8").trim();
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

function garminRequests(connection: GarminConnection, save: ProviderOptions["saveCredentials"]) {
  let retried = false;
  async function renew() {
    const next = await connectGarmin(connection.key).catch(error => { throw failure(error, true); });
    await save(next);
    Object.assign(connection, next);
  }
  return async function request<T>(send: (token: string) => Promise<T>) {
    if (connection.expiresAt <= Date.now() + 60_000) await renew();
    return send(connection.token).catch(async error => {
      if (!(error instanceof GarminError && error.status === 401) || retried) throw failure(error);
      retried = true;
      await renew();
      return send(connection.token).catch(retry => { throw failure(retry); });
    });
  };
}

async function listGarmin(request: ReturnType<typeof garminRequests>, startDate: string, endDate: string, manual = false) {
  const limit = 10;
  const rows = new Map<string, GarminActivity>();
  for (let start = 0; ; start += limit) {
    const query = new URLSearchParams({ start: String(start), limit: String(limit), sortOrder: "desc", startDate, endDate });
    const body = await request(token => requestGarmin(activityPath + "?" + query, token));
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
    if (manual || records.length < limit) break;
  }
  return Array.from(rows.values());
}

function extractFit(bytes: Uint8Array) {
  // Unzip alone accepts truncated ZIPs. Check the directory first, with a
  // filter that never extracts anything or allocates by the declared size.
  const entries = new Map<string, number>();
  unzipSync(bytes, { filter({ name, originalSize }) {
    if (entries.has(name) || originalSize > unpackedLimit) throw invalidResponse();
    entries.set(name, originalSize);
    return false;
  } });

  const chunks: Uint8Array[] = [];
  let found = false;
  let remaining = unpackedLimit;
  const archive = new Unzip(file => {
    const keep = !found && /\.fit$/i.test(file.name);
    if (keep) found = true;
    let size = 0;
    file.ondata = (error, data, final) => {
      if (error || data.length > remaining) throw invalidResponse();
      remaining -= data.length;
      size += data.length;
      if (keep) chunks.push(data);
      if (final) {
        if (entries.get(file.name) !== size) throw invalidResponse();
        entries.delete(file.name);
      }
    };
    file.start();
  });
  archive.register(UnzipInflate);
  // Bound each inflater push as well as the total actual output, even if
  // both the local and directory headers understate the uncompressed size.
  for (let i = 0; i < bytes.length; i += 4096) {
    archive.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
  }
  if (entries.size) throw invalidResponse();
  return found ? Buffer.concat(chunks) : null;
}

export function garminSource(connection: GarminConnection): WorkoutSource {
  return {
    async listWorkouts({ since, until, manual, saveCredentials }) {
      const rows = await listGarmin(garminRequests(connection, saveCredentials), localDay(since), localDay(until), manual);
      return rows.map(activity => ({
        key: activity.sourceId, readWorkout: async () => ({ rows: [activity] }),
      }));
    },
    async readRecording({ key, startTime, saveCredentials }) {
      const request = garminRequests(connection, saveCredentials);
      if (!key) {
        // The notes marker is UTC, but Garmin filters by the athlete's local date.
        const date = (days: number) => new Date(+startTime + days * 86400_000).toISOString().slice(0, 10);
        const rows = await listGarmin(request, date(-1), date(1));
        const delta = (row: GarminActivity) => Math.abs(Date.parse(row.startTime) - +startTime);
        key = rows.filter(row => delta(row) <= 2000).sort((a, b) => delta(a) - delta(b))[0]?.sourceId;
        if (!key) return null;
      }
      if (!/^\d+$/.test(key)) throw new ProviderError("invalid_response");
      const bytes = await request(token => requestGarmin("/download-service/files/activity/" + key, token, true));
      if (!bytes) return null;
      try {
        const file = extractFit(bytes);
        return file ? fitRecording(decodeFit(file), +startTime) : null;
      } catch {
        // A corrupt or oversized file is not proof of a missing recording.
        throw new ProviderError("invalid_response");
      }
    },
    async close() {},
    // Garmin Personal API keys can only be revoked in Garmin Connect.
    async disconnect() {},
  };
}
