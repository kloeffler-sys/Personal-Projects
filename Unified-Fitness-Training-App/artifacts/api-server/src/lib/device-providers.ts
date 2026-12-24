import { recordedStart, type DeviceProvider, type WorkoutRecording } from "@workspace/devices";
import type { GarminConnection } from "./garmin.ts";
import type { CorosActivity, CorosConnection } from "./coros.ts";

export type Credentials = GarminConnection | CorosConnection;
export type ProviderActivity = CorosActivity & { recording?: WorkoutRecording };
type ErrorCode = "reconnect" | "rate_limit" | "unavailable" | "quota" | "invalid_response";

export class ProviderError extends Error {
  readonly code: ErrorCode;
  readonly retryAfterMs?: number;
  constructor(code: ErrorCode, retryAfterMs?: number) {
    super(code);
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

export function retryAfterMs(header: string | null): number | undefined {
  if (!header) return;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

export interface ProviderOptions {
  since: Date;
  until: Date;
  manual?: boolean;
  // The caller verifies that the current lease still owns the connection.
  // Losing the lease must reject this write before a new token can be used.
  saveCredentials: (credentials: Credentials) => Promise<void>;
  seen: (key: string) => Promise<boolean>;
  reserveDownloads: (count: number) => Promise<boolean>;
  daySeen: (date: string, signature: string) => Promise<boolean>;
  markDaySeen: (date: string, signature: string) => Promise<void>;
  onWorkout: (row: ProviderActivity) => Promise<void>;
}

export interface WorkoutReference {
  key?: string;
  // Compact COROS lists sometimes identify a group of workouts only by date.
  day?: { date: string; signature: string };
  readWorkout: () => Promise<{ rows: ProviderActivity[]; incomplete?: boolean }>;
}

export interface RecordingOptions {
  key?: string;
  startTime: Date;
  saveCredentials: ProviderOptions["saveCredentials"];
  reserveDownloads: ProviderOptions["reserveDownloads"];
}

export interface WorkoutSource {
  // Only a definitive absence is cacheable. Temporary failures must throw.
  readRecording(options: RecordingOptions): Promise<WorkoutRecording | null>;
  listWorkouts(options: ProviderOptions): Promise<WorkoutReference[]>;
  close(): Promise<void>;
  disconnect(): Promise<void>;
}

async function sourceFor(provider: DeviceProvider, credentials: Credentials) {
  if (provider === "garmin" && "key" in credentials) {
    const { garminSource } = await import("./garmin.ts");
    return garminSource(credentials);
  }
  if (provider === "coros" && "accessToken" in credentials) {
    const { corosSource } = await import("./coros.ts");
    return corosSource(credentials);
  }
  throw new ProviderError("reconnect");
}

export async function fetchRecording(provider: DeviceProvider, credentials: Credentials, options: RecordingOptions) {
  const source = await sourceFor(provider, credentials);
  try {
    return await source.readRecording(options);
  } finally {
    await source.close();
  }
}

export async function disconnectProvider(provider: DeviceProvider, credentials: Credentials) {
  await (await sourceFor(provider, credentials)).disconnect();
}

export function localDay(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export async function fetchWorkouts(provider: DeviceProvider, credentials: Credentials, options: ProviderOptions) {
  if (options.manual) {
    // Manual review covers seven inclusive local dates, including today.
    const since = new Date(options.until);
    since.setDate(since.getDate() - 6);
    since.setHours(0, 0, 0, 0);
    options = { ...options, since };
  }
  const source = await sourceFor(provider, credentials);
  const preview: ProviderActivity[] = [];
  let failure: ProviderError | undefined;
  try {
    const refs = await source.listWorkouts(options).catch(error => {
      throw error instanceof ProviderError ? error : new ProviderError("unavailable");
    });
    const emitted = new Set<string>();
    for (const { key, day, readWorkout } of refs) {
      if (key && (emitted.has(key) || await options.seen(key))) continue;
      if (!options.manual && day && await options.daySeen(day.date, day.signature)) continue;
      let batch;
      try {
        batch = await readWorkout();
      } catch (error) {
        // A damaged detail must not block unrelated workouts. A partial run
        // still fails at the end, so the next sync revisits this date range.
        if (error instanceof ProviderError && error.code !== "invalid_response" && error.code !== "quota") throw error;
        failure = error instanceof ProviderError ? error : new ProviderError("invalid_response");
        continue;
      }
      for (const row of batch.rows) {
        const id = row.sourceId ?? recordedStart(row);
        if (emitted.has(id)) continue;
        // A compact COROS download can include a previously seen workout.
        // Let sync attach its recording without importing the summary again.
        if (id !== key && (options.manual || !row.recording) && await options.seen(id)) continue;
        if (options.manual) preview.push(row);
        else await options.onWorkout(row);
        emitted.add(id);
      }
      if (!options.manual && day && !batch.incomplete) await options.markDaySeen(day.date, day.signature);
    }
    for (const row of preview.sort((a, b) => b.startTime.localeCompare(a.startTime))) {
      await options.onWorkout(row);
    }
    if (failure) throw failure;
  } finally {
    await source.close();
  }
}
