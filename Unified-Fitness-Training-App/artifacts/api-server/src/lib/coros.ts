import { createHash, randomBytes } from "node:crypto";
import { Decoder, Stream, Utils } from "@garmin/fitsdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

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

// Refresh tokens rotate. Concurrent previews for this session must share the same exchange.
const refreshing = new WeakMap<CorosConnection, Promise<CorosConnection>>();
async function refresh(connection: CorosConnection) {
  if (connection.expiresAt > Date.now() + 60_000) return;
  if (!connection.refreshToken) throw new Error("Reconnect COROS to continue.");
  let request = refreshing.get(connection);
  if (!request) {
    request = exchange(connection, { grant_type: "refresh_token", refresh_token: connection.refreshToken })
      .finally(() => refreshing.delete(connection));
    refreshing.set(connection, request);
  }
  Object.assign(connection, await request);
}

// Always drop the local session in the caller, including when COROS is unreachable.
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
function summary(text: string, date: string, sportLabel: string): CorosActivity | undefined {
  const start = text.match(/\bstartTimestamp["']?\s*[:=]\s*["']?(\d{10})\b/i)?.[1];
  const time = text.match(/(?:Duration|Workout Time):\s*(?:(\d+):)?(\d{1,2}):(\d{2})\b/i);
  if (!start || !time || Number(time[2]) > 59 || Number(time[3]) > 59) return;
  const durationSeconds = Number(time[1] ?? 0) * 3600 + Number(time[2]) * 60 + Number(time[3]);
  if (!durationSeconds) return;
  const distance = text.match(/\bDistance:\s*([\d.]+)\s*(km|mi|yd|m)\b/i);
  const factors: Record<string, number> = { km: 1000, mi: 1609.344, yd: 0.9144, m: 1 };
  return {
    startTime: new Date(Number(start) * 1000).toISOString(), date, sportLabel, durationSeconds,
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
    const decoder = new Decoder(Stream.fromBuffer(Buffer.from(block.resource.blob, "base64")));
    if (!decoder.isFIT() || !decoder.checkIntegrity()) throw new Error("Damaged COROS FIT file.");
    const { messages, errors } = decoder.read({ mergeHeartRates: false });
    if (errors.length) throw new Error("Could not decode COROS activity.");
    const asDate = (time: number | Date | "min") =>
      time instanceof Date ? time : time === "min" ? new Date(NaN) : Utils.convertDateTimeToDate(time);
    const activity = messages.activityMesgs?.[0];
    const offset = activity?.localTimestamp != null && activity.timestamp != null
      ? +asDate(activity.localTimestamp) - +asDate(activity.timestamp) : NaN;
    for (const session of messages.sessionMesgs ?? []) {
      const durationSeconds = Math.round(session.totalTimerTime || session.totalElapsedTime || 0);
      if (!durationSeconds || session.startTime == null || session.startTime === "min") continue;
      const start = asDate(session.startTime);
      // FIT modifiers such as "street" and "road" are ambiguous without the parent sport.
      const { sport, subSport: sub } = session;
      const sportLabel = sub === "treadmill" ? "treadmill"
        : sport === "running" && sub === "trail" ? "trailRunning"
        : sport === "running" || sport === "cycling" || sport === "swimming" ? sport
        : String(sub && sub !== "generic" ? sub : sport ?? "Unknown");
      sessions.push({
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

export async function previewCoros(connection: CorosConnection): Promise<CorosActivity[]> {
  await refresh(connection);
  const client = new Client({ name: "unified-fitness-training", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(connection.issuer + "/mcp"), {
    requestInit: { headers: { Authorization: "Bearer " + connection.accessToken, "Accept-Language": "en" } },
    fetch: corosFetch,
  });
  const signal = AbortSignal.timeout(45_000);
  async function call(name: "querySportRecords" | "getActivityDetail" | "downloadActivityFitFiles", args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args }, undefined, { signal });
    if (result.isError || !Array.isArray(result.content)) throw new Error("COROS activity request failed.");
    return result.content as Content;
  }
  try {
    await client.connect(transport, { signal });
    // Omitting dates uses the account's own timezone and the last 7 days.
    const text = asText(await call("querySportRecords", { limit }));
    if (/\(0 records?\)|no (?:sport |workout |activity )?records?\b|no activities\b/i.test(text)) return [];
    const headings = [...text.matchAll(/^[ \t]*\d+[.)][ \t]+(.{1,120}?)[ \t]+[—–-][ \t]+(\d{4}-\d\d-\d\d)/gm)].slice(0, limit);
    if (!headings.length) throw new Error("Unrecognized COROS activity format.");
    const sessions: CorosActivity[] = [];
    const records = headings.map((heading, i) => {
      const [, sport, date] = heading;
      const row = text.slice(heading.index, headings[i + 1]?.index);
      const labelId = row.match(/\blabelId["']?\s*[:=]\s*["']?([\w-]+)/i)?.[1];
      const sportType = Number(row.match(/\bsportType["']?\s*[:=]\s*["']?(\d+)/i)?.[1] ?? sport.match(/\((\d+)\)$/)?.[1]);
      const ref = labelId && Number.isInteger(sportType) ? { labelId, sportType } : null;
      return { row, date, sport: sport.replace(/\s+\(\d+\)$/, "").trim(), ref };
    });
    // When a compact summary omits identifiers, fetch each affected day once. Cap
    // file requests at the number of listed activities to preserve the user's quota.
    const missingIds = new Set(records.filter(record => !record.ref).map(record => record.date));
    for (const { row, date, sport, ref } of records) {
      if (!ref || missingIds.has(date)) continue;
      // Only getActivityDetail indicates whether the watch is still recording.
      const detail = asText(await call("getActivityDetail", ref));
      if (/Status:\s*in progress/i.test(detail)) continue;
      const parsed = summary(detail + "\n" + row, date, sport);
      if (parsed) sessions.push({ ...parsed, sourceId: ref.labelId });
      else {
        const decoded = fitSessions(await call("downloadActivityFitFiles", ref), date);
        if (decoded.length === 1) decoded[0].sourceId = ref.labelId;
        sessions.push(...decoded);
      }
    }
    for (const date of missingIds) {
      const day = date.replaceAll("-", "");
      const count = records.filter(record => record.date === date).length;
      const data = await call("downloadActivityFitFiles", { startDate: day, endDate: day, limit: count });
      sessions.push(...fitSessions(data, date));
    }
    return sessions.sort((a, b) => b.startTime.localeCompare(a.startTime));
  } finally {
    await client.close();
  }
}
