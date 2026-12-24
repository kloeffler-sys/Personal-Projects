// Mock every HTTP request. No accounts, registrations, or credentials are needed.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { Encoder, Profile, Utils } from "@garmin/fitsdk";
import { startConnection, finishConnection, revokeCoros } from "../src/lib/coros.ts";
import { fetchWorkouts, ProviderError } from "../src/lib/device-providers.ts";

const issuer = "https://mcpus.coros.com";
const callback = "http://127.0.0.1:4000/api/coros/callback";
const connection = () => ({ issuer, clientId: "app", accessToken: "token", expiresAt: Date.now() + 3600000 });

async function previewCoros(credentials, options = {}) {
  const rows = [];
  await fetchWorkouts("coros", credentials, {
    since: new Date(2026, 11, 9), until: new Date(2026, 11, 15, 12), manual: true,
    reserveDownloads: async () => true,
    seen: async () => false, saveCredentials: async () => {}, onWorkout: async row => rows.push(row),
    ...options,
  });
  return rows;
}

test("public client registration uses the regional issuer, fresh state and S256-bound grants", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.redirect, "error");
    requests.push([url.href, init.body]);
    if (url.pathname === "/.well-known/oauth-authorization-server") return Response.json({ issuer });
    if (url.pathname === "/connect/register") return Response.json({ client_id: "app" });
    assert.equal(url.href, issuer + "/oauth2/token");
    return Response.json({ access_token: "token", refresh_token: "refresh", expires_in: 3600 });
  });
  const first = await startConnection(callback);
  const next = await startConnection(callback);
  assert.notEqual(first.state, next.state);
  assert.notEqual(first.verifier, next.verifier);
  const url = new URL(first.url);
  assert.equal(url.origin, issuer);
  assert.equal(url.searchParams.get("resource"), issuer + "/mcp");
  assert.equal(url.searchParams.get("state"), first.state);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("code_challenge"), createHash("sha256").update(first.verifier).digest("base64url"));
  assert.ok(!url.toString().includes(first.verifier));
  assert.equal(requests[1][0], issuer + "/connect/register");
  const registration = JSON.parse(requests[1][1]);
  assert.equal(registration.token_endpoint_auth_method, "none");
  assert.deepEqual(registration.redirect_uris, [callback]);
  const tokens = await finishConnection(first, "code");
  assert.deepEqual(Object.fromEntries(requests.at(-1)[1]), {
    client_id: "app", grant_type: "authorization_code", code: "code", redirect_uri: callback, code_verifier: first.verifier,
  });
  assert.equal(tokens.accessToken, "token");
  assert.equal(tokens.refreshToken, "refresh");
  assert.ok(tokens.expiresAt > Date.now() + 3500000);
  assert.ok(!("verifier" in tokens));
});

test("rejects insecure callback, non-COROS discovery and oversized streaming responses", async t => {
  const mocked = t.mock.method(globalThis, "fetch", async () => Response.json({ issuer: "https://example.org" }));
  await assert.rejects(startConnection("http://example.org/callback"), /callback/);
  await assert.rejects(startConnection(callback), /region/);
  assert.equal(mocked.mock.callCount(), 1);
  mocked.mock.mockImplementation(async () => new Response("x".repeat(65537)));
  await assert.rejects(startConnection(callback), /too large/);
});

const text = value => [{ type: "text", text: value }];

// Exercise the SDK's actual initialization, bearer headers and tool result validation.
function mockProvider(t, tools, refresh, toolNames = []) {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.redirect, "error");
    if (url.pathname === "/oauth2/token") return refresh(init.body);
    assert.equal(url.href, issuer + "/mcp");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer token");
    if (init.method === "GET") return new Response(null, { status: 405 });
    const { method, params, id } = JSON.parse(init.body);
    const rpc = result => Response.json({ jsonrpc: "2.0", id, result });
    if (method === "initialize") return rpc({
      protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "mock", version: "1" },
    });
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    if (method === "tools/list") return rpc({ tools: toolNames.map(name => ({ name, inputSchema: { type: "object" } })) });
    assert.equal(method, "tools/call");
    const result = tools(params.name, params.arguments);
    return result instanceof Response ? result : rpc({ content: result });
  });
}

test("sends every COROS query parameter for the past week and skips unfinished activities without FIT", async t => {
  const start = Date.parse("2026-12-15T00:25:00Z") / 1000;
  mockProvider(t, (name, args) => {
    if (name === "querySportRecords") {
      assert.deepEqual(args, {
        startDate: "20261209", endDate: "20261215", sportTypeCodes: [65535],
        minDistanceKm: 0, maxDistanceKm: 0, minDurationMinutes: 0, maxDurationMinutes: 0,
        maxAveragePace: "", locationKeyword: "", limit: 10,
      });
      return text(`Sport Records — 2026-12-09 to 2026-12-15 (2 records)
1. Running — 2026-12-14
   Duration: 0:25:45 | Distance: 5.20 km
   labelId: 987654321000000001 | sportType: 100 | startTimestamp: ${start}
2. Cycling — 2026-12-15
   Duration: 1:05:00 | Distance: 24.35 km
   labelId: 123 | sportType: 200 | startTimestamp: ${start + 80000}`);
    }
    assert.equal(name, "getActivityDetail");
    if (args.labelId === "123") return text("Cycling\nStatus: in progress. Metrics reflect data uploaded so far.");
    assert.deepEqual(args, { labelId: "987654321000000001", sportType: 100 });
    return text("Running Activity Details\nAverage Heart Rate: 142 bpm\nMax Heart Rate: 165 bpm\nElevation Gain: 27 m");
  });
  assert.deepEqual(await previewCoros(connection()), [{
    sourceId: "987654321000000001", date: "2026-12-14", startTime: "2026-12-15T00:25:00.000Z", sportLabel: "Running",
    durationSeconds: 1545, distanceMeters: 5200, avgHr: 142, maxHr: 165, elevationMeters: 27, treadmill: false,
  }]);
});

test("uses inline FIT for compact summaries without inventing a time or requesting an external URL", async t => {
  const encoder = new Encoder();
  const start = Utils.convertDateToDateTime(new Date("2026-10-04T00:30:00Z"));
  encoder.writeMesg({ mesgNum: Profile.MesgNum.SESSION, startTime: start, sport: "running",
    totalTimerTime: 7958, totalDistance: 12030, avgHeartRate: 142 });
  encoder.writeMesg({ mesgNum: Profile.MesgNum.ACTIVITY, timestamp: start + 7958, localTimestamp: start + 7958 - 5 * 3600 });
  const blob = Buffer.from(encoder.close()).toString("base64");
  mockProvider(t, (name, args) => {
    if (name === "querySportRecords") return text("1. Sport(9807) — 2026-10-03\n   Duration: 2:12:38 | Distance: 12.03 km");
    assert.equal(name, "downloadActivityFitFiles");
    assert.deepEqual(args, { startDate: "20261003", endDate: "20261003", limit: 1 });
    return [{ type: "resource", resource: { uri: "https://example.org/activity.fit", blob } }];
  });
  const [record] = await previewCoros(connection());
  assert.equal(record.startTime, "2026-10-04T00:30:00.000Z");
  assert.equal(record.date, "2026-10-03");
  assert.equal(record.distanceMeters, 12030);
  assert.equal(record.durationSeconds, 7958);
  assert.equal(record.avgHr, 142);
});

test("COROS previews preserve parent sports for FIT modifiers while keeping endurance labels", async t => {
  const encoder = new Encoder();
  const start = Utils.convertDateToDateTime(new Date("2026-10-04T00:30:00Z"));
  const pairs = [["hockey", "ice"], ["hockey", "field"], ["racket", "pickleball"], ["teamSport", "ultimate"],
    ["soccer", "match"], ["hiking", "rucking"], ["alpineSkiing", "backcountry"], ["snowboarding", "backcountry"],
    ["running", "trail"], ["cycling", "road"], ["swimming", "openWater"]];
  for (const [i, [sport, subSport]] of pairs.entries()) {
    encoder.writeMesg({ mesgNum: Profile.MesgNum.SESSION, startTime: start + i * 600, sport, subSport, totalTimerTime: 600 });
  }
  const blob = Buffer.from(encoder.close()).toString("base64");
  mockProvider(t, name => {
    if (name === "querySportRecords") return text("1. Multisport — 2026-10-04");
    assert.equal(name, "downloadActivityFitFiles");
    return [{ type: "resource", resource: { uri: "https://example.org/sports.fit", blob } }];
  });
  const activities = (await previewCoros(connection())).reverse();
  assert.deepEqual(activities.slice(0, -3).map(row => [row.parentSport, row.sportLabel]), pairs.slice(0, -3));
  assert.deepEqual(activities.slice(-3).map(row => row.sportLabel), ["trailRunning", "cycling", "swimming"]);
});

test("simultaneous previews share one refresh and preserve the rotating refresh token", async t => {
  let refreshCount = 0;
  mockProvider(t, () => text("Sport Records (0 records)"), params => {
    assert.equal(params.get("grant_type"), "refresh_token");
    assert.equal(params.get("refresh_token"), "old");
    refreshCount++;
    return Response.json({ access_token: "token", refresh_token: "rotated", expires_in: 3600 });
  });
  const session = { ...connection(), expiresAt: 0, refreshToken: "old", accessToken: "expired" };
  assert.deepEqual(await Promise.all([previewCoros(session), previewCoros(session)]), [[], []]);
  assert.equal(refreshCount, 1);
  assert.equal(session.refreshToken, "rotated");
});

test("disconnect revokes both tokens and reports partial failure without exposing provider errors", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.href, issuer + "/oauth2/revoke");
    assert.equal(init.method, "POST");
    requests.push(Object.fromEntries(init.body));
    return init.body.get("token") === "invalid" ? new Response("private reason", { status: 400 }) : new Response();
  });
  await revokeCoros({ ...connection(), refreshToken: "refresh" });
  assert.deepEqual(requests, [
    { client_id: "app", token: "refresh", token_type_hint: "refresh_token" },
    { client_id: "app", token: "token", token_type_hint: "access_token" },
  ]);
  await assert.rejects(revokeCoros({ ...connection(), refreshToken: "invalid" }),
    { message: "Could not revoke COROS access." });
  assert.equal(requests.length, 4);
});

test("a rotating COROS refresh token is committed before MCP use and a lost lease stops the request", async t => {
  const expired = () => ({ ...connection(), expiresAt: 0, refreshToken: "old", accessToken: "expired" });
  const saved = [];
  let queried = 0;
  mockProvider(t, () => {
    queried++;
    assert.deepEqual(saved, ["rotated"]);
    return text("Sport Records (0 records)");
  }, () => Response.json({ access_token: "token", refresh_token: "rotated", expires_in: 3600 }));
  await previewCoros(expired(), { saveCredentials: async next => { saved.push(next.refreshToken); } });
  const disconnected = expired();
  await assert.rejects(previewCoros(disconnected, {
    saveCredentials: async () => { throw new Error("lease ended"); },
  }), { code: "unavailable" });
  assert.equal(disconnected.accessToken, "expired");
  assert.equal(queried, 1);
});

test("COROS narrows a full page, expands a dense day, skips existing IDs and revisits in-progress workouts", async t => {
  const queries = [];
  const requested = [];
  let live = true;
  const session = (id, date) => id + ". Running — " + date +
    "\n   Duration: 0:25:45 | Distance: 5.2 km\n   labelId: " + id +
    " | sportType: 100 | startTimestamp: " + (Date.parse(date + "T10:00:00Z") / 1000 + id * 60);
  const daily = Array.from({ length: 12 }, (_, i) => session(i + 1, "2026-12-15"));
  mockProvider(t, (name, args) => {
    if (name === "querySportRecords") {
      queries.push([args.startDate, args.endDate, args.limit]);
      const rows = args.endDate === "20261214" ? [session(13, "2026-12-14")] : daily;
      return text(rows.slice(0, args.limit).join("\n"));
    }
    assert.equal(name, "queryActivityDetail");
    requested.push(args.labelId);
    return text(args.labelId === "3" && live ? "Status: in progress" : "Average Heart Rate: 142 bpm");
  }, undefined, ["queryActivityDetail", "queryActivitySummary"]);
  const seen = new Set(["2"]);
  const options = { since: new Date(2026, 11, 14), manual: false, seen: async key => seen.has(key) };
  const rows = await previewCoros(connection(), options);
  assert.deepEqual(queries, [
    ["20261214", "20261215", 10], ["20261215", "20261215", 10],
    ["20261215", "20261215", 20], ["20261214", "20261214", 10],
  ]);
  assert.equal(requested.includes("2"), false);
  assert.equal(rows.length, 11);
  for (const row of rows) seen.add(row.sourceId);
  assert.equal(seen.has("3"), false);
  requested.length = 0;
  live = false;
  const later = await previewCoros(connection(), options);
  assert.deepEqual(requested, ["3"]);
  assert.equal(later[0].sourceId, "3");
});

test("96 automatic checks in a day reuse persisted compact-list hashes and reserve at most 20 FIT files", async t => {
  const now = new Date(2026, 11, 15);
  t.mock.timers.enable({ apis: ["Date"], now });
  // Simulate persisted state outside the provider. Create a new connection
  // object on each poll so no process-local cache can make the test pass.
  const signatures = new Map();
  let reserved = 0, downloaded = 0, poll = 0;
  const options = {
    manual: false,
    daySeen: async (date, signature) => signatures.get(date) === signature,
    markDaySeen: async (date, signature) => { signatures.set(date, signature); },
    reserveDownloads: async count => {
      if (reserved + count > 20) return false;
      reserved += count;
      return true;
    },
  };
  const encoder = new Encoder();
  const startTime = Utils.convertDateToDateTime(now);
  encoder.writeMesg({ mesgNum: Profile.MesgNum.SESSION, sport: "cycling", startTime, totalTimerTime: 600 });
  const blob = Buffer.from(encoder.close()).toString("base64");
  mockProvider(t, (name, args) => {
    if (name === "querySportRecords") {
      // A stable listing for the first half-day, then a changing listing.
      return text("1. Cycling — 2026-12-15\n   Distance: " + Math.max(1, poll - 46) + " km");
    }
    assert.equal(name, "downloadActivityFitFiles");
    downloaded += args.limit;
    assert.ok(downloaded <= reserved);
    return [{ type: "resource", resource: { uri: "https://example.org/ride.fit", blob } }];
  });
  for (; poll < 96; poll++) {
    const request = previewCoros(connection(), { ...options, until: new Date() });
    if (poll >= 67) await assert.rejects(request, { code: "quota" });
    else await request;
    if (poll === 47) assert.equal(downloaded, 1);
    t.mock.timers.tick(15 * 60_000);
  }
  assert.equal(downloaded, 20);
  assert.equal(reserved, 20);
  assert.match(signatures.get("2026-12-15"), /^[a-f0-9]{64}$/);
});

test("a bad COROS workout does not block another, and diagnostics never expose provider bodies", async t => {
  const saved = [];
  mockProvider(t, (name, args) => {
    if (name === "querySportRecords") return text(
      "1. Running — 2026-12-15\n   labelId: bad | sportType: 100\n" +
      "2. Cycling — 2026-12-15\n   labelId: good | sportType: 200 | startTimestamp: 1797337200\n  Duration: 23:50");
    if (name === "getActivityDetail") return text("Activity details");
    assert.equal(name, "downloadActivityFitFiles");
    assert.equal(args.labelId, "bad");
    return text("private diagnostics");
  });
  await assert.rejects(previewCoros(connection(), {
    manual: false, reserveDownloads: async () => true, onWorkout: async row => saved.push(row.sourceId),
  }), error => error instanceof ProviderError && error.message === "invalid_response");
  assert.deepEqual(saved, ["good"]);
});

test("COROS Retry-After reaches the runner without the MCP error body", async t => {
  mockProvider(t, () => new Response("private provider body", { status: 429, headers: { "Retry-After": "125" } }));
  await assert.rejects(previewCoros(connection()), error =>
    error instanceof ProviderError && error.code === "rate_limit" && error.retryAfterMs === 125000);
});

test("complete ID-less COROS summaries use start keys and skip FIT, including an unfinished sibling", async t => {
  const start = Date.parse("2026-12-15T11:25:00Z") / 1000;
  mockProvider(t, name => {
    assert.equal(name, "querySportRecords");
    return text("1. Running — 2026-12-15\n   Duration: 0:22:20 | Distance: 4.40 km\n" +
      "   startTimestamp: " + start + " | endTimestamp: " + (start + 1340) +
      "\n2. Swimming — 2026-12-15\n   Status: in progress");
  });
  const checked = [];
  const rows = await previewCoros(connection(), {
    manual: false, seen: async key => { checked.push(key); return false; },
    daySeen: async () => false, markDaySeen: async () => {},
    reserveDownloads: async () => assert.fail("Complete summaries do not consume FIT quota"),
  });
  assert.deepEqual(checked, ["2026-12-15T11:25:00Z"]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].distanceMeters, 4400);
});

test("a compact day that reaches the 10-file cap does not download identical files on the next poll", async t => {
  let signature, requests = 0;
  const records = Array.from({ length: 12 }, (_, i) => (i + 1) + ". Rowing — 2026-12-15\n Duration: 0:10:00");
  mockProvider(t, (name, args) => {
    if (name === "querySportRecords") return text(records.slice(0, args.limit).join("\n"));
    assert.equal(name, "downloadActivityFitFiles");
    assert.equal(args.limit, 10);
    requests++;
    return Array.from({ length: args.limit }, (_, i) => {
      const encoder = new Encoder();
      const startTime = Utils.convertDateToDateTime(new Date("2026-12-15T12:00:00Z")) + 600 * i;
      encoder.writeMesg({ mesgNum: Profile.MesgNum.SESSION, sport: "rowing", startTime, totalTimerTime: 600 });
      const blob = Buffer.from(encoder.close()).toString("base64");
      return { type: "resource", resource: { uri: "https://example.org/row.fit", blob } };
    });
  });
  const options = {
    manual: false, since: new Date(2026, 11, 15),
    daySeen: async (_, digest) => digest === signature,
    markDaySeen: async (_, digest) => { signature = digest; },
    reserveDownloads: async count => count === 10,
  };
  assert.equal((await previewCoros(connection(), options)).length, 10);
  assert.equal((await previewCoros(connection(), options)).length, 0);
  assert.equal(requests, 1);
});
