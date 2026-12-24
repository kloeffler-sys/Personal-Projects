import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Encoder, Profile, Utils } from "@garmin/fitsdk";
import { zipSync } from "fflate";

const data = {
  version: 1, stats: { averageHeartRate: 140, maxHeartRate: 150 }, splitType: "laps",
  laps: [{ start: 0, duration: 2, distance: 5 }],
  readings: { time: [0, 1, 2], distance: [0, 2, 5], heartRate: [130, 140, 150], speed: [null, 2, 3],
    cadence: [160, 165, 170], elevation: [10, 11, 12], power: [null, null, null], breaks: [2] },
};

function tinyDetection(sport) {
  return { detection: { version: 1, sport, maxHeartRate: null, reliable: true, pattern: "Not clear",
    suggestedType: null, repeats: [], blocks: [], reasons: ["noMax"] } };
}

const date = "2026-12-04";
const start = date + "T11:00:00Z";
const run = { date, type: "Easy", distanceMiles: 3, durationSeconds: 1600 };
const marker = name => "Imported from " + name + " · " + start;

function archive() {
  const encoder = new Encoder();
  const timestamp = Utils.convertDateToDateTime(new Date(start));
  for (let i = 0; i < 3; i++) encoder.writeMesg({
    mesgNum: Profile.MesgNum.RECORD, timestamp: timestamp + i, heartRate: 142 + i, positionLat: 999991, positionLong: 999992,
  });
  encoder.writeMesg({ mesgNum: Profile.MesgNum.SESSION, startTime: timestamp, sport: "running", totalTimerTime: 2 });
  return zipSync({ "synthetic.fit": encoder.close() });
}

// Inside the disposable database only. All provider HTTP calls are intercepted.
export async function testRecordings(parent, { pool, api, a, b, outfile }) {
  await parent.test("private watch recordings", async t => {
    t.mock.property(process, "env", { ...process.env, UFT_CREDENTIAL_KEY: randomBytes(32).toString("base64") });
    const local = globalThis.fetch;
    const calls = [];
    let provider;
    t.mock.method(globalThis, "fetch", async (input, init) => {
      const url = new URL(input);
      if (url.hostname === "127.0.0.1") return local(input, init);
      calls.push(url.pathname);
      assert.equal(url.origin, "https://personal.connectapi.garmin.com");
      return provider(url);
    });
    const { sync, recordings, ProviderError } = api;
    const request = async (who, path, method = "GET", body, status = 200) => {
      const res = await who(path, { method, body: JSON.stringify(body) });
      assert.equal(res.status, status, method + " " + path);
      assert.equal(res.headers.get("cache-control"), "no-store");
      if (status !== 204) return res.json();
    };
    const get = path => request(b, path);
    const post = (path, body = {}, status = 200) => request(b, path, "POST", body, status);
    const user = (await get("auth/me")).id;
    const query = async (sql, ...params) => (await pool.query(sql, params)).rows;
    const table = name => query("SELECT * FROM " + name + " WHERE user_id=$1", user);
    const rows = () => table("workout_recordings");
    const path = (kind, id) => "devices/recordings/" + kind + "/" + id;
    const key = { key: "fake-key", token: "fake-token", expiresAt: Date.now() + 3600_000 };
    const connection = async provider => (await table("device_connections")).find(row => row.provider === provider);
    const clean = async () => {
      for (const name of ["device_connections", "device_activities", "device_downloads", "runs", "training_activities", "lift_sessions"]) {
        await query("DELETE FROM " + name + " WHERE user_id=$1", user);
      }
    };
    t.afterEach(clean);

    await t.test("file uploads are scoped to the owner, skip provider requests and cascade on deletion", async () => {
      for (const [kind, route, body] of [
        ["run", "runs", run],
        ["lift", "lift-sessions", { date, name: "Strength" }],
        ["activity", "training-activities", { date, activityType: "cycling", durationMinutes: 12 }],
      ]) {
        const { id } = await post(route, body, 201);
        const url = path(kind, id);
        assert.deepEqual(await get(url), { status: "not_from_watch" });
        assert.deepEqual(await post(url + "/load"), { status: "not_from_watch" });
        await request(a, url + "/file", "POST", data, 404);
        await request(a, url + "/load", "POST", {}, 404);
        const before = await get(route + "/" + id);
        const ready = { status: "ready", recording: data, provider: "file",
          ...kind === "lift" ? {} : tinyDetection(kind === "run" ? "run" : "cycling") };
        assert.deepEqual(await post(url + "/file", data), ready);
        assert.deepEqual(await get(url), ready);
        assert.deepEqual(await post(url + "/load"), ready);
        await request(a, url, "GET", undefined, 404);
        assert.deepEqual(await get(route + "/" + id), before);
        for (const summary of [route, "calendar?year=2026&month=12", "dashboard", "stats/runs", "stats/lifts", "plans"]) {
          assert.doesNotMatch(JSON.stringify(await get(summary)), /"readings"|"recording"|"breaks"|"detection"/);
        }
        await request(b, route + "/" + id, "DELETE", undefined, 204);
        await request(b, url, "GET", undefined, 404);
        assert.deepEqual(await rows(), []);
      }
      assert.equal(calls.length, 0);
    });

    await t.test("Strava titles and markers below the first line do not initiate a provider lookup", async () => {
      for (const [strava, notes] of [["12", marker("Garmin")], [null, "Workout\n" + marker("COROS")]]) {
        const [{ id }] = await query(`INSERT INTO runs(user_id,date,strava_id,notes,distance_miles,duration_seconds)
          VALUES ($1,$2,$3,$4,2,600) RETURNING id`, user, date, strava, notes);
        assert.equal((await get(path("run", id))).status, "not_from_watch");
        assert.equal((await post(path("run", id) + "/load")).status, "not_from_watch");
      }
      assert.equal(calls.length, 0);
    });

    await t.test("recording validation enforces compact numeric arrays, ranges, order and an isolated 1 MB limit", async () => {
      const { id } = await post("runs", run, 201);
      const file = path("run", id) + "/file";
      for (const invalid of [
        { distance: [0, 5, 3] }, { distance: [4, null, 2] }, { heartRate: [140, 251, null] },
        { power: [-1, 150, 200] }, { cadence: [2, 4] }, { time: [0, 2, 1] }, { time: [0, 1, 1] },
        { breaks: [0] }, { breaks: [1, 3] }, { breaks: [2, 1] }, { latitude: [1, 2, 3] },
        { speed: ["0", 1, 2] }, { elevation: [null, null, 30000] },
      ]) await post(file, { ...data, readings: { ...data.readings, ...invalid } }, 400);
      for (const invalid of [
        { version: 2 }, { positionLat: 99 }, { stats: { longitude: 99 } }, { stats: { averageHeartRate: 0 } },
        { laps: [{ start: 1, duration: 1 }, { start: 0, duration: 1 }] },
        { laps: [{ ...data.laps[0], positionLong: 1 }] },
      ]) await post(file, { ...data, ...invalid }, 400);
      const readings = n => Object.fromEntries(Object.keys(data.readings).map(k => [
        k, k === "breaks" ? [] : Array.from({ length: n }, (_, i) => k === "time" ? i + 0.123 : 111.123),
      ]));
      await post(file, { ...data, readings: readings(2001) }, 400);
      const large = { ...data, readings: readings(2000) };
      assert.ok(JSON.stringify(large).length > 102400);
      const tooBig = await b(file, { method: "POST", body: JSON.stringify({ ...large, extra: "x".repeat(1024 * 1024) }) });
      assert.equal(tooBig.status, 413);
      const normal = await b("runs", { method: "POST", body: JSON.stringify(large) });
      assert.equal(normal.status, 413);
      assert.deepEqual(await rows(), []);
      assert.deepEqual((await post(file, large)).recording, large);
    });

    await t.test("edited marker-only import, simultaneous page loads, no sync changes and offline reuse after disconnect", async () => {
      const entry = await post("runs", { ...run, notes: marker("Garmin") }, 201);
      const url = path("run", entry.id);
      assert.deepEqual(await get(url), { status: "not_connected", provider: "garmin" });
      const edited = await request(b, "runs/" + entry.id, "PATCH", {
        updatedAt: entry.updatedAt, date: "2026-02-02", distanceMiles: 12, durationSeconds: 5500, notes: "Private",
      });
      await sync.connectDevice(user, "garmin", key);
      const before = await connection("garmin");
      assert.deepEqual(await get(url), { status: "can_load", provider: "garmin" });
      const initial = calls.length;
      const entered = Promise.withResolvers(), resume = Promise.withResolvers();
      provider = async u => {
        if (u.pathname.includes("activitylist")) {
          assert.equal(u.searchParams.get("startDate"), "2026-12-03");
          return Response.json([{ activityId: 123, startTimeGMT: date + " 11:00:02", startTimeLocal: date + " 05:00:02", duration: 1600 }]);
        }
        assert.equal(u.pathname, "/download-service/files/activity/123");
        entered.resolve();
        await resume.promise;
        return new Response(archive());
      };
      const load = post(url + "/load");
      await Promise.race([entered.promise, load.then(r => assert.fail(JSON.stringify(r)))]);
      try {
        assert.equal((await post(url + "/load")).status, "busy");
        assert.equal((await sync.syncConnection(user, "garmin", "sync", async () => assert.fail("already leased"))).skipped, true);
      } finally { resume.resolve(); }
      const ready = await load;
      assert.equal(ready.status, "ready");
      assert.deepEqual(ready.recording.readings.heartRate, [142, 143, 144]);
      assert.equal(calls.length, initial + 2);
      assert.deepEqual(await connection("garmin"), before);
      assert.deepEqual(await get("runs/" + entry.id), edited);
      assert.doesNotMatch(JSON.stringify(await rows()), /position|999991|999992/i);
      await sync.disconnectDevice(user, "garmin");
      assert.deepEqual(await get(url), ready);
      assert.deepEqual(await post(url + "/load"), ready);
      assert.equal(calls.length, initial + 2);
    });

    await t.test("receipt ID wins over an edited log, retryable errors are not cached, 404 is cached until a file is added", async () => {
      await sync.connectDevice(user, "garmin", key);
      const session = { sourceId: "321", date, startTime: start, sport: "run", sportLabel: "Running", durationSeconds: 600, distanceMeters: 1200 };
      await sync.savePreview(user, "garmin", session);
      const [saved] = await get("runs");
      const url = path("run", saved.id);
      const edited = await request(b, "runs/" + saved.id, "PATCH", {
        updatedAt: saved.updatedAt, date: "2025-08-10", distanceMiles: 8.8, notes: "Updated",
      });
      const before = await connection("garmin");
      const initial = calls.length;
      provider = () => new Response("private response", { status: 500 });
      assert.deepEqual(await post(url + "/load"), { status: "error", provider: "garmin" });
      assert.deepEqual(await rows(), []);
      provider = () => new Response(null, { status: 429, headers: { "Retry-After": "80" } });
      assert.deepEqual(await post(url + "/load"), { status: "error", provider: "garmin", retryAfter: 80 });
      assert.ok((await post(url + "/load")).retryAfter >= 78);
      assert.equal(calls.length, initial + 2);
      const { recording_retry_at: retry, ...after } = await connection("garmin");
      assert.ok(retry > new Date());
      assert.deepEqual({ ...after, recording_retry_at: null }, before);
      assert.deepEqual(await rows(), []);
      await query("UPDATE device_connections SET recording_retry_at=now()-interval '1 minute' WHERE user_id=$1", user);
      provider = () => new Response(null, { status: 404 });
      const none = { status: "none", provider: "garmin" };
      assert.deepEqual(await post(url + "/load"), none);
      assert.deepEqual(await get(url), none);
      assert.deepEqual(await post(url + "/load"), none);
      assert.deepEqual(calls.slice(initial), Array(3).fill("/download-service/files/activity/321"));
      assert.equal((await post(url + "/file", data)).status, "ready");
      assert.equal((await get(url)).provider, "file");
      assert.deepEqual(await get("runs/" + saved.id), edited);
    });

    await t.test("a sync holds the lease, rejection marks reconnect and a deleted workout cannot receive a late download", async () => {
      const { id } = await post("runs", { ...run, notes: marker("Garmin") }, 201);
      const url = path("run", id);
      const workout = { kind: "run", id };
      await sync.connectDevice(user, "garmin", key);
      const entered = Promise.withResolvers(), resume = Promise.withResolvers();
      const work = sync.syncConnection(user, "garmin", "sync", async () => {
        entered.resolve();
        await resume.promise;
      });
      await entered.promise;
      const initial = calls.length;
      try { assert.equal((await post(url + "/load")).status, "busy"); }
      finally { resume.resolve(); }
      assert.equal((await work).failed, false);
      const before = await connection("garmin");
      const rejected = await recordings.loadRecording(user, workout, async () => { throw new ProviderError("reconnect"); });
      assert.equal(rejected.status, "needs_reconnect");
      assert.deepEqual(await connection("garmin"), { ...before, status: "needs_reconnect" });
      assert.equal((await get(url)).status, "needs_reconnect");
      assert.equal(calls.length, initial);
      await sync.connectDevice(user, "garmin", key);
      const late = await recordings.loadRecording(user, workout, async () => {
        await request(b, "runs/" + id, "DELETE", undefined, 204);
        return data;
      });
      assert.equal(late, undefined);
      assert.deepEqual(await rows(), []);
    });

    await t.test("COROS sync reuses decoded FIT data, including seen workouts in a compact batch", async () => {
      const now = Date.parse(start);
      await sync.connectDevice(user, "coros", { accessToken: "first" }, new Date(now - 3600_000));
      const row = { date, startTime: start, sportLabel: "Cycling", durationSeconds: 500, distanceMeters: 1500 };
      const known = { ...row, sourceId: "123", startTime: new Date(now - 1800_000).toISOString(), sport: "cycling" };
      await sync.savePreview(user, "coros", known);
      const initial = calls.length;
      const result = await sync.syncConnection(user, "coros", "sync", async (_, __, opts) => {
        await opts.onWorkout({ ...known, recording: data });
        await opts.onWorkout({ ...row, recording: data });
      }, () => now);
      assert.equal(result.failed, false);
      assert.equal(result.added.length, 1);
      assert.equal((await rows()).length, 2);
      for (const { id, activityType } of await get("training-activities")) {
        const url = path("activity", id);
        assert.deepEqual(await get(url), { status: "ready", provider: "coros", recording: data,
          ...activityType === "cycling" ? tinyDetection("cycling") : {} });
        assert.equal((await post(url + "/load")).status, "ready");
      }
      assert.equal(calls.length, initial);
      assert.doesNotMatch(JSON.stringify(await table("device_activities")), /readings/);
    });

    await t.test("COROS page rotates the token under lease and shares rolling download counts across processes", async () => {
      let now = Date.parse(start);
      const clock = () => now;
      const { id } = await post("lift-sessions", { date, notes: marker("COROS") }, 201);
      const target = { kind: "lift", id };
      const fresh = { accessToken: "renewed", refreshToken: "new" };
      await sync.connectDevice(user, "coros", { accessToken: "expired", refreshToken: "old" }, new Date(now));
      const reserved = [];
      await sync.syncConnection(user, "coros", "sync", async (_, __, options) => {
        reserved.push(await options.reserveDownloads(20), await options.reserveDownloads(1));
      }, clock);
      assert.deepEqual(reserved, [true, false]);
      const current = await connection("coros");
      const observed = [];
      const result = await recordings.loadRecording(user, target, async (name, old, opts) => {
        observed.push(name, old.refreshToken, opts.key, +opts.startTime);
        await opts.saveCredentials(fresh);
        const during = await connection("coros");
        observed.push(!!during.lease_id, await api.keys.unseal(user, name, during.credentials));
        observed.push((await sync.syncConnection(user, name, "preview", async () => {}, clock)).skipped);
        observed.push(await opts.reserveDownloads(20));
        if (!await opts.reserveDownloads(1)) throw new ProviderError("quota");
        return data;
      }, clock);
      assert.deepEqual(observed, ["coros", "old", undefined, now, true, fresh, true, true]);
      assert.deepEqual(result, { provider: "coros", status: "limit" });
      assert.deepEqual(await rows(), []);
      const saved = await connection("coros");
      assert.deepEqual({ ...saved, credentials: current.credentials }, current);
      assert.deepEqual(await api.keys.unseal(user, "coros", saved.credentials), fresh);
      const script = `const {recordings,pool,ProviderError}=require(process.argv[1]);
        recordings.loadRecording(${user},${JSON.stringify(target)}, async (_, c, opts) => {
          if (c.refreshToken === 'new' && !await opts.reserveDownloads(1)) throw new ProviderError('quota');
          return null;
        }, () => ${now}).then(r => { console.log(r.status); return pool.end(); });`;
      const { stdout } = await promisify(execFile)(process.execPath, ["-e", script, outfile], { env: { ...process.env } });
      assert.equal(stdout.trim(), "limit");
      assert.equal((await table("device_downloads")).reduce((n, r) => n + r.files, 0), 40);
      now += 86400_000;
      const next = await recordings.loadRecording(user, target, async (_, __, opts) => {
        if (!await opts.reserveDownloads(1)) throw new ProviderError("quota");
        return data;
      }, clock);
      assert.equal(next.status, "ready");
      assert.deepEqual((await table("device_downloads")).map(r => r.files), [1]);
    });

    await t.test("disconnect during COROS credential rotation fences the late write and keeps saved graphs", async () => {
      const { id } = await post("runs", { ...run, notes: marker("COROS") }, 201);
      const url = path("run", id);
      await post(url + "/file", data);
      await sync.connectDevice(user, "coros", { accessToken: "first" });
      const previous = calls.length;
      const entered = Promise.withResolvers(), resume = Promise.withResolvers();
      const pending = sync.syncConnection(user, "coros", "preview", async (_, __, opts) => {
        entered.resolve(opts);
        await resume.promise;
      });
      const opts = await Promise.race([entered.promise, pending.then(() => assert.fail("No lease"))]);
      try {
        const result = await post("devices/coros/disconnect");
        assert.equal(result.connected, false);
        assert.ok(result.warning);
        assert.equal(await connection("coros"), undefined);
        assert.equal(calls.length, previous);
        await assert.rejects(opts.saveCredentials({ accessToken: "late" }));
        assert.deepEqual((await get(url)).recording, data);
      } finally { resume.resolve(); }
      await pending;
    });

    await t.test("Garmin automatic downloads run after sync, newest five only, stop after three failures and allow manual retry", async () => {
      const now = Date.parse("2026-12-12T12:00:00Z");
      const clock = () => now;
      await sync.connectDevice(user, "garmin", key, new Date(now - 9 * 86400_000));
      const attempted = [];
      const entered = Promise.withResolvers(), resume = Promise.withResolvers();
      const download = async (_, __, opts) => {
        attempted.push(opts.key);
        entered.resolve();
        await resume.promise;
        throw new ProviderError("unavailable");
      };
      const sample = async (_, __, opts) => {
        for (const day of [2, 5, 0, 8, 1, 3, 4]) {
          const time = new Date(now - day * 86400_000).toISOString();
          await opts.onWorkout({ sourceId: String(100 + day), date: time.slice(0, 10), startTime: time,
            sportLabel: "Running", durationSeconds: 600, distanceMeters: 1000 });
        }
      };
      let pending;
      const background = (id, time) => pending = recordings.loadRecentGarmin(id, time, download);
      const result = await sync.syncConnection(user, "garmin", "sync", sample, clock, background);
      assert.equal(result.failed, false);
      assert.equal(result.added.length, 7);
      try {
        await Promise.race([entered.promise, pending.then(() => assert.fail("No background work"))]);
        const connectionRow = await connection("garmin");
        assert.equal(+connectionRow.last_success, now);
        assert.equal(connectionRow.failures, 0);
      } finally { resume.resolve(); }
      await pending;
      const first = ["100", "101", "102", "103", "104"];
      assert.deepEqual(attempted, first);
      const success = await connection("garmin");
      for (let i = 0; i < 3; i++) await recordings.loadRecentGarmin(user, clock, download);
      assert.deepEqual(attempted, [...first, ...first, ...first, "105"]);
      assert.deepEqual(await connection("garmin"), success);
      const receipts = await table("device_activities");
      assert.equal(receipts.find(r => r.activity_key === "108").recording_failures, 0);
      const recent = receipts.find(r => r.activity_key === "100");
      assert.equal(recent.recording_failures, 3);
      assert.deepEqual(await rows(), []);
      const workout = { kind: "run", id: recent.workout_id };
      const manual = await recordings.loadRecording(user, workout, async () => data, clock);
      assert.equal(manual.status, "ready");
      assert.equal((await recordings.recordingStatus(user, workout)).status, "ready");
      await recordings.loadRecentGarmin(user, clock, async () => null);
      assert.equal((await rows()).length, 2);
      await recordings.loadRecentGarmin(user, clock, download);
      assert.equal(attempted.length, 16);
    });
  });
}
