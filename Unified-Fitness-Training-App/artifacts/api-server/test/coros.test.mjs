// Mock every HTTP request. No accounts, registrations, or credentials are needed.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { Encoder, Profile, Utils } from "@garmin/fitsdk";
import { startConnection, finishConnection, previewCoros, revokeCoros } from "../src/lib/coros.ts";

const issuer = "https://mcpus.coros.com";
const callback = "http://127.0.0.1:4000/api/coros/callback";
const connection = () => ({ issuer, clientId: "app", accessToken: "token", expiresAt: Date.now() + 3600000 });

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
function mockProvider(t, tools, refresh) {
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
    assert.equal(method, "tools/call");
    return rpc({ content: tools(params.name, params.arguments) });
  });
}

test("reads the past week in the account timezone and skips unfinished sessions without downloading FIT", async t => {
  const start = Date.parse("2026-12-15T00:25:00Z") / 1000;
  mockProvider(t, (name, args) => {
    if (name === "querySportRecords") {
      assert.deepEqual(args, { limit: 10 });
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
