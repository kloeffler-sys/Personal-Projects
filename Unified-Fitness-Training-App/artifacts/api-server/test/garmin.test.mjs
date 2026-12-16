import assert from "node:assert/strict";
import test from "node:test";
import { connectGarmin, GarminError, previewGarmin } from "../src/lib/garmin.ts";

const expiration = Math.floor(Date.now() / 1000) + 3600;
const makeToken = exp => "header." + Buffer.from(JSON.stringify({ exp })).toString("base64url") + ".signature";
const connection = { token: makeToken(expiration), expiresAt: expiration * 1000 };

test("Garmin exchanges only the supplied key for a raw JWT and retains no key", async t => {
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
  const rows = await previewGarmin({ ...connection, expiresAt: local.getTime() + 1800_000 });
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

test("expired Garmin credentials stop before fetch, empty history is allowed, unexpected responses fail closed", async t => {
  const replies = [[], { error: "private-value" }, [{ activityId: 3, startTimeLocal: "invalid" }]];
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json(replies.shift()));
  await assert.rejects(previewGarmin({ ...connection, expiresAt: 0 }), e => e.status === 401);
  assert.equal(mock.mock.callCount(), 0);
  assert.deepEqual(await previewGarmin(connection), []);
  for (let i = 0; i < 2; i++) {
    await assert.rejects(previewGarmin(connection), e => e instanceof GarminError && e.status === 502 && !e.message.includes("private-value"));
  }
});
