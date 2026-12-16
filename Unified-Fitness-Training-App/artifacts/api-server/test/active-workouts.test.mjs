// UFT_TEST_POSTGRES_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/template1 node --test artifacts/api-server/test/active-workouts.test.mjs
// Requires pnpm install and a local role with CREATEDB. Never targets the app's DATABASE_URL.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { testUpgrade, testAccounts } from "./accounts.mjs";
import { testOwnership } from "./ownership.mjs";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";

const adminUrl = process.env.UFT_TEST_POSTGRES_URL;
const skip = !adminUrl && "Set UFT_TEST_POSTGRES_URL to a local PostgreSQL template1 URL";

test("workout and profile API", { skip }, async (t) => {
  const url = new URL(adminUrl);
  assert.ok(["postgres:", "postgresql:"].includes(url.protocol) &&
    url.hostname === "127.0.0.1" && url.pathname === "/template1" && !url.search && !url.hash,
    "Use a loopback PostgreSQL URL ending in /template1 without query options");

  const require = createRequire(new URL("../../../lib/db/package.json", import.meta.url));
  const { Client } = require("pg");
  const admin = new Client({ connectionString: url.href });
  await admin.connect();
  const database = "uft_test_" + randomUUID().replaceAll("-", "");
  let created = false, server, pool, dir;
  t.after(async () => {
    try {
      if (server) await new Promise(resolve => server.close(resolve));
      await pool?.end();
      if (dir) await rm(dir, { recursive: true, force: true });
    } finally {
      try {
        if (created) await admin.query(`DROP DATABASE ${database} WITH (FORCE)`);
      } finally {
        await admin.end();
      }
    }
  });
  await admin.query(`CREATE DATABASE ${database} TEMPLATE template0`);
  created = true;
  url.pathname = "/" + database;
  process.env.DATABASE_URL = url.href;
  process.env.NODE_ENV = "production";
  process.env.LOG_LEVEL = "silent";
  const root = join(import.meta.dirname, "../../..");
  execFileSync("pnpm", ["--filter", "@workspace/db", "run", "push"], { cwd: root });

  // Bundle current source outside dist and bind a fresh loopback port, independent of any dev server.
  dir = await mkdtemp(join(import.meta.dirname, "../node_modules/.uft-test-"));
  const outfile = join(dir, "app.cjs");
  await build({
    stdin: {
      contents: 'export { default as app } from "./src/app"; export { pool } from "@workspace/db"; export { default as router } from "./src/routes";',
      resolveDir: join(import.meta.dirname, ".."),
    },
    bundle: true, platform: "node", format: "cjs", external: ["pg-native", "@node-rs/argon2"], outfile,
  });
  const api = require(outfile);
  pool = api.pool;
  assert.equal((await pool.query("SELECT current_database() AS db")).rows[0].db, database);
  server = api.app.set("env", "test").listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  await testUpgrade(t, pool);
  const { a, b } = await testAccounts(t, { base, pool, router: api.router });
  const get = async (path) => {
    const response = await a(path);
    assert.equal(response.status, 200, path);
    return response.json();
  };
  const post = (path, body) => a(path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const date = "2026-11-05";
  const set = (weightLbs, setNumber = 1) => ({ weightLbs, setNumber, reps: 5, rpe: null });
  const block = (exerciseName, ...sets) => ({ exerciseName, sets });
  const lifts = "lift-sessions";
  const clientSessionId = randomUUID();

  for (const [path, fields] of [
    [lifts, { name: "Pull", exercises: [block(" Row ", set(65, 2), set(60)), block("ROW", set(70))] }],
    ["runs", { type: "Easy", distanceMiles: 1.25 }],
    ["training-activities", { activityType: "cycling", durationMinutes: 12 }],
  ]) {
    await t.test(`${path} saves once under concurrent retries`, async () => {
      const payload = { date, clientSessionId, durationSeconds: 721, ...fields };
      const responses = await Promise.all(Array.from({ length: 6 }, () => post(path, payload)));
      assert.deepEqual(responses.map(r => r.status).sort(), [200, 200, 200, 200, 200, 201]);
      const records = await Promise.all(responses.map(r => r.json()));
      for (const row of records) assert.deepEqual(row, records[0]);
      const rows = await get(path);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].durationSeconds, 721);
      assert.equal(rows[0].clientSessionId, clientSessionId);
      if (path === lifts) assert.equal(rows[0].setCount, 3);
      assert.equal((await post(path, { ...payload, clientSessionId: "bad" })).status, 400);
    });
  }

  await t.test("history orders repeated blocks, skips empty/future entries and breaks same-day ties", async () => {
    const previous = () => get(lifts + "/previous?date=" + date);
    const log = async (day, ...exercises) => {
      const response = await post(lifts, { date: day, exercises });
      assert.equal(response.status, 201);
      return response.json();
    };
    await log("2026-11-06", block("Row", set(999)));
    await log(date, block("row"), block("Squat", set(225)));
    const [row, squat] = await previous();
    assert.equal(row.exerciseName, "Row");
    assert.deepEqual(row.sets.map(s => s.weightLbs), [60, 65, 70]);
    assert.equal(squat.exerciseName, "Squat");
    const latest = await log(date, block("rOw", set(80)));
    assert.equal(latest.durationSeconds, null);
    assert.equal((await previous())[0].sessionId, latest.id);
    assert.deepEqual(await get(lifts + "/previous?date=2026-11-04"), []);
  });

  await t.test("a failed second exercise rolls back the entire lift and permits a retry", async () => {
    await pool.query("ALTER TABLE lift_sets ADD CONSTRAINT test_failure CHECK (reps <> 777)");
    const first = block("Press", set(95));
    const payload = { date, clientSessionId: randomUUID(), exercises: [first, block("Fail", { ...set(20), reps: 777 })] };
    assert.equal((await post(lifts, payload)).status, 500);
    assert.ok(!(await get(lifts)).some(row => row.clientSessionId === payload.clientSessionId));
    assert.equal((await post(lifts, { ...payload, exercises: [first] })).status, 201);
  });

  const writeProfile = async (method, body, expected = 200, path = "profile") => {
    const response = await a(path, {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    assert.equal(response.status, expected, method + " /" + path);
    return response.json();
  };
  const preferences = {
    primarySport: "hybrid", focusAreas: ["Endurance", "Power"], trainingDaysPerWeek: 4,
    favoriteModalities: ["running", "sauna"], goalDescription: "A summer trail race",
  };

  await t.test("profile edits and dashboard changes preserve each other's fields", async () => {
    const initial = await get("profile");
    assert.equal(initial.displayName, null);
    assert.deepEqual(initial.dashboardModalities, ["running", "strength"]);
    const name = "A".repeat(60);
    const saved = await writeProfile("PUT", { ...preferences, displayName: "  " + name + " ", dashboardModalities: ["sauna"] });
    assert.equal(saved.displayName, name);
    assert.deepEqual(saved.dashboardModalities, ["sauna"]);
    const selection = ["cycling", "swimming", "elliptical", "stairmaster", "strength", "sauna", "running"];
    const patched = await writeProfile("PATCH", { dashboardModalities: selection });
    assert.deepEqual(patched, { ...saved, dashboardModalities: selection, updatedAt: patched.updatedAt });
    const legacy = await writeProfile("PUT", { ...preferences, trainingDaysPerWeek: 5 });
    assert.equal(legacy.displayName, name);
    assert.deepEqual(legacy.dashboardModalities, selection);
    assert.deepEqual(await get("profile"), legacy);
    await Promise.all([
      writeProfile("PUT", { ...preferences, displayName: "  " }),
      writeProfile("PATCH", { dashboardModalities: ["swimming"] }),
    ]);
    const after = await get("profile");
    assert.equal(after.displayName, null);
    assert.deepEqual(after.dashboardModalities, ["swimming"]);
    assert.equal(after.trainingDaysPerWeek, 4);
  });

  await t.test("invalid or unrelated dashboard settings cannot change a profile", async () => {
    const before = await get("profile");
    for (const dashboardModalities of [[], ["running", "running"], ["bike"], null]) {
      await writeProfile("PATCH", { dashboardModalities }, 400);
      await writeProfile("PUT", { ...preferences, dashboardModalities }, 400);
    }
    await writeProfile("PATCH", {}, 400);
    await writeProfile("PATCH", { dashboardModalities: ["strength"], goalDescription: "overwrite" }, 400);
    await writeProfile("PUT", { ...preferences, displayName: "x".repeat(61) }, 400);
    assert.deepEqual(await get("profile"), before);
  });

  await t.test("notifications default to off and stay independent of profile and dashboard changes", async () => {
    const before = await get("profile");
    const defaults = { workoutReminders: false, activityImports: false, weeklySummary: false };
    assert.deepEqual(before.notificationPreferences, defaults);
    const prefs = { workoutReminders: true, activityImports: false, weeklySummary: true };
    const patch = (body, status = 200) => writeProfile("PATCH", body, status, "profile/notifications");
    const saved = await patch(prefs);
    assert.deepEqual(saved, { ...before, notificationPreferences: prefs, updatedAt: saved.updatedAt });
    const edited = await writeProfile("PUT", { ...preferences, displayName: "Ren", notificationPreferences: defaults });
    assert.deepEqual(edited.notificationPreferences, prefs);
    const dashboard = await writeProfile("PATCH", { dashboardModalities: ["cycling"] });
    assert.deepEqual(dashboard.notificationPreferences, prefs);
    for (const invalid of [
      { workoutReminders: true, activityImports: false },
      { ...prefs, activityImports: 1 }, { ...prefs, weeklySummary: "true" },
      { ...prefs, workoutReminders: null }, { ...prefs, displayName: "overwrite" },
    ]) await patch(invalid, 400);
    assert.deepEqual(await get("profile"), dashboard);
    await Promise.all([
      writeProfile("PATCH", { dashboardModalities: ["strength"] }),
      patch({ ...defaults, activityImports: true }),
    ]);
    const current = await get("profile");
    assert.equal(current.displayName, "Ren");
    assert.deepEqual(current.dashboardModalities, ["strength"]);
    assert.deepEqual(current.notificationPreferences, { ...defaults, activityImports: true });
  });

  await t.test("custom plans derive weeks, protect the rolling window and keep programming separate from training", async () => {
    const phase = (weekStart, weekEnd) => ({ phaseName: "Base", weekStart, weekEnd });
    const session = date => ({ id: randomUUID(), title: "Easy ride", sport: "cycling", date, time: "07:30", durationMinutes: 45 });
    const sessions = [session("2096-01-31"), session("2096-02-29")];
    const body = {
      name: "Spring", focusAreas: ["Endurance"], totalWeeks: 2,
      startDate: "2096-01-31", targetDate: "2096-03-12", phases: [phase(1, 4), phase(5, 6)],
      programming: { interval: "month", weeks: 1, sessions },
    };
    const posted = await post("plans", body);
    assert.equal(posted.status, 201);
    const saved = await posted.json();
    assert.equal(saved.totalWeeks, 6);
    assert.equal(saved.currentWeek, 0);
    assert.equal(saved.phases[1].weekStart, 5);
    assert.deepEqual(saved.programming.sessions, sessions);
    assert.deepEqual((await get("calendar?year=2096&month=1")).days, {});

    for (const invalid of [
      { targetDate: "2095-12-31" }, { targetDate: "2096-02-31" }, { targetDate: "2100-03-31" },
      { phases: [phase(1, 3), phase(3, 6)] }, { phases: [] },
      { programming: { ...body.programming, weeks: 5 } },
      ...["2096-03-01", "2096-01-30"].map(date => ({ programming: { ...body.programming, sessions: [session(date)] } })),
    ]) assert.equal((await post("plans", { ...body, ...invalid })).status, 400);
    assert.equal((await get("plans")).length, 1);

    const path = "plans/" + saved.id;
    const update = sessions => a(path, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, updatedAt: saved.updatedAt, programming: { interval: "day", weeks: 1, sessions } }),
    });
    assert.equal((await update([sessions[0]])).status, 400);
    assert.equal((await update([sessions[0], { ...sessions[1], title: "Hidden edit" }])).status, 400);
    assert.equal((await get(path)).phases[0].id, saved.phases[0].id);
    const shortened = await update([{ ...sessions[0], title: "First day" }, sessions[1]]);
    assert.equal(shortened.status, 200);
    assert.deepEqual((await shortened.json()).programming.sessions[1], sessions[1]);
    assert.equal((await update(sessions)).status, 409);
    const revised = await get(path);
    const patch = (id, body) => a(path + "/phases/" + id, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    assert.equal((await patch(saved.phases[0].id, { notes: "Stale phase" })).status, 404);
    assert.equal((await patch(revised.phases[0].id, { weeklyMileageTarget: -10 })).status, 400);
    assert.equal((await patch(revised.phases[0].id, { notes: "Revised" })).status, 200);
    assert.equal((await get(path)).phases[0].notes, "Revised");

    const short = await post("plans", { name: "Short", templateType: "prebuilt", prebuiltKey: "basic-5k",
      startDate: "2024-03-10", targetDate: "2024-03-10" });
    assert.equal(short.status, 201);
    const completed = await short.json();
    assert.equal(completed.totalWeeks, 1);
    assert.equal(completed.phases.length, 1);
    assert.equal(completed.phases[0].weekEnd, 1);
    assert.ok(completed.currentWeek > completed.totalWeeks);
  });

  await t.test("Strava returns to Connected apps and imports only running activities", async (t) => {
    // Only the disposable test server receives network requests. These fixtures
    // replace Strava's token exchange and activity feed inside the same process.
    const localFetch = globalThis.fetch;
    let exchanges = 0;
    t.mock.method(globalThis, "fetch", async (input, options) => {
      const url = new URL(input);
      if (url.origin === new URL(base).origin) return localFetch(input, options);
      assert.equal(url.origin, "https://www.strava.com");
      if (url.pathname === "/oauth/token") {
        exchanges++;
        return Response.json({
          access_token: "fixture", refresh_token: "fixture", expires_at: Math.floor(Date.now() / 1000) + 3600,
          athlete: { id: 1, firstname: "Demo", lastname: "Runner" },
        });
      }
      assert.equal(url.pathname, "/api/v3/athlete/activities");
      return Response.json(["Run", "TrailRun", "VirtualRun", "Workout", "Ride", "Swim"].map((type, index) => ({
        id: 100 + index, name: type, sport_type: type, type, distance: 1609.344, moving_time: 480,
        total_elevation_gain: 10, start_date_local: "2026-11-05T08:00:00Z",
      })));
    });

    for (const key of ["STRAVA_CLIENT_ID", "STRAVA_CLIENT_SECRET", "REPLIT_DEV_DOMAIN", "BASE_PATH"]) {
      delete process.env[key];
    }
    const redirect = async (path, headers) => {
      const result = await a("strava/" + path, { redirect: "manual", headers });
      assert.equal(result.status, 302);
      return result.headers;
    };
    const destination = "/settings/connected-apps?strava=";
    assert.equal((await redirect("auth")).get("location"), destination + "misconfigured");
    assert.equal((await redirect("callback?error=access_denied")).get("location"), destination + "denied");
    process.env.STRAVA_CLIENT_ID = "fixture";
    process.env.STRAVA_CLIENT_SECRET = "fixture";
    assert.equal((await get("strava/status")).configured, true);
    const auth = await redirect("auth");
    const params = new URL(auth.get("location")).searchParams;
    assert.equal(params.get("redirect_uri"), base + "strava/callback");
    const cookie = auth.get("set-cookie").split(";")[0];
    assert.equal((await redirect("callback?code=sample&state=wrong", { cookie })).get("location"), destination + "error");
    const callback = "strava/callback?code=sample&state=" + params.get("state");
    const crossed = await b(callback, { redirect: "manual", headers: { cookie } });
    assert.equal(crossed.headers.get("location"), destination + "error");
    assert.equal(exchanges, 0);
    assert.equal((await redirect("callback?code=sample&state=" + params.get("state"), { cookie })).get("location"), destination + "connected");
    assert.equal(exchanges, 1);
    assert.equal((await get("strava/status")).connected, true);
    assert.equal((await (await b("strava/status")).json()).connected, false);
    assert.equal((await b("strava/import", { method: "POST" })).status, 409);
    assert.equal((await b("strava/disconnect", { method: "DELETE" })).status, 204);
    assert.equal((await get("strava/status")).connected, true);
    const count = (await get("runs")).length;
    assert.equal((await (await post("strava/import?days=30", {})).json()).imported, 3);
    assert.equal((await (await post("strava/import?days=30", {})).json()).imported, 0);
    assert.equal((await a("strava/disconnect", { method: "DELETE" })).status, 204);
    assert.equal((await get("strava/status")).connected, false);
    const runs = await get("runs");
    assert.equal(runs.length, count + 3);
    assert.deepEqual(runs.filter(r => r.stravaId).map(r => r.notes).sort(), ["Run", "TrailRun", "VirtualRun"]);
    assert.deepEqual(await (await b("runs")).json(), []);
    assert.equal((await redirect("callback?code=sample&state=" + params.get("state"), { cookie })).get("location"), destination + "error");
  });

  await testOwnership(t, { base, a, b, pool });
});
