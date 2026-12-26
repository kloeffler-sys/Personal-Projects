// UFT_TEST_POSTGRES_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/template1 node --test artifacts/api-server/test/active-workouts.test.mjs
// Requires pnpm install and a local role with CREATEDB. Never targets the app's DATABASE_URL.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { testUpgrade, testAccounts } from "./accounts.mjs";
import { testOwnership } from "./ownership.mjs";
import { testGoogleSync } from "./google-sync.mjs";
import { testGoogleAuth } from "./google-auth.mjs";
import { testDevices } from "./devices.mjs";
import { testDeviceLog } from "./device-log.mjs";
import { testWorkoutDetection } from "./workout-detection.mjs";
import { testRecordings } from "./recordings.mjs";
import { testDeviceSync } from "./device-sync.mjs";
import { testRestDays } from "./rest-days.mjs";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import { activityRecords, weeklyStats } from "../../training-log/src/lib/activity-stats.ts";
import { localDateInput } from "../../training-log/src/lib/training.ts";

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
      contents: 'export { default as app } from "./src/app"; export { default as deviceRouter } from "./src/routes/devices"; export { pool, db } from "@workspace/db"; export { disconnectGoogle } from "./src/lib/google-connect"; export * as calendar from "./src/lib/google-sync"; export * as deviceLog from "./src/lib/device-log"; export * as sync from "./src/lib/device-sync"; export * as recordings from "./src/lib/workout-recordings"; export { withAnalysis } from "@workspace/devices"; export * as keys from "./src/lib/device-credentials"; export { ProviderError } from "./src/lib/device-providers"; export { default as router } from "./src/routes";',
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
  const { a, b, c } = await testAccounts(t, { base, pool, router: api.router });
  await testDevices(t, pool, api.deviceRouter);
  await testDeviceLog(t, {pool,api});
  await testDeviceSync(t, {pool,api,a,b,outfile});
  await testRecordings(t, {pool,api,a,b,outfile});
  await testWorkoutDetection(t, {pool,api,a,b});
  await testGoogleAuth(t, {pool,api,a,b,base});
  await testGoogleSync(t, {pool,api});
  const owner = (await (await a("auth/me")).json()).id;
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

  const edit = (path, body, method = "PATCH") => a(path, {
    method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });

  await t.test("a run edit preserves import identity and concurrent saves cannot overwrite one another", async () => {
    const marker = "Imported from Garmin · 2026-11-05T06:12:13Z";
    const run = await (await post("runs", {
      date, clientSessionId: randomUUID(), distanceMiles: 4.013, type: "Tempo", durationSeconds: 2017,
      notes: marker + "\nOld",
    })).json();
    const path = "runs/" + run.id;
    const data = { updatedAt: run.updatedAt, avgHr: 140, maxHr: 170, treadmill: true, inclinePercent: 3.5,
      elevationGainFeet: 0, rpe: 5, notes: "New", clientSessionId: randomUUID() };
    assert.equal((await edit(path, { ...data, date: "2026-02-30" })).status, 400);
    assert.equal((await edit(path, { notes: "Missing revision" })).status, 400);
    const writes = await Promise.all([edit(path, data), edit(path, data)]);
    assert.deepEqual(writes.map(r => r.status).sort(), [200, 409]);
    const saved = await get(path);
    assert.deepEqual(saved, { ...run, ...data, notes: marker + "\nNew", clientSessionId: run.clientSessionId,
      updatedAt: saved.updatedAt });
    assert.notEqual(saved.updatedAt, run.updatedAt);
    assert.equal((await edit(path, { updatedAt: saved.updatedAt, treadmill: false, notes: null })).status, 200);
    assert.equal((await get(path)).inclinePercent, null);
    assert.equal((await get(path)).notes, marker);
  });

  await t.test("all five timed sports support exact seconds, clearing optional fields, and stale edit detection", async () => {
    for (const sport of ["cycling", "swimming", "elliptical", "stairmaster", "sauna"]) {
      const original = await (await post("training-activities", {
        date, activityType: sport, durationMinutes: 9, rpe: 7, notes: "Before", clientSessionId: randomUUID(),
      })).json();
      const path = "training-activities/" + original.id;
      const current = await get(path);
      assert.equal(current.durationSeconds, null);
      for (const invalid of [{ durationSeconds: 0 }, { rpe: 11 }, { activityType: "run" }, { activityType: "strength" },
        { date: "2026-02-31" }, { durationMinutes: 0 }, { distanceMiles: -1 }]) {
        assert.equal((await edit(path, { updatedAt: original.updatedAt, ...invalid })).status, 400);
      }
      const changes = { updatedAt: current.updatedAt, durationSeconds: 631, durationMinutes: 77, rpe: null, notes: null };
      const response = await edit(path, changes);
      assert.equal(response.status, 200);
      const saved = await response.json();
      assert.equal(saved.durationSeconds, 631);
      assert.equal(saved.durationMinutes, 11);
      assert.equal(saved.clientSessionId, original.clientSessionId);
      assert.equal(saved.rpe, null);
      assert.equal(saved.notes, null);
      assert.equal((await edit(path, changes)).status, 409);
      const changed = await (await edit(path, { updatedAt: saved.updatedAt, activityType: "swimming", durationMinutes: 2 })).json();
      assert.equal(changed.durationSeconds, 120);
      assert.equal(changed.activityType, "swimming");
    }
  });

  await t.test("cycling edits reach records, Progress and the calendar through their actual data sources", async () => {
    const day = "2026-07-01";
    const ride = await (await post("training-activities", { date: day, activityType: "cycling",
      durationMinutes: 45, distanceMiles: 10 })).json();
    const check = async (miles, seconds) => {
      // The client computes cross-training records and trends from these list responses.
      const all = await get("training-activities");
      const range = await get("training-activities?dateFrom=" + day + "&dateTo=" + day);
      assert.equal(activityRecords(all, "cycling", day).distance.value, miles);
      const stats = weeklyStats(range, "cycling", 1, day);
      assert.equal(stats.distanceMiles, miles);
      assert.equal(stats.totalSeconds, seconds);
      assert.equal(stats.sessionCount, 1);
      assert.equal((await get("calendar?year=2026&month=7")).days[day].activities[0].distanceMiles, miles);
    };
    await check(10, 2700);
    const changed = await edit("training-activities/" + ride.id, { updatedAt: ride.updatedAt, distanceMiles: 12.34, durationSeconds: 2281 });
    assert.equal(changed.status, 200);
    await check(12.34, 2281);
  });

  await t.test("full lift replacement is atomic and linked to the parent revision, including fine-grained set edits", async () => {
    const original = await (await post(lifts, {
      date, clientSessionId: randomUUID(), name: "Original", exercises: [block("Row", set(70))],
    })).json();
    const path = lifts + "/" + original.id;
    const replace = data => edit(path + "/full", data, "PUT");
    const fields = { date: "2026-12-09", name: "Revised", notes: "Good", durationSeconds: 1981, updatedAt: original.updatedAt };
    const press = { ...block("Press", { ...set(80.25), rpe: 9 }), notes: "Slow" };
    for (const [reps, expected] of [[-1, 400], [777, 500]]) {
      const response = await replace({ ...fields, exercises: [press, block("Bad", { ...set(70), reps })] });
      assert.equal(response.status, expected);
      assert.deepEqual(await get(path), original);
    }
    const payload = { ...fields, exercises: [press, block("Row", set(105))] };
    const saved = await (await replace(payload)).json();
    assert.equal(saved.durationSeconds, 1981);
    assert.equal((await post("exercises/" + original.exercises[0].id + "/sets", set(50))).status, 404);
    assert.equal(saved.clientSessionId, original.clientSessionId);
    assert.equal(saved.notes, "Good");
    assert.equal(saved.totalTonnage, (80.25 + 105) * 5);
    assert.deepEqual(saved.exercises.map(ex => ex.exerciseName), ["Press", "Row"]);
    assert.equal(saved.exercises[0].notes, "Slow");
    assert.equal(saved.exercises[0].sets[0].rpe, 9);
    assert.equal((await replace(payload)).status, 409);
    assert.deepEqual(await get(path), saved);
    const setId = saved.exercises[0].sets[0].id;
    assert.equal((await edit("sets/" + setId, { reps: 6 })).status, 200);
    assert.equal((await replace({ ...payload, updatedAt: saved.updatedAt })).status, 409);
    assert.equal((await get(path)).exercises[0].sets[0].reps, 6);
    const extra = await (await post(path + "/exercises", block("New", set(95)))).json();
    assert.equal((await edit("exercises/" + extra.id, { exerciseName: "Extra" })).status, 200);
    const added = await (await post("exercises/" + extra.id + "/sets", { reps: 5, weightLbs: 15 })).json();
    assert.equal((await a("sets/" + added.id, { method: "DELETE" })).status, 204);
    assert.equal((await a("exercises/" + extra.id, { method: "DELETE" })).status, 204);
    assert.equal((await get(path)).exercises.length, 2);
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
    favoriteModalities: ["running", "track", "rowing", "skiing", "hiking", "conditioning", "sports", "mobility", "sauna"],
    goalDescription: "A summer trail race",
  };

  await t.test("profile edits and all 14 dashboard charts preserve each other's fields", async () => {
    const initial = await get("profile");
    assert.equal(initial.displayName, null);
    assert.deepEqual(initial.dashboardModalities, ["running", "strength"]);
    const name = "A".repeat(60);
    const saved = await writeProfile("PUT", { ...preferences, displayName: "  " + name + " ", dashboardModalities: ["sauna"] });
    assert.equal(saved.displayName, name);
    assert.deepEqual(saved.favoriteModalities, preferences.favoriteModalities);
    assert.deepEqual(saved.dashboardModalities, ["sauna"]);
    const selection = ["strength", "running", "track", "cycling", "swimming", "rowing", "skiing", "hiking",
      "elliptical", "stairmaster", "conditioning", "sports", "mobility", "sauna"];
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

  await t.test("a fresh schema push handles legacy minutes and direct deletion before any upgrade", async () => {
    const sessionId = randomUUID();
    const program = { interval: "day", weeks: 1, sessions: [{ id: sessionId, sport: "cycling", date, title: "Easy" }] };
    const { rows: [plan] } = await pool.query(
      "insert into training_plans(user_id, name, programming) values ($2, 'Legacy ride', $1) returning id", [program, owner]);
    const { rows: [ride] } = await pool.query(
      "insert into training_activities(user_id,date,activity_type,duration_minutes) values ($2,$1,'cycling',38) returning id", [date, owner]);
    await pool.query("insert into plan_session_links(plan_id,session_id,status,training_activity_id) values ($1,$2,'completed',$3)",
      [plan.id, sessionId, ride.id]);
    const session = async () => (await get("plans/" + plan.id)).programming.sessions[0];
    assert.equal((await session()).workout.durationSeconds, 2280);
    await pool.query("update training_activities set duration_seconds = 2290 where id=$1", [ride.id]);
    assert.equal((await session()).workout.durationSeconds, 2290);
    await pool.query("delete from training_activities where id=$1", [ride.id]);
    assert.equal((await session()).status, "planned");
    await pool.query("delete from training_plans where id=$1", [plan.id]);
  });

  await t.test("0005 upgrades a populated 0004 twice and keeps every existing workout and plan", async () => {
    const program = { interval: "month", weeks: 1, sessions: [{ id: randomUUID(), sport: "run", date, title: "Tempo" }] };
    const { rows: [existing] } = await pool.query(
      "insert into training_plans(user_id, name, programming) values ($2, 'Original', $1) returning *", [program, owner]);
    const sample = async () => (await pool.query(
      "select (select count(*) from runs) as runs, (select count(*) from lift_sessions) as lifts, (select count(*) from training_activities) as timed"
    )).rows[0];
    const before = await sample();
    // Recreate the pre-migration state only in this test's disposable database.
    await pool.query("drop table plan_session_links; drop function reset_deleted_workout_link()");
    const migration = await readFile(join(root, "lib/db/migrations/0005_plan_session_links.sql"), "utf8");
    await pool.query(migration);
    await pool.query(migration);
    assert.deepEqual(await sample(), before);
    assert.deepEqual((await pool.query("select * from training_plans where id = $1", [existing.id])).rows[0], existing);
    assert.equal((await get("plans/" + existing.id)).programming.sessions[0].status, "planned");
    const insert = "insert into plan_session_links(plan_id,session_id,status) values ($1,$2,$3)";
    await assert.rejects(pool.query(insert, [existing.id, randomUUID(), "completed"]), { code: "23514" });
    await assert.rejects(pool.query(insert, [existing.id, randomUUID(), "invalid"]), { code: "23514" });
    await pool.query("delete from training_plans where id = $1", [existing.id]);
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
    const planned = s => ({ ...s, status: "planned", workout: null, skipReason: null });
    assert.equal(saved.programming.savedOn, localDateInput(new Date(saved.updatedAt)));
    assert.deepEqual(saved.programming.sessions, sessions.map(planned));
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
    assert.deepEqual((await shortened.json()).programming.sessions[1], planned(sessions[1]));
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

  await t.test("only a schedule save advances the programming window, including on legacy plans", async () => {
    const body = {
      name: "Rolling schedule", totalWeeks: 1, startDate: "2096-04-07",
      phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 1 }],
      programming: { interval: "day", weeks: 1, sessions: [], savedOn: "2096-04-12" },
    };
    const created = await (await post("plans", body)).json();
    assert.equal(created.programming.savedOn, localDateInput(new Date(created.updatedAt)));
    const path = "plans/" + created.id;
    const patch = async (route, data) => {
      const response = await a(path + route, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      });
      assert.equal(response.status, 200);
    };
    const old = new Date(2025, 0, 1, 12);
    await pool.query("update training_plans set programming = programming - 'savedOn', updated_at = $1 where id = $2",
      [old, created.id]);
    await patch("/notes", { notes: "Schedule stays put" });
    assert.equal((await get(path)).programming.savedOn, localDateInput(old));
    await patch("/phases/" + created.phases[0].id, { weeklyMileageTarget: 12 });
    assert.equal((await get(path)).programming.savedOn, localDateInput(old));
    const updated = await (await a(path, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    })).json();
    assert.equal(updated.programming.savedOn, localDateInput(new Date(updated.updatedAt)));
    assert.equal((await a(path, { method: "DELETE" })).status, 204);
  });

  await t.test("link one actual, handle conflicts, skip, restore and remove links without double-counting", async () => {
    const day = "2096-04-11";
    const sessions = ["cycling", "cycling", "strength", "run", "swimming"].map(sport =>
      ({ id: randomUUID(), date: day, sport, title: sport, durationMinutes: 45 }));
    const body = { name: "Links", startDate: day, totalWeeks: 1, phases: [{ phaseName: "Build", weekStart: 1, weekEnd: 1 }],
      programming: { interval: "weeks", weeks: 1, sessions } };
    const plan = await (await post("plans", body)).json();
    const other = await (await post("plans", { ...body, name: "Other", forGroup: true })).json();
    const path = "plans/" + plan.id;
    const session = async i => (await get(path)).programming.sessions[i];
    const put = (route, data) => a(route, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    });
    const del = route => a(route, { method: "DELETE" });
    const action = (i, command = "link", id = plan.id) =>
      "plans/" + id + "/sessions/" + (sessions[i]?.id ?? randomUUID()) + "/" + command;
    const create = async (route, data) => {
      const response = await post(route, { date: day, ...data });
      assert.equal(response.status, 201);
      return (await response.json()).id;
    };
    const ride = { kind: "activity", workoutId: await create("training-activities",
      { activityType: "cycling", durationMinutes: 38, durationSeconds: 2280, distanceMiles: 10 }) };
    const run = { kind: "run", workoutId: await create("runs", { type: "Easy", distanceMiles: 5, durationSeconds: 3000 }) };
    const lift = { kind: "lift", workoutId: await create(lifts, { exercises: [block("Row", set(50))] }) };
    const skip = action(1, "skip");
    const calendar = async () => (await get("calendar?year=2096&month=4")).days[day];
    const before = await calendar();
    const dashboard = await get("dashboard");
    const trendData = () => get("training-activities?dateFrom=" + day + "&dateTo=" + day);
    const activities = await trendData();
    assert.equal(activities.length, 1);
    assert.equal(activities[0].durationSeconds, 2280);
    assert.deepEqual(dashboard.recentActivity.filter(a => a.type === "activity" && a.date === day)
      .map(a => a.durationSeconds), [2280]);

    assert.equal((await put(action(0), { kind: "other", workoutId: 1 })).status, 400);
    assert.equal((await put(action(0), { ...ride, workoutId: 2000000000 })).status, 404);
    assert.equal((await put(action(9), ride)).status, 404);
    assert.equal((await put(action(0), run)).status, 400);
    assert.equal((await put(action(4), ride)).status, 400);
    assert.equal((await put(action(0), ride)).status, 204);
    assert.equal((await put(action(0), ride)).status, 204);
    assert.equal((await put(action(1), ride)).status, 409);
    assert.equal((await put(action(1, "link", other.id), ride)).status, 409);
    const completed = await session(0);
    assert.equal(completed.status, "completed");
    assert.deepEqual(completed.workout, { ...ride, date: day, durationSeconds: 2280, distanceMiles: 10,
      activityType: "cycling", activityDetail: null });
    assert.equal(completed.durationMinutes, 45);
    assert.deepEqual((await get("plans")).find(p => p.id === plan.id).programming.sessions[0], completed);
    assert.equal((await put(action(0, "skip"), {})).status, 409);
    assert.equal((await put(skip, { reason: "Travel" })).status, 204);
    assert.equal((await session(1)).skipReason, "Travel");
    assert.equal((await session(1)).status, "skipped");
    assert.equal((await del(action(1))).status, 204);
    assert.equal((await session(1)).status, "planned");
    assert.equal((await put(skip, {})).status, 204);
    assert.equal((await put(action(2), lift)).status, 204);
    assert.equal((await session(2)).workout.tonnage, 250);
    assert.equal((await put(action(3), run)).status, 204);
    assert.equal((await session(3)).workout.distanceMiles, 5);
    assert.deepEqual(await calendar(), before);
    assert.deepEqual(await get("dashboard"), dashboard);
    assert.deepEqual(await trendData(), activities);
    assert.equal(before.activities.length, 1);
    assert.equal(before.totalActivityMinutes, 38);

    // Another client resolved these sessions after the builder loaded the original plan.
    for (const index of [1, 3]) {
      const response = await put(path, {
        ...body, updatedAt: plan.updatedAt, protectOutcomes: true,
        programming: { ...body.programming, sessions: sessions.filter((_, i) => i !== index) },
      });
      assert.equal(response.status, 409);
      assert.match((await response.json()).error, /completed or skipped/);
    }
    assert.equal((await session(1)).status, "skipped");
    assert.equal((await session(3)).workout.workoutId, run.workoutId);

    // A link cannot be kept after a sport change or a stale write.
    const original = await get(path);
    const edit = changes => put(path, { ...body, updatedAt: original.updatedAt, programming: { ...body.programming, sessions: changes } });
    assert.equal((await edit([{ ...sessions[0], sport: "swimming" }, ...sessions.slice(1)])).status, 409);
    assert.equal((await del(action(0))).status, 204);
    assert.equal((await session(0)).status, "planned");
    assert.equal((await put(action(0), ride)).status, 204);
    assert.equal((await del("training-activities/" + ride.workoutId)).status, 204);
    assert.equal((await session(0)).status, "planned");
    await pool.query("delete from lift_sessions where id = $1", [lift.workoutId]);
    assert.equal((await session(2)).status, "planned");

    assert.equal((await edit([sessions[0], sessions[2], sessions[4]])).status, 200);
    assert.equal((await edit(sessions)).status, 409);
    const count = async id => (await pool.query("select * from plan_session_links where plan_id=$1", [id])).rowCount;
    assert.equal(await count(plan.id), 0); // Both the skipped session and linked run are gone.
    assert.equal((await get("runs/" + run.workoutId)).id, run.workoutId);
    assert.equal((await put(action(3, "link", other.id), run)).status, 204);
    assert.equal((await del("plans/" + other.id)).status, 204);
    assert.equal(await count(other.id), 0);
    assert.equal((await get("runs/" + run.workoutId)).id, run.workoutId);
  });

  await t.test("planned targets survive a schedule save while only the original session keeps its completion", async () => {
    const day = "2096-05-09";
    const run = {
      id: randomUUID(), sport: "run", title: "Tempo run", date: day, time: "08:00",
      durationMinutes: 45, distanceMiles: 5, runType: "Tempo", treadmill: true, inclinePercent: 2, competition: true,
    };
    const ride = { id: randomUUID(), sport: "cycling", title: "Bike", date: day, time: "16:00", distanceMiles: 20 };
    const body = {
      name: "Training targets", startDate: day, totalWeeks: 1,
      phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 1 }],
      programming: { interval: "day", weeks: 1, sessions: [run, ride] },
    };
    const planned = session => ({ ...session, status: "planned", workout: null, skipReason: null });
    const created = await post("plans", body);
    assert.equal(created.status, 201);
    const plan = await created.json();
    assert.deepEqual(plan.programming.sessions, [planned(run), planned(ride)]);
    const path = "plans/" + plan.id;
    const actual = { date: day, durationSeconds: 2650, distanceMiles: 5.2 };
    const logged = await (await post("runs", { ...actual, type: "Race" })).json();
    const link = { kind: "run", workoutId: logged.id };
    assert.equal((await edit(path + "/sessions/" + run.id + "/link", link, "PUT")).status, 204);
    const current = await get(path);
    const [completed] = current.programming.sessions;
    assert.deepEqual(completed, { ...run, status: "completed", workout: { ...actual, ...link }, skipReason: null });

    // Even a client sending stale outcome fields cannot copy the underlying workout link.
    const copy = { ...completed, id: randomUUID() };
    const response = await edit(path, { ...body, updatedAt: current.updatedAt,
      programming: { ...body.programming, sessions: [completed, copy, ride] } }, "PUT");
    assert.equal(response.status, 200);
    assert.deepEqual((await get(path)).programming.sessions, [completed, planned({ ...run, id: copy.id }), planned(ride)]);
    assert.equal((await a(path, { method: "DELETE" })).status, 204);
    assert.equal((await a("runs/" + logged.id, { method: "DELETE" })).status, 204);
  });

  await t.test("0006 backfills 0004 phases once and preserves edited targets, zeros and speed work", async () => {
    const migration = await readFile(join(root, "lib/db/migrations/0006_plan_volume_targets.sql"), "utf8");
    // Recreate the old table shape only inside a rollback in the disposable DB.
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("alter table training_plan_phases drop column volume_targets");
      const { rows: [plan] } = await client.query("insert into training_plans(user_id,name) values ($1,'Upgrade') returning id", [owner]);
      await client.query(`insert into training_plan_phases
        (plan_id, phase_name, week_start, week_end, weekly_mileage_target, weekly_strength_sessions, weekly_speed_sessions)
        values ($1, 'Base', 1, 3, 12.5, 3, 1), ($1, 'Build', 4, 6, 0, null, 2),
               ($1, 'Peak', 7, 9, null, 0, 2), ($1, 'Taper', 10, 12, null, null, 0)`, [plan.id]);
      const phases = async () => (await client.query(
        "select ctid::text, * from training_plan_phases where plan_id=$1 order by week_start", [plan.id])).rows;
      await client.query(migration);
      const rows = await phases();
      const run = { sport: "run", metric: "miles", value: 12.5 };
      const lift = { sport: "strength", metric: "sessions", value: 3 };
      assert.deepEqual(rows.map(p => p.volume_targets), [[run, lift], [{ ...run, value: 0 }], [{ ...lift, value: 0 }], []]);
      assert.deepEqual(rows.map(p => p.weekly_speed_sessions), [1, 2, 2, 0]);
      assert.equal(rows[0].weekly_mileage_target, "12.5");
      assert.equal(rows[0].weekly_strength_sessions, 3);
      await client.query("update training_plan_phases set volume_targets=$1 where id=$2",
        [JSON.stringify([{ sport: "cycling", metric: "minutes", value: 120 }]), rows[0].id]);
      const before = await phases();
      await client.query(migration);
      assert.deepEqual(await phases(), before); // Including the physical row identifiers.
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  await t.test("phase targets round-trip, maintain compatibility fields and invalidate stale editors", async () => {
    const run = { sport: "run", metric: "miles", value: 22.56 };
    const bike = { sport: "cycling", metric: "minutes", value: 125 };
    const lift = { sport: "strength", metric: "sessions", value: 2.5 };
    const volumeTargets = [run, bike, lift];
    const phase = { phaseName: "Base", weekStart: 1, weekEnd: 2, volumeTargets,
      weeklyMileageTarget: 10, weeklyStrengthSessions: 4 };
    const body = { name: "Multi-sport", startDate: "2096-06-01", totalWeeks: 2, phases: [phase] };
    const response = await post("plans", body);
    assert.equal(response.status, 201);
    const created = await response.json();
    const path = "plans/" + created.id;
    const phaseId = created.phases[0].id;
    const patch = data => a(path + "/phases/" + phaseId, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    });
    assert.deepEqual((await get(path)).phases[0].volumeTargets, volumeTargets);
    const stored = async (id = phaseId) => (await pool.query(
      "select volume_targets, weekly_mileage_target, weekly_strength_sessions, weekly_speed_sessions from training_plan_phases where id=$1",
      [id])).rows[0];
    assert.deepEqual(await stored(), { volume_targets: volumeTargets, weekly_mileage_target: "22.6",
      weekly_strength_sessions: 3, weekly_speed_sessions: null });
    // Simulate a phase saved by an earlier version, then change its active targets.
    await pool.query("update training_plan_phases set weekly_speed_sessions=1 where id=$1", [phaseId]);
    assert.ok(!("weeklySpeedSessions" in (await get(path)).phases[0]));

    for (const targets of [[run, { ...run, metric: "minutes" }], [{ ...lift, metric: "miles" }], [{ ...bike, value: -1 }]]) {
      assert.equal((await post("plans", { ...body, phases: [{ ...phase, volumeTargets: targets }] })).status, 400);
      assert.equal((await patch({ volumeTargets: targets })).status, 400);
    }
    assert.equal((await get(path)).updatedAt, created.updatedAt);
    const changed = [{ ...run, metric: "minutes", value: 90 }, { ...bike, metric: "miles", value: 50 }];
    assert.equal((await patch({ volumeTargets: changed, weeklyStrengthSessions: 3 })).status, 200);
    const updated = await get(path);
    assert.ok(updated.updatedAt > created.updatedAt);
    assert.deepEqual(updated.phases[0].volumeTargets, changed);
    assert.deepEqual(await stored(), { volume_targets: changed, weekly_mileage_target: null,
      weekly_strength_sessions: null, weekly_speed_sessions: 1 });
    const stale = await a(path, { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, updatedAt: created.updatedAt }) });
    assert.equal(stale.status, 409);

    assert.equal((await patch({ weeklyMileageTarget: null, weeklyStrengthSessions: 4 })).status, 200);
    const merged = [...changed, { ...lift, value: 4 }];
    assert.deepEqual((await get(path)).phases[0].volumeTargets, merged);
    const legacyEdit = await patch({ notes: "Easy week", weeklySpeedSessions: 0 });
    assert.equal(legacyEdit.status, 200);
    assert.ok(!("weeklySpeedSessions" in await legacyEdit.json()));
    const edited = (await get(path)).phases[0];
    assert.equal(edited.notes, "Easy week");
    assert.ok(!("weeklySpeedSessions" in edited));
    assert.deepEqual(edited.volumeTargets, merged);
    assert.equal((await stored()).weekly_speed_sessions, 1);
    assert.equal((await patch({ volumeTargets: [], weeklyMileageTarget: 20 })).status, 200);
    assert.deepEqual(await stored(), { volume_targets: [], weekly_mileage_target: null,
      weekly_strength_sessions: null, weekly_speed_sessions: 1 });

    // A full save from an old phone replaces the phase without copying the retired value.
    const replacement = await edit(path, { ...body, updatedAt: (await get(path)).updatedAt,
      phases: [{ ...phase, notes: "New outline", weeklySpeedSessions: 2 }] }, "PUT");
    assert.equal(replacement.status, 200);
    const [saved] = (await replacement.json()).phases;
    assert.ok(!("weeklySpeedSessions" in saved));
    assert.notEqual(saved.id, phaseId);
    assert.equal(saved.notes, "New outline");
    assert.deepEqual(saved.volumeTargets, volumeTargets);
    assert.equal((await stored(saved.id)).weekly_speed_sessions, null);
  });

  await t.test("legacy-only and preset plan bodies generate weekly volume targets", async () => {
    const phase = { phaseName: "Base", weekStart: 1, weekEnd: 1, weeklyMileageTarget: 0, weeklyStrengthSessions: 2 };
    const created = await post("plans", { name: "Older client", totalWeeks: 1, phases: [phase] });
    assert.equal(created.status, 201);
    const plan = await created.json();
    const expected = [{ sport: "run", metric: "miles", value: 0 }, { sport: "strength", metric: "sessions", value: 2 }];
    assert.deepEqual(plan.phases[0].volumeTargets, expected);
    const { rows: [stored] } = await pool.query("select volume_targets from training_plan_phases where id=$1", [plan.phases[0].id]);
    assert.deepEqual(stored.volume_targets, expected);
    assert.equal((await a("plans/" + plan.id, { method: "DELETE" })).status, 204);
    const preset = await post("plans", { name: "Preset", templateType: "prebuilt", prebuiltKey: "hybrid-athlete" });
    assert.equal(preset.status, 201);
    const generated = await preset.json();
    assert.ok(generated.focusAreas.includes("Speed"));
    assert.match(generated.phases.find(p => p.phaseName === "Build").notes, /Introduce track\/speed sessions/);
    for (const p of generated.phases) {
      assert.ok(!("weeklySpeedSessions" in p));
      assert.ok(p.weeklyMileageTarget > 0 && p.weeklyStrengthSessions > 0);
      assert.deepEqual(p.volumeTargets, [{ ...expected[0], value: p.weeklyMileageTarget }, { ...expected[1], value: p.weeklyStrengthSessions }]);
    }
    const speeds = await pool.query("select weekly_speed_sessions from training_plan_phases where plan_id=$1", [generated.id]);
    assert.ok(speeds.rows.every(row => row.weekly_speed_sessions == null));
    assert.equal((await a("plans/" + generated.id, { method: "DELETE" })).status, 204);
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
        workout_type: type === "Run" ? 1 : null,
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
    const importedRuns = (await get("runs")).filter(row => row.stravaId);
    assert.deepEqual(Object.fromEntries(importedRuns.map(row => [row.notes, row.type])),
      { Run: "Race", TrailRun: "Trail", VirtualRun: "Easy" });
    const imported = importedRuns[0];
    const changed = await edit("runs/" + imported.id, {
      updatedAt: imported.updatedAt, distanceMiles: 5.1, stravaId: null, notes: "Edited",
    });
    assert.equal(changed.status, 200);
    assert.equal((await changed.json()).stravaId, imported.stravaId);
    assert.equal((await (await post("strava/import?days=30", {})).json()).imported, 0);
    assert.equal((await a("strava/disconnect", { method: "DELETE" })).status, 204);
    assert.equal((await get("strava/status")).connected, false);
    const runs = await get("runs");
    assert.equal(runs.length, count + 3);
    assert.equal(runs.filter(r => r.stravaId).length, 3);
    assert.equal(runs.find(r => r.id === imported.id).notes, "Edited");
    assert.equal(runs.find(r => r.id === imported.id).distanceMiles, 5.1);
    assert.deepEqual(await (await b("runs")).json(), []);
    assert.equal((await redirect("callback?code=sample&state=" + params.get("state"), { cookie })).get("location"), destination + "error");
  });

  await t.test("weekly stats use local Mondays, count unweighted sessions and exclude future logs", async t => {
    // Keep the authenticated fixture valid at the frozen chart date.
    await pool.query("UPDATE user_sessions SET expires_at = '2030-04-01' WHERE user_id = $1", [owner]);
    t.mock.timers.enable({ apis: ["Date"], now: new Date("2030-03-11T12:00:00") });
    for (const date of ["2030-03-10", "2030-03-11", "2030-03-12"]) {
      assert.equal((await post("runs", { date, type: "Easy", distanceMiles: 2, durationSeconds: 1200 })).status, 201);
      assert.equal((await post(lifts, { date, exercises: [block("Bodyweight", set(0))] })).status, 201);
    }
    const runs = (await get("stats/runs?weeks=2")).weeklyMileage;
    assert.deepEqual(runs.map(w => [w.week, w.mileage]), [["2030-03-04", 2], ["2030-03-11", 2]]);
    const strength = (await get("stats/lifts?weeks=2")).weeklyTonnage;
    assert.deepEqual(strength.map(w => [w.week, w.sessionCount, w.tonnage]),
      [["2030-03-04", 1, 0], ["2030-03-11", 1, 0]]);
  });

  await testOwnership(t, { base, a, b, c, pool, server, api });
  await testRestDays(t, b);
});
