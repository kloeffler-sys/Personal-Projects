import assert from "node:assert/strict";
import test from "node:test";
import { connectGarmin, GarminError } from "../src/lib/garmin.ts";
import { fetchWorkouts, ProviderError } from "../src/lib/device-providers.ts";

const expiration = Math.floor(Date.now() / 1000) + 3600;
const makeToken = exp => "header." + Buffer.from(JSON.stringify({ exp })).toString("base64url") + ".signature";
const connection = { key: "sample-key", token: makeToken(expiration), expiresAt: expiration * 1000 };

async function collect(credentials, options = {}) {
  const rows = [];
  await fetchWorkouts("garmin", credentials, {
    since: new Date(Date.now() - 7 * 86400_000), until: new Date(), manual: true,
    saveCredentials: async () => {}, seen: async () => false, onWorkout: async row => rows.push(row), ...options,
  });
  return rows;
}

test("Garmin exchanges a key for a JWT and returns both credentials for encrypted storage", async t => {
  const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token");
    assert.equal(options.method, "POST");
    assert.deepEqual(options.headers, { Authorization: "ApiKey sample-key", Accept: "*/*" });
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.body, undefined);
    return new Response(connection.token + "\n");
  });
  assert.deepEqual(await connectGarmin("  sample-key "), connection);
  await assert.rejects(connectGarmin("invalid\nkey"), e => e instanceof GarminError && e.status === 400);
  await assert.rejects(connectGarmin(""), e => e instanceof GarminError && e.status === 400);
  assert.equal(mock.mock.callCount(), 1);
});

test("Garmin requests seven inclusive local dates and strips location and profile data", async t => {
  const local = new Date(2026, 2, 3, 12);
  t.mock.timers.enable({ apis: ["Date"], now: local.getTime() });
  const activity = {
    activityId: 17800000001, activityName: "Morning run", activityType: { typeKey: "treadmill_running", typeId: 18 },
    startTimeLocal: "2026-03-02 23:45:00", startTimeGMT: "2026-03-03 05:45:00",
    distance: 3550.123, duration: 1260.99, elapsedDuration: 1350.4, movingDuration: 1232.51,
    elevationGain: 35.76, averageHR: 145.5, maxHR: 170,
    startLatitude: 48.24, startLongitude: -60.11, ownerFullName: "private", ownerId: 52,
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const request = new URL(url);
    assert.equal(request.origin, "https://personal.connectapi.garmin.com");
    assert.equal(request.pathname, "/activitylist-service/activities/search/activities");
    assert.deepEqual(Object.fromEntries(request.searchParams), {
      start: "0", limit: "10", sortOrder: "desc", startDate: "2026-02-25", endDate: "2026-03-03",
    });
    assert.equal(options.method, "GET");
    assert.deepEqual(options.headers, { Accept: "application/json", Authorization: "Bearer " + connection.token });
    assert.equal(options.redirect, "error");
    return Response.json(Array.from({ length: 15 }, (_, i) => ({ ...activity, activityId: activity.activityId + i })));
  });
  const rows = await collect({ ...connection, expiresAt: local.getTime() + 1800_000 });
  assert.equal(rows.length, 10);
  assert.deepEqual(rows[0], {
    sourceId: "17800000001", startTime: "2026-03-03T05:45:00Z", date: "2026-03-02", sportLabel: "treadmill_running",
    name: "Morning run", durationSeconds: 1261, distanceMeters: 3550.123, elevationMeters: 35.76,
    avgHr: 145.5, maxHr: 170, treadmill: true,
  });
});

test("Garmin never forwards provider error bodies, keys, invalid tokens or network diagnostics", async t => {
  const responses = [
    new Response("private-value", { status: 401 }),
    new Response("private-value", { status: 429 }),
    new Response("private-value", { status: 502 }),
    new Response(makeToken(0)),
    new Response("private-value"),
    new Response("x".repeat(17000)),
  ];
  t.mock.method(globalThis, "fetch", async () => {
    if (responses.length) return responses.shift();
    throw new Error("private-value");
  });
  for (const status of [401, 429, 502, 502, 502, 502, 502]) {
    await assert.rejects(connectGarmin("private-value"), e =>
      e instanceof GarminError && e.status === status && !e.message.includes("private-value"));
  }
});

test("empty Garmin history is allowed and unexpected responses fail closed", async t => {
  const replies = [[], { error: "private-value" }, [{ activityId: 3, startTimeLocal: "invalid" }]];
  t.mock.method(globalThis, "fetch", async () => Response.json(replies.shift()));
  assert.deepEqual(await collect(connection), []);
  for (let i = 0; i < 2; i++) {
    await assert.rejects(collect(connection), e => e instanceof ProviderError && e.code === "invalid_response" && !e.message.includes("private-value"));
  }
});

test("Garmin reuses a valid token, exchanges near expiry and persists a replacement before using it", async t => {
  const now = new Date("2026-12-15T12:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const current = { ...connection, expiresAt: +now + 120_000 };
  let exchanges = 0;
  const nextToken = makeToken(+now / 1000 + 3600);
  const saved = [];
  const tokens = [];
  t.mock.method(globalThis, "fetch", async (_, init) => {
    if (init.method === "POST") {
      exchanges++;
      assert.equal(init.headers.Authorization, "ApiKey sample-key");
      return new Response(nextToken);
    }
    tokens.push(init.headers.Authorization);
    if (exchanges) assert.equal(saved.at(-1).token, nextToken);
    return Response.json([]);
  });
  const options = { manual: false, saveCredentials: async value => { saved.push(value); } };
  await collect(current, options);
  assert.equal(exchanges, 0);
  t.mock.timers.tick(61_000);
  await collect(current, options);
  await collect(current, options);
  assert.equal(exchanges, 1);
  assert.equal(saved[0].key, "sample-key");
  assert.deepEqual(tokens, ["Bearer " + connection.token, "Bearer " + nextToken, "Bearer " + nextToken]);
});

test("a Garmin 401 retries just once and only an explicitly rejected key needs reconnection", async t => {
  const token = makeToken(expiration + 3600);
  const calls = [];
  const replies = [
    [401], [200, token], [200, "[]"],
    [401], [200, token], [401],
    [401], [403],
  ];
  t.mock.method(globalThis, "fetch", async (_, init) => {
    calls.push(init.method);
    const [status, body = "private diagnostics"] = replies.shift();
    return new Response(body, { status });
  });
  assert.deepEqual(await collect({ ...connection }), []);
  await assert.rejects(collect({ ...connection }), { code: "unavailable" });
  await assert.rejects(collect({ ...connection }), { code: "reconnect" });
  assert.deepEqual(calls, ["GET", "POST", "GET", "GET", "POST", "GET", "GET", "POST"]);
});

test("Garmin follows paging offsets, skips seen IDs, and does not lose good rows to malformed summaries", async t => {
  const now = new Date(2026, 10, 4, 12);
  t.mock.timers.enable({ apis: ["Date"], now });
  const listed = Array.from({ length: 23 }, (_, i) => ({
    activityId: i + 1, startTimeLocal: "2026-11-03 10:25:01", startTimeGMT: "2026-11-03 16:25:01",
    duration: 61, distance: 225, activityType: { typeKey: "running" },
  }));
  listed[2].duration = -1;
  const offsets = [];
  t.mock.method(globalThis, "fetch", async url => {
    const query = new URL(url).searchParams;
    const offset = Number(query.get("start"));
    offsets.push(offset);
    assert.equal(query.get("limit"), "10");
    assert.equal(query.get("startDate"), "2026-10-05");
    assert.equal(query.get("endDate"), "2026-11-04");
    return Response.json(listed.slice(offset, offset + 10));
  });
  const rows = await collect({ ...connection, expiresAt: +now + 3600_000 }, {
    manual: false, since: new Date(2026, 9, 5), seen: async key => key === "11",
  });
  assert.deepEqual(offsets, [0, 10, 20]);
  assert.deepEqual(rows.map(r => r.sourceId), listed.filter(r => ![3, 11].includes(r.activityId)).map(r => String(r.activityId)));
});

test("Garmin honors numeric and HTTP-date Retry-After for both API calls and key exchange", async t => {
  const now = new Date("2026-12-01T12:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const limits = ["65", new Date(+now + 91000).toUTCString()];
  t.mock.method(globalThis, "fetch", async () => new Response("private diagnostics", {
    status: 429, headers: { "Retry-After": limits.shift() },
  }));
  await assert.rejects(collect({ ...connection, expiresAt: +now + 3600_000 }), { code: "rate_limit", retryAfterMs: 65000 });
  await assert.rejects(collect({ ...connection, expiresAt: 0 }), { code: "rate_limit", retryAfterMs: 91000 });
});
