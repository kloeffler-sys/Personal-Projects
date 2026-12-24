// Every HTTP request in this suite is intercepted. All FIT data is synthetic.
import assert from "node:assert/strict";
import test from "node:test";
import { Encoder, Profile, Utils } from "@garmin/fitsdk";
import { zipSync } from "fflate";
import { fetchRecording, fetchWorkouts } from "../src/lib/device-providers.ts";

const startTime = new Date("2026-03-03T00:01:00Z");
function fit(offset = 0, heartRate = 155) {
  const encoder = new Encoder();
  const start = Utils.convertDateToDateTime(startTime) + offset;
  for (let i = 0; i <= 2; i++) {
    encoder.writeMesg({
      mesgNum: Profile.MesgNum.RECORD, timestamp: start + i, heartRate: heartRate + i,
      positionLat: 123456, positionLong: 876543, distance: i * 3,
    });
  }
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.SESSION, sport: "running", startTime: start,
    totalElapsedTime: 2, totalTimerTime: 2, totalDistance: 6,
  });
  return encoder.close();
}

const archive = () => zipSync({ "README.txt": new Uint8Array(50), "activity/123.FIT": fit() });
const garmin = (options = {}) => fetchRecording("garmin", {
  expiresAt: +startTime + 3600_000, token: "old", key: "sample",
}, { key: "123", startTime, saveCredentials: async () => {}, ...options });

test("Garmin downloads by receipt ID and retries a 401 only after renewing and saving the token", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: startTime });
  const token = "header." + Buffer.from(JSON.stringify({ exp: +startTime / 1000 + 5000 })).toString("base64url") + ".sig";
  const events = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.redirect, "error");
    events.push(init.headers.Authorization);
    if (init.method === "POST") return new Response(token);
    assert.equal(url, "https://personal.connectapi.garmin.com/download-service/files/activity/123");
    if (events.length === 1) return new Response(null, { status: 401 });
    return new Response(archive());
  });
  const recording = await garmin({ saveCredentials: async value => events.push("save " + value.token) });
  assert.deepEqual(events, ["Bearer old", "ApiKey sample", "save " + token, "Bearer " + token]);
  assert.deepEqual(recording.readings.heartRate, [155, 156, 157]);
  assert.doesNotMatch(JSON.stringify(recording), /position|123456|876543/i);
});

test("Garmin marker uses GMT within two seconds, across a local date boundary", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: startTime });
  const downloads = [];
  let second = 2;
  t.mock.method(globalThis, "fetch", async url => {
    if (url.includes("/download-service/")) {
      downloads.push(url.split("/").at(-1));
      return new Response(archive());
    }
    return Response.json([3, second].map((s, i) => ({
      activityId: 500 + i, startTimeLocal: "2026-03-02 18:01:00", startTimeGMT: "2026-03-03 00:01:0" + s, duration: 2,
    })));
  });
  assert.ok(await garmin({ key: undefined }));
  second = 4;
  assert.equal(await garmin({ key: undefined }), null);
  assert.deepEqual(downloads, ["501"]);
});

test("Garmin 404 or no FIT is definitive, but damaged ZIPs, corrupt FIT, throttling and outages can retry", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: startTime });
  const responses = [
    new Response(null, { status: 404 }),
    new Response(zipSync({ "info.txt": new Uint8Array(20) })),
    new Response(archive().slice(0, -5)),
    new Response(zipSync({ "123.fit": new Uint8Array(20) })),
    new Response("private", { status: 429, headers: { "Retry-After": "75" } }),
    new Response("private", { status: 500 }),
  ];
  t.mock.method(globalThis, "fetch", async () => responses.shift());
  assert.equal(await garmin(), null);
  assert.equal(await garmin(), null);
  await assert.rejects(garmin(), { code: "invalid_response" });
  await assert.rejects(garmin(), { code: "invalid_response" });
  await assert.rejects(garmin(), { code: "rate_limit", retryAfterMs: 75000 });
  await assert.rejects(garmin(), { code: "unavailable" });
});

test("Garmin stops at the ZIP byte limit without relying on Content-Length", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: startTime });
  const chunk = new Uint8Array(1024 * 1024);
  let cancelled = false, reads = 0;
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    pull(controller) {
      if (++reads === 30) controller.close();
      else controller.enqueue(chunk);
    },
    cancel() { cancelled = true; },
  })));
  await assert.rejects(garmin(), { code: "unavailable" });
  assert.equal(cancelled, true);
  assert.ok(reads < 30);
});

test("Garmin stops inflating after 64 MiB even when both size fields claim only 128 bytes", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: startTime });
  const bytes = Buffer.from(zipSync({ "123.fit": new Uint8Array(64 * 1024 * 1024 + 1) }, { level: 1 }));
  bytes.writeUInt32LE(128, 22);
  const directory = bytes.readUInt32LE(bytes.length - 6);
  bytes.writeUInt32LE(128, directory + 24);
  t.mock.method(globalThis, "fetch", async () => new Response(bytes));
  await assert.rejects(garmin(), { code: "invalid_response" });
});

const issuer = "https://mcpus.coros.com";
const coros = () => ({ issuer, clientId: "app", accessToken: "fake", expiresAt: +startTime + 3600_000 });
const readCoros = (options = {}, connection = coros()) => fetchRecording("coros", connection, {
  startTime, saveCredentials: async () => {}, reserveDownloads: async () => true, ...options,
});
const resource = (offset, hr) => ({
  type: "resource", resource: { uri: "file:///ignore.fit", blob: Buffer.from(fit(offset, hr)).toString("base64") },
});
const row = (n, fields) => n + ". Running — 2026-03-02\n    " + fields;
const seconds = +startTime / 1000;

function provider(t, list, download) {
  t.mock.timers.enable({ apis: ["Date"], now: startTime });
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.origin, issuer);
    if (url.pathname === "/oauth2/token") {
      assert.equal(init.body.get("refresh_token"), "old");
      return Response.json({ access_token: "fake", refresh_token: "rotated" });
    }
    assert.equal(url.pathname, "/mcp");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fake");
    if (init.method === "GET") return new Response(null, { status: 405 });
    const { method, id, params } = JSON.parse(init.body);
    const rpc = result => Response.json({ jsonrpc: "2.0", id, result });
    if (method === "initialize") return rpc({
      protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "sample", version: "1" },
    });
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    if (method === "tools/list") return rpc({ tools: [] });
    assert.equal(method, "tools/call");
    if (params.name === "querySportRecords") return rpc({ content: [{ type: "text", text: list(params.arguments) }] });
    assert.equal(params.name, "downloadActivityFitFiles");
    const content = download(params.arguments);
    return content instanceof Response ? content : rpc({ content });
  });
}

test("COROS obtains sportType from three dates, prefers the receipt ID and saves the rotating token before use", async t => {
  const actions = [];
  provider(t, args => {
    assert.deepEqual([args.startDate, args.endDate], ["20260302", "20260304"]);
    actions.push("list");
    return row(1, "labelId: other | sportType: 201 | startTimestamp: " + seconds) + "\n" +
      row(2, "labelId: 987654321000000001 | sportType: 100");
  }, args => {
    actions.push(args);
    return [resource(0, 140)];
  });
  const recording = await readCoros({
    key: "987654321000000001",
    saveCredentials: async credentials => actions.push(credentials.refreshToken),
    reserveDownloads: async count => { actions.push(count); return true; },
  }, { ...coros(), expiresAt: 0, refreshToken: "old" });
  assert.deepEqual(recording.readings.heartRate, [140, 141, 142]);
  assert.deepEqual(actions, ["rotated", "list", 1, { labelId: "987654321000000001", sportType: 100 }]);
});

test("COROS notes marker matches within two seconds, skips unrelated timestamps and honors the page limit", async t => {
  let delta = 2;
  const downloads = [];
  provider(t, () => row(1, "labelId: match | sportType: 100 | startTimestamp: " + (seconds + delta)), args => {
    downloads.push(args);
    return [resource(2, 145)];
  });
  await assert.rejects(readCoros({ reserveDownloads: async () => false }), { code: "quota" });
  assert.deepEqual((await readCoros()).readings.heartRate, [145, 146, 147]);
  delta = 3;
  assert.equal(await readCoros(), null);
  assert.deepEqual(downloads, [{ labelId: "match", sportType: 100 }]);
});

test("COROS compact day reserves all files and identifies the matching FIT session by its start", async t => {
  let reserved = 0;
  provider(t, () => row(1, "Duration: 0:00:02") + "\n" + row(2, "Duration: 0:00:02"), args => {
    assert.deepEqual(args, { startDate: "20260302", endDate: "20260302", limit: 2 });
    assert.equal(reserved, 2);
    return [resource(-60, 90), resource(-1, 150)];
  });
  const recording = await readCoros({ reserveDownloads: async count => { reserved += count; return true; } });
  assert.deepEqual(recording.readings.heartRate, [150, 151, 152]);
});

test("COROS sync reuses a downloaded summary file, and preview also reserves quota", async t => {
  let downloads = 0;
  provider(t, () => row(1, "Duration: 0:00:02"), () => { downloads++; return [resource(0, 157)]; });
  const saved = [];
  const options = {
    since: startTime, until: startTime, seen: async () => false, daySeen: async () => false,
    markDaySeen: async () => {}, onWorkout: async row => saved.push(row),
  };
  await fetchWorkouts("coros", coros(), { ...options, reserveDownloads: async count => count === 1 });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].durationSeconds, 2);
  assert.deepEqual(saved[0].recording.readings.heartRate, [157, 158, 159]);
  await assert.rejects(fetchWorkouts("coros", coros(), {
    ...options, manual: true, reserveDownloads: async () => false,
  }), { code: "quota" });
  assert.equal(downloads, 1);
});

test("COROS page failures remain retryable and preserve Retry-After", async t => {
  const responses = [
    new Response("private", { status: 429, headers: { "Retry-After": "17" } }),
    [{ type: "text", text: "unexpected tool response" }],
  ];
  provider(t, () => row(1, "labelId: run | sportType: 100"), () => responses.shift());
  await assert.rejects(readCoros({ key: "run" }), { code: "rate_limit", retryAfterMs: 17000 });
  await assert.rejects(readCoros({ key: "run" }), { code: "invalid_response" });
});
