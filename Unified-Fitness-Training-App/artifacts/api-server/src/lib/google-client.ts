import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { retryAfterMs } from "./device-providers.ts";

const scope = "https://www.googleapis.com/auth/calendar.app.created";
const oauth = "https://oauth2.googleapis.com";
const calendars = "https://www.googleapis.com/calendar/v3/calendars";

export interface GoogleTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}
type Code = "unauthorized" | "rate_limit" | "disabled" | "missing" | "conflict" | "invalid" | "network";
export class GoogleError extends Error {
  readonly code: Code;
  readonly retryAfterMs?: number;
  constructor(code: Code, retry?: number) {
    super(code);
    this.code = code;
    this.retryAfterMs = retry;
  }
}

// A 401 from Calendar gets exactly one refresh and retry. A rejected
// token grant or missing permission must instead prompt a new sign-in.
class ExpiredAccess extends GoogleError {}

export function googleConfigured(): boolean {
  return !!(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

function clientConfig() {
  if (!googleConfigured()) throw new GoogleError("unauthorized");
  return { client_id: process.env.GOOGLE_CLIENT_ID!.trim(), client_secret: process.env.GOOGLE_CLIENT_SECRET!.trim() };
}

export function startGoogle(origin: string) {
  const { client_id } = clientConfig();
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(32).toString("base64url");
  const redirectUri = origin + "/api/google-calendar/callback";
  const params = new URLSearchParams({
    client_id, redirect_uri: redirectUri, response_type: "code", state, scope,
    access_type: "offline", prompt: "consent", code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  return { state, verifier, redirectUri, url: "https://accounts.google.com/o/oauth2/v2/auth?" + params };
}

const errorSchema = z.object({ error: z.object({
  status: z.string().optional(),
  errors: z.array(z.object({ reason: z.string().optional() })).optional(),
  details: z.array(z.object({ reason: z.string().optional() })).optional(),
}) });

async function responseError(response: Response, grant: boolean, checkingCalendar: boolean) {
  const { status } = response;
  const retry = retryAfterMs(response.headers.get("retry-after"));
  if (status === 403) {
    const { data } = errorSchema.safeParse(await response.json().catch(() => null));
    const reasons = [
      data?.error.status, ...data?.error.errors?.map(item => item.reason) ?? [],
      ...data?.error.details?.map(item => item.reason) ?? [],
    ];
    if (reasons.some(r => r === "accessNotConfigured" || r === "SERVICE_DISABLED")) return new GoogleError("disabled");
    if (reasons.some(r => r && /rate_?limit|quota|dailyLimit|usageLimits|resource_exhausted/i.test(r)))
      return new GoogleError("rate_limit", retry);
    // The same project can be authorized by a different Google account.
    if (checkingCalendar && reasons.includes("forbidden")) return new GoogleError("missing");
  } else await response.body?.cancel();
  if (status === 429) return new GoogleError("rate_limit", retry);
  if (status >= 500 || status === 408) return new GoogleError("network", retry);
  if (!grant && status === 401) return new ExpiredAccess("unauthorized");
  if (grant || status === 403) return new GoogleError("unauthorized");
  if (status === 404 || status === 410) return new GoogleError("missing");
  if (status === 409) return new GoogleError("conflict");
  return new GoogleError("invalid");
}

// Never forward the request, provider text, response body or a raw fetch error.
// Fixed endpoints and disabled redirects keep authorization on Google's hosts.
async function send(url: string, init: RequestInit, read = false, checkingCalendar = false): Promise<unknown> {
  const timeout = AbortSignal.timeout(12_000);
  const signal = init.signal ? AbortSignal.any([timeout, init.signal]) : timeout;
  try {
    const response = await fetch(url, { ...init, signal, redirect: "error" });
    if (!response.ok) throw await responseError(response, url.startsWith(oauth), checkingCalendar);
    if (read) return await response.json();
    await response.body?.cancel();
    return undefined;
  } catch (error) {
    throw error instanceof GoogleError ? error : new GoogleError("network");
  }
}

const tokenSchema = z.object({
  access_token: z.string().trim().min(1), refresh_token: z.string().trim().min(1).optional(),
  expires_in: z.number().positive(), scope: z.string().optional(),
});
async function exchange(grant: Record<string, string>, signal?: AbortSignal): Promise<GoogleTokens> {
  const { data } = tokenSchema.safeParse(await send(oauth + "/token", {
    method: "POST", body: new URLSearchParams({ ...clientConfig(), ...grant }), signal,
  }, true));
  // Google can omit unchanged scopes and refresh tokens on a refresh only.
  const refreshToken = data?.refresh_token ?? grant.refresh_token;
  const permission = data?.scope?.split(/\s+/).includes(scope) ?? !!grant.refresh_token;
  if (!data || !refreshToken || !permission) throw new GoogleError("unauthorized");
  return { accessToken: data.access_token, refreshToken, expiresAt: Date.now() + data.expires_in * 1000 };
}

export function finishGoogle(auth: ReturnType<typeof startGoogle>, code: string) {
  return exchange({ grant_type: "authorization_code", code, code_verifier: auth.verifier, redirect_uri: auth.redirectUri });
}

export async function revokeGoogle(tokens: GoogleTokens) {
  await send(oauth + "/revoke", { method: "POST", body: new URLSearchParams({ token: tokens.refreshToken }) });
}

type Event = { id: string; [key: string]: unknown };
const calendarUrl = (id: string) => calendars + "/" + encodeURIComponent(id);
const eventUrl = (id: string, event?: string) =>
  calendarUrl(id) + "/events" + (event ? "/" + encodeURIComponent(event) : "") + "?sendUpdates=none";

export class GoogleClient {
  private readonly tokens: GoogleTokens;
  private readonly save: (tokens: GoogleTokens) => Promise<void>;
  private readonly check?: () => Promise<void>;
  private readonly signal?: AbortSignal;

  constructor(tokens: GoogleTokens, onRefresh: (tokens: GoogleTokens) => Promise<void>,
    check?: () => Promise<void>, signal?: AbortSignal) {
    this.tokens = tokens;
    this.save = onRefresh;
    this.check = check;
    this.signal = signal;
  }

  private async refresh() {
    await this.check?.();
    const next = await exchange({ grant_type: "refresh_token", refresh_token: this.tokens.refreshToken }, this.signal);
    await this.save(next);
    Object.assign(this.tokens, next);
  }

  private async request(method: string, url: string, data?: unknown) {
    const sendOnce = async () => {
      await this.check?.();
      return send(url, {
        method, signal: this.signal, body: JSON.stringify(data),
        headers: { Authorization: "Bearer " + this.tokens.accessToken, "Content-Type": "application/json" },
      }, url === calendars, method === "GET");
    };
    if (this.tokens.expiresAt <= Date.now() + 30_000) await this.refresh();
    try { return await sendOnce(); }
    catch (error) {
      if (!(error instanceof ExpiredAccess)) throw error;
      await this.refresh();
      return sendOnce();
    }
  }

  async getCalendar(id: string) {
    try {
      await this.request("GET", calendarUrl(id));
      return true;
    } catch (error) {
      if (error instanceof GoogleError && error.code === "missing") return false;
      throw error;
    }
  }

  async createCalendar(timeZone: string) {
    const { data } = z.object({ id: z.string().min(1) }).safeParse(
      await this.request("POST", calendars, { summary: "Unified Fitness", timeZone }));
    if (!data) throw new GoogleError("network");
    return data.id;
  }

  async deleteCalendar(id: string) {
    await this.request("DELETE", calendarUrl(id));
  }

  async insert(id: string, event: Event) {
    await this.request("POST", eventUrl(id), event);
  }

  async update(id: string, event: Event) {
    // An event in Google's trash may still have the same event ID.
    await this.request("PUT", eventUrl(id, event.id), { ...event, status: "confirmed" });
  }

  async remove(id: string, eventId: string) {
    await this.request("DELETE", eventUrl(id, eventId));
  }
}
