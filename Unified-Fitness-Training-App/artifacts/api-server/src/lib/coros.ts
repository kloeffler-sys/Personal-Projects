import { createHash, randomBytes } from "node:crypto";
import { decodeFit, fitDate, fitLocalOffset, fitRecording, type WorkoutRecording } from "@workspace/devices";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { localDay, ProviderError, retryAfterMs, type ProviderOptions, type RecordingOptions, type WorkoutReference, type WorkoutSource } from "./device-providers.ts";

// Public regional endpoints and scope names from COROS's MCP setup guide and OAuth metadata.
// https://github.com/coroslab/COROS-MCP/blob/main/docs/en/getting-started.md
const home = "https://mcp.coros.com";
const issuers = [home, "https://mcpus.coros.com", "https://mcpeu.coros.com", "https://mcpcn.coros.com"];
const scope = "openid offline_access mcp.tools";
const limit = 10; // COROS's maximum per FIT request.

interface ClientInfo {
  issuer: string;
  clientId: string;
}

export interface CorosPending extends ClientInfo {
  url: string;
  state: string;
  redirectUri: string;
  verifier: string;
}

export interface CorosConnection extends ClientInfo {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
}

export interface CorosActivity {
  sourceId?: string;
  recording?: WorkoutRecording;
  startTime: string;
  date: string;
  sportLabel: string;
  parentSport?: string;
  durationSeconds: number;
  distanceMeters?: number;
  avgHr?: number;
  maxHr?: number;
  elevationMeters?: number;
  name?: string;
  treadmill?: boolean;
}

// Bound the decoded stream too. Content-Length may be missing or describe compressed bytes.
async function corosFetch(input: string | URL, init: RequestInit = {}) {
  const url = new URL(input);
  if (!issuers.includes(url.origin) || url.username || url.password) throw new Error("Invalid COROS server.");
  const timeout = AbortSignal.timeout(20_000);
  const signal = init.signal ? AbortSignal.any([timeout, init.signal]) : timeout;
  const response = await fetch(url, { ...init, signal, redirect: "error" });
  if (response.status === 429) {
    await response.body?.cancel();
    throw new ProviderError("rate_limit", retryAfterMs(response.headers.get("Retry-After")));
  }
  if (!response.body) return response;
  let remaining = url.pathname === "/mcp" ? 16 * 1024 * 1024 : 64 * 1024;
  const body = response.body.pipeThrough(new TransformStream({
    transform(chunk: Uint8Array, controller) {
      remaining -= chunk.byteLength;
      if (remaining < 0) throw new Error("COROS response too large.");
      controller.enqueue(chunk);
    },
  }));
  return new Response(body, { status: response.status, headers: response.headers });
}

async function oauth(url: string, init?: RequestInit): Promise<unknown> {
  const response = await corosFetch(url, init);
  if (!response.ok) {
    await response.body?.cancel();
    if (url.endsWith("/oauth2/token") && [400, 401, 403].includes(response.status)) throw new ProviderError("reconnect");
    throw new Error("COROS authorization failed.");
  }
  return response.json();
}

export async function startConnection(redirectUri: string): Promise<CorosPending> {
  const callback = new URL(redirectUri);
  const local = ["127.0.0.1", "[::1]", "localhost"].includes(callback.hostname);
  if ((callback.protocol !== "https:" && !(callback.protocol === "http:" && local)) ||
      callback.username || callback.password || callback.hash) throw new Error("Invalid COROS callback.");

  const { issuer } = z.object({ issuer: z.string() }).parse(await oauth(home + "/.well-known/oauth-authorization-server"));
  if (!issuers.includes(issuer)) throw new Error("Unrecognized COROS region.");
  const registration = await oauth(issuer + "/connect/register", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Unified Fitness Training", redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      token_endpoint_auth_method: "none", scope,
    }),
  });
  const { client_id: clientId } = z.object({ client_id: z.string().min(1) }).parse(registration);
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(32).toString("base64url");
  const params = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: redirectUri, state, scope,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256", resource: issuer + "/mcp",
  });
  return { issuer, clientId, verifier, redirectUri, state, url: issuer + "/oauth2/authorize?" + params };
}

async function exchange({ issuer, clientId }: ClientInfo, grant: Record<string, string>): Promise<CorosConnection> {
  const result = await oauth(issuer + "/oauth2/token", {
    method: "POST", body: new URLSearchParams({ client_id: clientId, ...grant }),
  });
  const tokens = z.object({
    access_token: z.string().min(1), refresh_token: z.string().min(1).optional(),
    expires_in: z.number().positive().default(3600),
  }).parse(result);
  return {
    issuer, clientId, accessToken: tokens.access_token, refreshToken: tokens.refresh_token ?? grant.refresh_token,
    expiresAt: Date.now() + tokens.expires_in * 1000,
  };
}

// The callback route validates and consumes the browser-bound state before exchanging the code.
export function finishConnection(pending: CorosPending, code: string): Promise<CorosConnection> {
  return exchange(pending, {
    grant_type: "authorization_code", code, redirect_uri: pending.redirectUri, code_verifier: pending.verifier,
  });
}

// The database lease serializes workers. Share the exchange within an active
// connection too, and persist the rotation before any caller uses the result.
const refreshing = new WeakMap<CorosConnection, Promise<CorosConnection>>();
async function refresh(connection: CorosConnection, save: ProviderOptions["saveCredentials"], force = false) {
  if (!force && connection.expiresAt > Date.now() + 60_000) return;
  if (!connection.refreshToken) throw new ProviderError("reconnect");
  let request = refreshing.get(connection);
  if (!request) {
    request = exchange(connection, { grant_type: "refresh_token", refresh_token: connection.refreshToken })
      .then(async next => {
        await save(next).catch(() => { throw new ProviderError("unavailable"); });
        return next;
      })
      .finally(() => refreshing.delete(connection));
    refreshing.set(connection, request);
  }
  Object.assign(connection, await request);
}

// The caller deletes the stored credential before trying to revoke it.
export async function revokeCoros(connection: CorosConnection): Promise<void> {
  const current = await refreshing.get(connection)?.catch(() => undefined) ?? connection;
  const tokens = { refresh_token: current.refreshToken, access_token: current.accessToken };
  const attempts = await Promise.allSettled(Object.entries(tokens).map(async ([hint, token]) => {
    if (!token) return;
    const response = await corosFetch(current.issuer + "/oauth2/revoke", {
      method: "POST", signal: AbortSignal.timeout(7000),
      body: new URLSearchParams({ client_id: current.clientId, token, token_type_hint: hint }),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error("COROS rejected revocation.");
  }));
  if (attempts.some(result => result.status === "rejected")) throw new Error("Could not revoke COROS access.");
}

type Content = CallToolResult["content"];
function asText(blocks: Content) {
  const text = blocks.flatMap(block => block.type === "text" ? [block.text] : []).join("\n");
  if (text.length > 256 * 1024) throw new Error("COROS summary too large.");
  return text;
}

// The public MCP exposes text summaries, with Unix timestamps in seconds where available.
// https://github.com/coroslab/COROS-MCP/blob/main/docs/en/tools.md#querysportrecords
function startTimestamp(text: string) {
  return Number(text.match(/\bstartTimestamp["']?\s*[:=]\s*["']?(\d{10})\b/i)?.[1]) * 1000;
}

function summary(text: string, date: string, sportLabel: string): CorosActivity | undefined {
  const start = startTimestamp(text);
  const time = text.match(/(?:Duration|Workout Time):\s*(?:(\d+):)?(\d{1,2}):(\d{2})\b/i);
  if (!start || !time || Number(time[2]) > 59 || Number(time[3]) > 59) return;
  const durationSeconds = Number(time[1] ?? 0) * 3600 + Number(time[2]) * 60 + Number(time[3]);
  if (!durationSeconds) return;
  const distance = text.match(/\bDistance:\s*([\d.]+)\s*(km|mi|yd|m)\b/i);
  const factors: Record<string, number> = { km: 1000, mi: 1609.344, yd: 0.9144, m: 1 };
  return {
    startTime: new Date(start).toISOString(), date, sportLabel, durationSeconds,
    treadmill: /indoor run|treadmill/i.test(sportLabel),
    distanceMeters: distance ? Number(distance[1]) * factors[distance[2].toLowerCase()] : undefined,
    avgHr: Number(text.match(/Average Heart Rate:\s*(\d+)/i)?.[1]) || undefined,
    maxHr: Number(text.match(/Max(?:imum)? Heart Rate:\s*(\d+)/i)?.[1]) || undefined,
    elevationMeters: Number(text.match(/Elevation Gain:\s*([\d.]+)\s*m\b/i)?.[1]) || undefined,
  };
}

// Only decode inline resources. Never fetch URLs or follow links supplied by a tool.
function fitSessions(content: Content, date: string): CorosActivity[] {
  const sessions: CorosActivity[] = [];
  for (const block of content) {
    if (block.type !== "resource" || !("blob" in block.resource)) continue;
    const messages = decodeFit(Buffer.from(block.resource.blob, "base64"));
    const offset = fitLocalOffset(messages);
    for (const session of messages.sessionMesgs ?? []) {
      const durationSeconds = Math.round(session.totalTimerTime || session.totalElapsedTime || 0);
      if (!durationSeconds || session.startTime == null || session.startTime === "min") continue;
      const start = fitDate(session.startTime);
      // FIT modifiers such as "street" and "road" are ambiguous without the parent sport.
      const { sport, subSport: sub } = session;
      const sportLabel = sub === "treadmill" ? "treadmill"
        : sport === "running" && sub === "trail" ? "trailRunning"
        : sport === "running" || sport === "cycling" || sport === "swimming" ? sport
        : String(sub && sub !== "generic" ? sub : sport ?? "Unknown");
      const recording = fitRecording(messages, +start);
      sessions.push({
        ...(recording && { recording }),
        startTime: start.toISOString(), durationSeconds,
        date: Math.abs(offset) <= 14 * 3600_000 ? new Date(+start + offset).toISOString().slice(0, 10) : date,
        sportLabel,
        // Preserve the device's parent when the label only says "ice",
        // "field", "match" or another FIT modifier.
        parentSport: sport && sub && sub !== "generic" ? String(sport) : undefined,
        distanceMeters: session.totalDistance, avgHr: session.avgHeartRate, maxHr: session.maxHeartRate,
        elevationMeters: session.totalAscent, treadmill: sub === "treadmill",
      });
    }
  }
  if (!sessions.length && !/still in progress/i.test(asText(content))) throw new Error("Missing COROS FIT data.");
  return sessions;
}

type Call = (name: string, args: Record<string, unknown>) => Promise<Content>;
type RecordRef = { labelId: string; sportType: number };
type Listing = { date: string; row: string; sport: string; ref?: RecordRef };
const inProgress = (text: string) => /\b(?:in progress|still recording|recording in progress)\b/i.test(text);

function parseList(text: string): Listing[] {
  if (/\(0 records?\)|no (?:sport |workout |activity )?records?\b|no activities\b/i.test(text)) return [];
  const headings = [...text.matchAll(/^[ \t]*\d+[.)][ \t]+(.{1,120}?)[ \t]+[—–-][ \t]+(\d{4}-\d\d-\d\d)/gm)];
  if (!headings.length) throw new ProviderError("invalid_response");
  return headings.map((heading, i) => {
    const [, sport, date] = heading;
    const row = text.slice(heading.index, headings[i + 1]?.index).replace(/^\s*\d+[.)]\s*/, "").trim();
    const labelId = row.match(/\blabelId["']?\s*[:=]\s*["']?([\w-]+)/i)?.[1];
    const sportType = Number(row.match(/\bsportType["']?\s*[:=]\s*["']?(\d+)/i)?.[1] ?? sport.match(/\((\d+)\)$/)?.[1]);
    const ref = labelId && Number.isInteger(sportType) ? { labelId, sportType } : undefined;
    return { row, date, sport: sport.replace(/\s+\(\d+\)$/, "").trim(), ref };
  });
}

const compactDate = (day: string) => day.replaceAll("-", "");
async function listRecords(call: Call, from: string, to: string, manual: boolean, size = limit): Promise<Listing[]> {
  const records = parseList(asText(await call("querySportRecords", {
    startDate: compactDate(from), endDate: compactDate(to), sportTypeCodes: [65535], minDistanceKm: 0, maxDistanceKm: 0,
    minDurationMinutes: 0, maxDurationMinutes: 0, maxAveragePace: "", locationKeyword: "", limit: size,
  })));
  if (manual) return records.slice(0, limit);
  if (records.length < size) return records;
  // COROS has no offset. Split full windows into disjoint inclusive dates.
  if (from < to) {
    const day = 86_400_000;
    const middle = Math.floor((Date.parse(from) + Date.parse(to)) / (2 * day)) * day;
    const newer = await listRecords(call, new Date(middle + day).toISOString().slice(0, 10), to, false);
    const older = await listRecords(call, from, new Date(middle).toISOString().slice(0, 10), false);
    return [...newer, ...older];
  }
  // A single day can itself contain a full page of workouts.
  if (size >= 320) throw new ProviderError("invalid_response");
  return listRecords(call, from, to, false, size * 2);
}

type DownloadOptions = Pick<ProviderOptions, "reserveDownloads">;
async function downloadFit(call: Call, options: DownloadOptions, date: string, files: number, ref?: RecordRef) {
  if (!await options.reserveDownloads(files)) throw new ProviderError("quota");
  const day = compactDate(date);
  return call("downloadActivityFitFiles", ref ?? { startDate: day, endDate: day, limit: files });
}

async function fitBatch(call: Call, options: DownloadOptions, date: string, count: number, ref?: RecordRef) {
  const files = Math.min(count, limit);
  const content = await downloadFit(call, options, date, files, ref);
  const rows: CorosActivity[] = [];
  let decoded = 0;
  for (const block of content) {
    if (block.type !== "resource" || !("blob" in block.resource)) continue;
    try {
      rows.push(...fitSessions([block], date));
      decoded++;
    } catch {
      // Other FIT resources can be valid even when one file is damaged.
    }
  }
  const unfinished = inProgress(asText(content));
  if (!rows.length && !unfinished) throw new ProviderError("invalid_response");
  // The first leg carries the activity ID, so a multisport file also has
  // a durable key for the next list check. Other legs keep their start keys.
  if (ref && rows.length) rows[0].sourceId = ref.labelId;
  // COROS does not offer offsets on the date-based FIT tool. A full request
  // at its cap will return the same files until the underlying list changes.
  return { rows, incomplete: unfinished || decoded < files };
}

async function readRecording(call: Call, options: RecordingOptions) {
  const start = +options.startTime;
  const day = (offset: number) => new Date(start + offset * 86_400_000).toISOString().slice(0, 10);
  const listings = await listRecords(call, day(-1), day(1), false);
  const delta = ({ row }: Listing) => Math.abs(startTimestamp(row) - start);
  const match = listings.find(r => r.ref && r.ref.labelId === options.key) ??
    listings.filter(r => delta(r) <= 2000).sort((a, b) => delta(a) - delta(b))[0];
  if (match && inProgress(match.row)) throw new ProviderError("unavailable");
  if (match?.ref) {
    const content = await downloadFit(call, options, match.date, 1, match.ref);
    const files = content.flatMap(b => b.type === "resource" && "blob" in b.resource ? [b.resource.blob] : []);
    if (!files.length && /no FIT files?\b/i.test(asText(content))) return null;
    if (files.length !== 1) throw new ProviderError("invalid_response");
    try {
      return fitRecording(decodeFit(Buffer.from(files[0], "base64")), start);
    } catch {
      throw new ProviderError("invalid_response");
    }
  }

  // Compact rows can omit both the ID and timestamp. Start with the listed
  // day when known, otherwise try only days with a possible match. The date
  // of a provider entry can differ from the UTC day in the notes marker.
  const candidates = match ? [match.date] : [day(0), day(-1), day(1)].filter(date =>
    listings.some(r => r.date === date && !Number.isFinite(startTimestamp(r.row)) && (!options.key || !r.ref)));
  let incomplete = false;
  for (const date of candidates) {
    const count = listings.filter(r => r.date === date && !inProgress(r.row)).length;
    if (!count) throw new ProviderError("unavailable");
    const batch = await fitBatch(call, options, date, count);
    const difference = (r: CorosActivity) => Math.abs(Date.parse(r.startTime) - start);
    const result = batch.rows.filter(r => difference(r) <= 2000).sort((a, b) => difference(a) - difference(b))[0];
    if (result) return result.recording ?? null;
    incomplete ||= batch.incomplete || count > limit;
  }
  if (incomplete) throw new ProviderError("unavailable");
  return null;
}

async function references(call: Call, options: ProviderOptions, tools: Set<string>) {
  const listings = await listRecords(call, localDay(options.since), localDay(options.until), !!options.manual);
  const refs: WorkoutReference[] = [];
  const compact = new Set(listings.filter(r => !r.ref && !inProgress(r.row)).map(r => r.date));
  for (const { row, date, sport, ref } of listings) {
    if (!ref || compact.has(date) || inProgress(row)) continue;
    refs.push({
      key: ref.labelId,
      async readWorkout() {
        const detailTool = tools.has("queryActivityDetail") ? "queryActivityDetail" : "getActivityDetail";
        const detail = asText(await call(detailTool, ref));
        if (inProgress(detail)) return { rows: [] };
        let parsed = summary(detail + "\n" + row, date, sport);
        if (!parsed && tools.has("queryActivitySummary")) {
          const metrics = asText(await call("queryActivitySummary", ref));
          if (inProgress(metrics)) return { rows: [] };
          parsed = summary(metrics + "\n" + row, date, sport);
        }
        if (parsed) return { rows: [{ ...parsed, sourceId: ref.labelId }] };
        return fitBatch(call, options, date, 1, ref);
      },
    });
  }
  for (const date of compact) {
    const records = listings.filter(record => record.date === date && !inProgress(record.row));
    if (!records.length) continue;
    // An explicit end time makes a complete compact summary usable even
    // without an activity ID. Prefer it over consuming any FIT quota.
    const completed = records.flatMap(({ row, sport, ref }) => {
      const end = row.match(/\bendTimestamp["']?\s*[:=]\s*["']?(\d{10})\b/i)?.[1];
      const parsed = end && summary(row, date, sport);
      if (!parsed || Number(end) * 1000 <= Date.parse(parsed.startTime)) return [];
      return [{ ...parsed, sourceId: ref?.labelId }];
    });
    // Hash normalized lines, excluding changing list positions and ordering.
    // The runner persists only this digest, never the provider's response.
    const signature = createHash("sha256").update(JSON.stringify(records.map(r => r.row).sort())).digest("hex");
    refs.push({
      day: { date, signature },
      async readWorkout() {
        if (completed.length === records.length) return { rows: completed };
        const batch = await fitBatch(call, options, date, records.length);
        const starts = new Set(batch.rows.map(row => row.startTime));
        return { ...batch, rows: [...batch.rows, ...completed.filter(row => !starts.has(row.startTime))] };
      },
    });
  }
  return refs;
}

export function corosSource(connection: CorosConnection): WorkoutSource {
  const client = new Client({ name: "unified-fitness-training", version: "1.0.0" });
  async function connect(options: Pick<ProviderOptions, "saveCredentials">): Promise<Call> {
    await refresh(connection, options.saveCredentials);
    let retried = false;
    const transport = new StreamableHTTPClientTransport(new URL(connection.issuer + "/mcp"), {
      fetch: async (input, init) => {
        const send = () => {
          const headers = new Headers(init?.headers);
          headers.set("Authorization", "Bearer " + connection.accessToken);
          headers.set("Accept-Language", "en");
          return corosFetch(input, { ...init, headers });
        };
        let response = await send();
        if (response.status === 401 && !retried) {
          retried = true;
          await response.body?.cancel();
          await refresh(connection, options.saveCredentials, true);
          response = await send();
        }
        if (response.status === 401 || response.status === 403) {
          await response.body?.cancel();
          throw new ProviderError("reconnect");
        }
        return response;
      },
    });
    await client.connect(transport, { signal: AbortSignal.timeout(30_000) });
    return async (name, args) => {
      const result = await client.callTool({ name, arguments: args }, undefined, { signal: AbortSignal.timeout(30_000) });
      if (result.isError || !Array.isArray(result.content)) throw new ProviderError("invalid_response");
      return result.content as Content;
    };
  }

  return {
    async listWorkouts(options) {
      const call = await connect(options);
      // Newer MCP servers split getActivityDetail into detail and summary tools.
      const listed = await client.listTools(undefined, { signal: AbortSignal.timeout(20_000) });
      const tools = new Set(listed.tools.map(tool => tool.name));
      return references(call, options, tools);
    },
    async readRecording(options) {
      try {
        return await readRecording(await connect(options), options);
      } catch (error) {
        throw error instanceof ProviderError ? error : new ProviderError("unavailable");
      }
    },
    close: () => client.close(),
    disconnect: () => revokeCoros(connection),
  };
}
