import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { testSwimUnits } from "./swim-units.mjs";
import { testPlanSync } from "./plan-sync.mjs";
import { testPlanLifecycle } from "./plan-lifecycle.mjs";
import { testPlanRepeat } from "./plan-repeat.mjs";
import { testEventResults } from "./event-results.mjs";
import { testEvents } from "./events.mjs";
import { testStatsPeriods } from "./stats-periods.mjs";
import { testTrackResults } from "./track-results.mjs";
import { activityDetails, addDays, metersToMiles, milesToMeters } from "../../../lib/planning/src/index.ts";

// Run inside the disposable Postgres suite. A has existing data, B is a fresh
// account. The callers carry separate session cookies and the trusted origin.
export async function testOwnership(t, { a, b, c, pool, server, api }) {
  async function request(client, path, method = "GET", body, status = 200) {
    const response = await client(path, { method, body: JSON.stringify(body) });
    assert.equal(response.status, status, method + " /" + path);
    if (status === 204) return;
    if (path.startsWith("export/")) return response.text();
    return response.json();
  }
  const post = (client, path, data) => request(client, path, "POST", data, 201);
  const denied = (path, method, body) => request(b, path, method, body, 404);
  const now = new Date();
  const date = new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const month = "calendar?year=" + date.slice(0, 4) + "&month=" + date.slice(5, 7);
  const [first, second] = await Promise.all([request(a, "profile"), request(b, "profile")]);
  assert.notEqual(first.id, second.id);

  await t.test("Calendar accepts only the three week starts and scopes changes to this athlete", async () => {
    assert.equal(second.weekStartsOn, 1);
    const save = (body, status) => request(b, "profile/calendar", "PATCH", body, status);
    for (const weekStartsOn of [0, 1, 6]) {
      const updated = await save({ weekStartsOn });
      assert.deepEqual(updated, { ...second, weekStartsOn, updatedAt: updated.updatedAt });
      assert.deepEqual(await request(b, "profile"), updated);
    }
    for (const weekStartsOn of [-1, 2, 3, 4, 5, 7, 1.5, null, "0", false, undefined]) {
      await save({ weekStartsOn }, 400);
    }
    await save({ weekStartsOn: 1, userId: first.id }, 400);
    assert.equal((await request(b, "profile")).weekStartsOn, 6);
    assert.deepEqual(await request(a, "profile"), first);
  });

  await t.test("profile, dashboard selections and notification settings belong to the session", async () => {
    assert.equal(second.displayName, null);
    assert.deepEqual(second.dashboardModalities, ["running", "strength"]);
    assert.deepEqual(second.notificationPreferences, {
      workoutReminders: false, activityImports: false, weeklySummary: false,
    });
    const saved = await request(b, "profile", "PUT", {
      userId: first.id, displayName: "Second", weekStartsOn: 1, primarySport: "general", focusAreas: ["Speed"],
      favoriteModalities: ["cycling"], trainingDaysPerWeek: 3,
    });
    assert.equal(saved.id, second.id);
    await request(b, "profile", "PATCH", { dashboardModalities: ["elliptical"] });
    await request(b, "profile/notifications", "PATCH", {
      workoutReminders: true, activityImports: false, weeklySummary: true,
    });
    const updated = await request(b, "profile?userId=" + first.id);
    assert.equal(updated.displayName, "Second");
    assert.deepEqual(updated.dashboardModalities, ["elliptical"]);
    assert.equal(updated.notificationPreferences.weeklySummary, true);
    assert.equal(updated.weekStartsOn, 6);
    assert.deepEqual(await request(a, "profile"), first);
  });

  // Deliberately reuse an import id between users and include an untrusted
  // userId in every body. Ownership always comes from the session cookie.
  const clientSessionId = randomUUID();
  const bodies = (tag, userId, miles, weightLbs) => {
    const common = { userId, clientSessionId, date, durationSeconds: 1800, notes: tag };
    return {
      runs: { ...common, type: "Easy", distanceMiles: miles },
      "lift-sessions": { ...common, name: tag, exercises: [
        { exerciseName: tag, sets: [{ weightLbs, reps: 5 }] },
      ] },
      "training-activities": { ...common, activityType: "cycling", durationMinutes: 30 },
    };
  };
  const payloadA = bodies("First private", second.id, 26.2, 200);
  payloadA["lift-sessions"].competition = true;
  payloadA["training-activities"].competition = true;
  const payloadB = bodies("Second private", first.id, 2, 50);
  const addresses = Object.keys(payloadA);
  const own = {};
  for (const path of addresses) own[path] = await post(a, path, payloadA[path]);
  const lift = own["lift-sessions"];
  const exercise = lift.exercises[0];
  const set = exercise.sets[0];

  await t.test("a new athlete has empty lists, reports, calendar, exports and exercise history", async () => {
    for (const path of addresses) assert.deepEqual(await request(b, path + "?userId=" + first.id), [], path);
    assert.deepEqual(await request(b, "lift-sessions/previous?date=" + date), []);
    assert.ok(!(await request(b, "exercise-names")).includes("First private"));
    assert.deepEqual((await request(b, month)).days, {});
    const dashboard = await request(b, "dashboard");
    assert.equal(dashboard.workoutsThisWeek, 0);
    assert.equal(dashboard.tonnageThisMonth, 0);
    assert.equal(dashboard.runMileageThisYear, 0);
    assert.deepEqual(dashboard.recentActivity, []);
    assert.equal((await request(b, "stats/runs")).totalRuns, 0);
    assert.equal((await request(b, "stats/lifts")).totalTonnage, 0);
    assert.equal((await request(b, "prs/runs")).longestRun, null);
    assert.deepEqual(await request(b, "prs/lifts"), []);
    for (const path of ["export/runs", "export/lifts"]) {
      assert.equal((await request(b, path)).trim().split("\n").length, 1, path);
      assert.match(await request(a, path), /First private/);
    }
  });

  for (const path of ["lift-sessions", "training-activities"]) {
    await t.test(path + " competition filters respect the owner, dates and ordinary workouts", async () => {
      const saved = [];
      const save = async (day, competition) => {
        const row = await post(b, path, { ...payloadB[path], clientSessionId: randomUUID(), date: day, competition });
        saved.push(row.id);
        return row.id;
      };
      const ids = async query => (await request(b, path + query)).map(row => row.id);
      try {
        // Account A also has competitions today, and cannot be selected by query.
        const race = await save(date, true);
        const ordinary = await save(addDays(date, 1), false);
        const future = await save(addDays(date, 2), true);
        assert.deepEqual(await ids(""), [future, ordinary, race]);
        assert.deepEqual(await ids("?competition=true&userId=" + first.id), [future, race]);
        assert.deepEqual(await ids("?competition=false"), [ordinary]);
        assert.deepEqual(await ids("?competition=true&dateTo=" + date), [race]);
        assert.deepEqual(await ids("?competition=false&dateTo=" + date), []);
        assert.deepEqual(await ids("?competition=true&dateFrom=" + addDays(date, 1)), [future]);
        if (path === "lift-sessions") {
          assert.deepEqual(await ids("?competition=false&exerciseName=Second%20private&limit=1"), [ordinary]);
        }
        for (const invalid of ["", "0", "1", "yes", "true&competition=false"]) {
          await request(b, path + "?competition=" + invalid, "GET", undefined, 400);
        }
      } finally {
        for (const id of saved) await request(b, path + "/" + id, "DELETE", undefined, 204);
      }
    });
  }

  await testStatsPeriods(t, { b, first, request, post, date });
  await testEventResults(t, { a, b, date, request, post });

  await t.test("run stats and dashboard weight pace by miles for the signed-in athlete and their reporting period", async () => {
    // A already has a run today. Neither report for B should include it.
    const paces = async () => {
      const stats = await request(b, "stats/runs?allTime=true&userId=" + first.id);
      const dashboard = await request(b, "dashboard?userId=" + first.id);
      return [stats.avgPace, dashboard.avgPaceThisMonth];
    };
    const saved = [];
    const run = async (date, distanceMiles, minutes) => {
      saved.push(await post(b, "runs", { type: "Easy", date, distanceMiles, durationSeconds: minutes * 60 }));
    };
    try {
      assert.deepEqual(await paces(), [null, null]);
      await run(date, 3, 27);
      assert.deepEqual(await paces(), [9, 9]);
      await run(date, 10, 100);
      assert.deepEqual(await paces(), [127 / 13, 127 / 13]);
      await run(addDays(date.slice(0, 7) + "-01", -1), 2, 16);
      assert.deepEqual(await paces(), [143 / 15, 127 / 13]);
    } finally {
      for (const row of saved) await request(b, "runs/" + row.id, "DELETE", undefined, 204);
    }
  });

  await t.test("foreign workout and child ids return 404 without changing an owner's log", async () => {
    const runPath = "runs/" + own.runs.id;
    const liftPath = "lift-sessions/" + lift.id;
    const exercisePath = "exercises/" + exercise.id;
    const setPath = "sets/" + set.id;
    await denied(runPath, "GET");
    await denied(runPath, "PATCH", { distanceMiles: 0.5, updatedAt: own.runs.updatedAt });
    const ride = own["training-activities"];
    await denied("training-activities/" + ride.id, "GET");
    await denied("training-activities/" + ride.id, "PATCH", { competition: false, durationSeconds: 60, updatedAt: ride.updatedAt });
    await denied(liftPath + "/full", "PUT", {
      date, name: "Changed", competition: false, durationSeconds: 60, updatedAt: lift.updatedAt, exercises: [
        { exerciseName: "Press", sets: [{ setNumber: 1, weightLbs: 15, reps: 4 }] },
      ],
    });
    await denied(liftPath, "GET");
    await denied(liftPath, "PATCH", { name: "Changed", competition: false });
    await denied(liftPath + "/exercises", "POST", { exerciseName: "New" });
    await denied(exercisePath, "PATCH", { exerciseName: "Changed" });
    await denied(exercisePath + "/sets", "POST", { weightLbs: 70, reps: 1 });
    await denied(setPath, "PATCH", { reps: 1 });
    for (const path of [setPath, exercisePath, liftPath, runPath, "training-activities/" + own["training-activities"].id]) {
      await denied(path, "DELETE");
    }
    assert.deepEqual(await request(a, runPath), own.runs);
    assert.deepEqual(await request(a, liftPath), lift);
    assert.deepEqual(await request(a, "training-activities/" + ride.id), ride);
  });

  const other = {};
  await t.test("a shared clientSessionId deduplicates separately for each athlete", async () => {
    for (const path of addresses) {
      other[path] = await post(b, path, payloadB[path]);
      assert.notEqual(other[path].id, own[path].id);
      assert.deepEqual(await request(b, path, "POST", payloadB[path]), other[path]);
      assert.deepEqual(await request(a, path, "POST", payloadA[path]), own[path]);
      const list = await request(b, path + "?dateFrom=" + date + "&dateTo=" + date);
      assert.deepEqual(list.map(row => row.id), [other[path].id]);
      assert.ok(!(await request(a, path)).some(row => row.id === other[path].id));
    }
  });

  await t.test("reports, PRs, filters and exports reflect only the signed-in athlete", async () => {
    const dashboard = await request(b, "dashboard");
    assert.equal(dashboard.longestRunEver, 2);
    assert.equal(dashboard.recentActivity.length, 3);
    assert.ok(dashboard.recentActivity.every(row => row.detail === "Second private"));
    const days = (await request(b, month)).days;
    assert.deepEqual(Object.keys(days), [date]);
    const day = days[date];
    assert.equal(day.totalMiles, 2);
    assert.equal(day.totalTonnage, 250);
    assert.equal(day.totalActivityMinutes, 30);
    assert.deepEqual(day.lifts[0].exerciseNames, ["Second private"]);
    assert.equal((await request(b, "stats/runs")).totalMiles, 2);
    const stats = await request(b, "stats/lifts");
    assert.equal(stats.totalSessions, 1);
    assert.equal(stats.totalTonnage, 250);
    assert.deepEqual(stats.exerciseBests.map(row => row.exerciseName), ["Second private"]);
    assert.equal((await request(b, "prs/runs")).longestRun.id, other.runs.id);
    const records = await request(b, "prs/lifts");
    assert.equal(records.length, 1);
    assert.equal(records[0].maxWeight.sessionId, other["lift-sessions"].id);
    assert.deepEqual(await request(b, "lift-sessions?exerciseName=First%20private"), []);
    assert.equal((await request(b, "lift-sessions?exerciseName=Second%20private")).length, 1);
    const previous = await request(b, "lift-sessions/previous?date=" + date);
    assert.deepEqual(previous.map(row => row.exerciseName), ["Second private"]);
    const names = await request(b, "exercise-names");
    assert.ok(names.includes("Second private") && !names.includes("First private"));
    for (const path of ["export/runs", "export/lifts"]) {
      const csv = await request(b, path);
      assert.equal(csv.trim().split("\n").length, 2);
      assert.match(csv, /Second private/);
      assert.doesNotMatch(csv, /First private/);
      assert.doesNotMatch(await request(a, path), /Second private/);
    }
  });

  await t.test("competition flags default off, persist through edits and appear only on the owner's calendar", async () => {
    const dayA = (await request(a, month)).days[date];
    const dayB = (await request(b, month)).days[date];
    for (const [path, group] of [["lift-sessions", "lifts"], ["training-activities", "activities"]]) {
      assert.equal(own[path].competition, true);
      assert.equal(dayA[group].find(row => row.id === own[path].id).competition, true);
      assert.equal(other[path].competition, false);
      assert.equal(dayB[group][0].competition, false);
      const route = path + "/" + other[path].id;
      const patch = (row, changes, status = 200) => request(b, route, "PATCH", { updatedAt: row.updatedAt, ...changes }, status);
      await patch(other[path], { competition: "false" }, 400);
      const flagged = await patch(other[path], { competition: true });
      assert.equal(flagged.competition, true);
      const revised = await patch(flagged, { notes: "New notes" });
      assert.equal(revised.competition, true);
      assert.equal((await request(b, route)).competition, true);
      assert.equal((await request(b, path))[0].competition, true);
      assert.equal((await request(b, month)).days[date][group][0].competition, true);
      if (path === "lift-sessions") {
        const replace = (row, competition) => request(b, route + "/full", "PUT", {
          date, competition, updatedAt: row.updatedAt, exercises: payloadB[path].exercises,
        });
        const normal = await replace(revised, false);
        assert.equal(normal.competition, false);
        assert.equal((await replace(normal, true)).competition, true);
      } else {
        assert.equal((await patch(revised, { competition: false })).competition, false);
      }
    }
  });

  await t.test("owners can edit their own workout tree and delete their own logs", async () => {
    const runPath = "runs/" + other.runs.id;
    const liftPath = "lift-sessions/" + other["lift-sessions"].id;
    await request(a, liftPath, "GET", undefined, 404);
    assert.equal((await request(b, runPath, "PATCH", { notes: "Edited", updatedAt: other.runs.updatedAt })).notes, "Edited");
    assert.equal((await request(b, liftPath, "PATCH", { name: "Edited" })).name, "Edited");
    const extra = await post(b, liftPath + "/exercises", { exerciseName: "Extra" });
    const exercisePath = "exercises/" + extra.id;
    await request(b, exercisePath, "PATCH", { exerciseName: "Extra edited" });
    const added = await post(b, exercisePath + "/sets", { weightLbs: 20, reps: 3 });
    const setPath = "sets/" + added.id;
    await request(b, setPath, "PATCH", { reps: 4 });
    assert.equal((await request(b, liftPath)).totalTonnage, 330);
    for (const path of [setPath, exercisePath, liftPath, runPath, "training-activities/" + other["training-activities"].id]) {
      await request(b, path, "DELETE", undefined, 204);
    }
    for (const path of addresses) assert.deepEqual(await request(b, path), []);
  });

  await t.test("goals, manual results and records", async t => {
    const today = "2025-03-15";
    const onDay = (path, day = today) => path + "?today=" + day;
    const read = (path, day) => request(b, onDay(path, day));
    const create = (path, body) => post(b, onDay(path), { ...body, userId: first.id });
    const edit = (path, body, status = 200) => request(b, onDay(path), "PATCH", body, status);
    const remove = path => request(b, path, "DELETE", undefined, 204);
    const fiveK = { sport: "run", metric: "time", distanceMeters: 5000 };
    const bench = { sport: "strength", metric: "weight", exerciseName: "Bench Press", reps: 1 };
    const floors = { sport: "stairmaster", metric: "floors" };
    const goal = async id => (await read("goals")).find(g => g.id === id);
    const fastest = async () => (await read("prs/runs")).fastestDistances.find(item => item.label === "5K").run;

    await t.test("invalid measures, dates and values fail before writing and partial edits validate merged fields", async () => {
      for (const path of ["goals", "results", "prs/runs", "prs/lifts", "prs/performances"]) {
        await request(b, onDay(path, "2025-02-29"), "GET", undefined, 400);
      }
      for (const [measure, value] of [
        [fiveK, 0], [fiveK, -1], [fiveK, 360000], [fiveK, 1234.567],
        [{ ...fiveK, distanceMeters: 0 }, 10], [{ ...fiveK, distanceMeters: 5000.001 }, 10],
        [{ ...fiveK, distanceMeters: 100000000 }, 10], [{ ...fiveK, activityDetail: "ruck" }, 10],
        [{ sport: "sauna", metric: "duration" }, 20], [{ sport: "cycling", metric: "duration" }, 360000],
        [floors, 0], [floors, 1.5], [{ ...floors, metric: "steps" }, 2.5],
        [{ ...bench, reps: 1001 }, 1], [{ ...bench, reps: 0 }, 1], [{ ...bench, reps: 2.5 }, 1],
        [{ ...bench, exerciseName: " " }, 0], [bench, -1], [bench, 1000000000], [bench, 1.2345],
      ]) {
        await request(b, onDay("goals"), "POST", { ...measure, targetValue: value }, 400);
        await request(b, onDay("results"), "POST", { ...measure, value, date: today }, 400);
      }
      for (const targetDate of ["2025-02-29", "2025-03-14"]) {
        await request(b, onDay("goals"), "POST", { ...fiveK, targetValue: 1200, targetDate }, 400);
      }
      for (const date of ["0000-01-01", "2025-02-29", "2025-03-16"]) {
        await request(b, onDay("results"), "POST", { ...fiveK, value: 1100, date }, 400);
      }
      assert.deepEqual(await read("goals"), []);
      assert.deepEqual(await read("results"), []);
      const g = await create("goals", { ...bench, targetValue: 0, reps: 1000, targetDate: today });
      const r = await create("results", { ...fiveK, value: 359999.99, date: today });
      assert.equal(g.targetValue, 0);
      assert.equal(r.value, 359999.99);
      for (const changes of [{}, { sport: "cycling" }, { exerciseName: "Row" }, { distanceMeters: 1 },
        { reps: 0 }, { reps: null }, { reps: 1.5 }, { targetDate: "2025-03-14" }, { targetValue: -1 }]) {
        await edit("goals/" + g.id, changes, 400);
      }
      for (const changes of [{}, { value: 0 }, { value: 1200.001 }, { date: "2025-03-16" },
        { distanceMeters: null }, { notes: "x".repeat(2001) }, { reps: 1 }]) {
        await edit("results/" + r.id, changes, 400);
      }
      assert.deepEqual(await goal(g.id), g);
      assert.deepEqual(await read("results"), [r]);
      const updated = await edit("goals/" + g.id, { reps: 5, targetValue: 205.125, targetDate: null });
      assert.deepEqual([updated.reps, updated.targetValue, updated.targetDate], [5, 205.125, null]);
      const changed = await edit("results/" + r.id, { ...bench, reps: 5, value: 205.125 });
      assert.equal(changed.distanceMeters, null);
      assert.equal((await goal(g.id)).reached.sourceId, r.id);
      await remove("results/" + r.id);
      await remove("goals/" + g.id);
    });

    await t.test("a manual record affects only the owner's PRs and goals, leaving every workout report intact", async () => {
      const reports = ["dashboard", "calendar?year=2025&month=3", "stats/runs", "stats/lifts", ...addresses,
        "export/runs", "export/lifts", "exercise-names", "plans"];
      const snapshot = () => Promise.all(reports.map(path => request(b, path)));
      const initial = await snapshot();
      const distance = { sport: "run", metric: "distance" };
      const g = await create("goals", { ...distance, targetValue: 32186.88 });
      assert.equal(g.best, null);
      assert.equal(g.reached, null);
      const r = await create("results", { ...distance, value: 35405.568, date: today, notes: "  Long run  " });
      assert.equal(r.notes, "Long run");
      assert.equal("userId" in g || "userId" in r, false);
      const best = { source: "result", sourceId: r.id, value: r.value, date: today };
      assert.deepEqual((await goal(g.id)).reached, best);
      assert.deepEqual((await goal(g.id)).best, best);
      assert.deepEqual((await read("goals", "2025-03-14"))[0].best, null);
      assert.deepEqual(await read("results", "2025-03-14"), []);
      const records = await read("prs/runs");
      assert.equal(records.fastestDistances.length, 6);
      assert.ok(records.fastestDistances.every(record => record.run === null));
      assert.deepEqual(records.longestRun, { source: "result", sourceId: r.id, id: r.id, date: today,
        distanceMiles: 22, durationSeconds: null, type: "Added by hand" });
      assert.deepEqual(await snapshot(), initial);
      assert.deepEqual(await request(a, "goals?userId=" + second.id), []);
      assert.deepEqual(await request(a, "results?userId=" + second.id), []);
      assert.ok(!(await request(a, "prs/performances")).some(row => row.source === "result" && row.sourceId === r.id));
      for (const [path, patch] of [["goals/" + g.id, { targetValue: 1 }], ["results/" + r.id, { value: 1 }]]) {
        await request(a, path, "PATCH", patch, 404);
        await request(a, path, "DELETE", undefined, 404);
      }
      assert.deepEqual(await read("results"), [r]);
      const edited = await edit("results/" + r.id, { value: 30000, notes: null });
      assert.equal(edited.notes, null);
      assert.equal((await goal(g.id)).reached, null);
      await remove("goals/" + g.id);
      assert.deepEqual(await read("results"), [edited]);
      await remove("results/" + r.id);
      assert.deepEqual(await read("goals"), []);
      assert.equal((await read("prs/runs")).longestRun, null);
    });

    await t.test("5K records and goals agree on distance, future dates, edited workouts and the earliest qualifying day", async () => {
      const g = await create("goals", { ...fiveK, targetValue: 1200 });
      const run = (date, distanceMiles, durationSeconds) => post(b, "runs", { date, distanceMiles, durationSeconds, type: "Race" });
      const short = await run("2025-03-10", 3.07, 1000);
      const future = await run("2025-03-16", 3.1, 900);
      assert.equal(await fastest(), null);
      assert.equal((await goal(g.id)).best, null);
      const slow = await run("2025-03-11", 3.08, 1290);
      const race = await run(today, 3.1, 1190);
      assert.deepEqual((await goal(g.id)).reached, { source: "run", sourceId: race.id, date: today, value: 1190 });
      assert.equal((await fastest()).sourceId, race.id);
      const path = "runs/" + race.id;
      const edited = await edit(path, { updatedAt: race.updatedAt, durationSeconds: 1220 });
      assert.equal((await goal(g.id)).reached, null);
      await edit(path, { updatedAt: edited.updatedAt, durationSeconds: 1190 });
      const earlier = await create("results", { ...fiveK, value: 1195.12, date: "2025-03-12" });
      assert.equal((await goal(g.id)).best.sourceId, race.id);
      assert.deepEqual((await goal(g.id)).reached, { source: "result", sourceId: earlier.id, date: earlier.date, value: 1195.12 });
      await remove(path);
      assert.equal((await fastest()).source, "result");
      assert.equal((await fastest()).durationSeconds, 1195.12);
      await remove("results/" + earlier.id);
      assert.equal((await goal(g.id)).reached, null);
      assert.equal((await goal(g.id)).best.value, 1290);
      assert.equal((await fastest()).id, slow.id);
      const long = await run(today, 5.2, 2400);
      const distance = await create("goals", { sport: "run", metric: "distance", targetValue: 8368.589 });
      assert.equal(distance.reached.sourceId, long.id);
      assert.equal((await fastest()).id, slow.id);
      await remove("goals/" + distance.id);
      await remove("goals/" + g.id);
      for (const r of [short, future, slow, long]) await remove("runs/" + r.id);
    });

    await t.test("lift spelling, rep targets and manual records leave estimated strength and session volume separate", async () => {
      const g = await create("goals", { ...bench, targetValue: 225 });
      const workout = await post(b, "lift-sessions", {
        date: "2025-03-10", exercises: [{ exerciseName: "Bench   press", sets: [{ weightLbs: 205, reps: 5 }] }],
      });
      assert.equal((await goal(g.id)).best.value, 205);
      assert.equal((await goal(g.id)).reached, null);
      const manual = await create("results", { ...bench, exerciseName: "BENCH PRESS", value: 225, reps: 3, date: today });
      assert.equal((await goal(g.id)).reached.sourceId, manual.id);
      const edited = await edit("goals/" + g.id, { reps: 5 });
      assert.equal(edited.best.value, 205);
      assert.equal(edited.reached, null);
      const prs = await read("prs/lifts");
      assert.equal(prs.length, 1);
      assert.equal(prs[0].exerciseName, "BENCH PRESS");
      for (const record of [prs[0].maxWeight, prs[0].best1RM]) {
        assert.equal(record.source, "result");
        assert.equal(record.sourceId, manual.id);
        assert.equal(record.sessionId, null);
      }
      assert.equal(prs[0].maxSessionTonnage.sessionId, workout.id);
      assert.equal(prs[0].maxSessionTonnage.tonnage, 1025);
      await remove("lift-sessions/" + workout.id);
      assert.equal((await read("prs/lifts"))[0].maxSessionTonnage, null);
      await edit("results/" + manual.id, { value: 0, reps: 20 });
      const bodyweight = await edit("goals/" + g.id, { reps: 20, targetValue: 0 });
      assert.equal(bodyweight.reached.value, 20);
      await remove("results/" + manual.id);
      await remove("goals/" + g.id);
    });

    await t.test("activity performances retain swim units, stair counts, ruck details and duration fallback", async () => {
      const timed = { sport: "swimming", metric: "time", distanceMeters: 400 };
      const ruck = { sport: "hiking", metric: "carried_weight", activityDetail: "ruck" };
      const goals = await Promise.all([[timed, 360], [floors, 60], [ruck, 30]].map(([m, targetValue]) =>
        create("goals", { ...m, targetValue })));
      const log = (activityType, details) => post(b, "training-activities", { activityType, date: today, durationMinutes: 25, ...details });
      const swim = await log("swimming", { durationSeconds: 380, distanceMiles: metersToMiles(400), distanceUnit: "m" });
      const climb = await log("stairmaster", { floorsClimbed: 65, stepsClimbed: 1300 });
      const hike = await log("hiking", { activityDetail: "ruck", carriedWeightLbs: 35 });
      const records = await read("prs/performances");
      const entry = id => records.find(p => p.source === "activity" && p.sourceId === id);
      assert.equal(entry(swim.id).distanceMeters, 400);
      assert.equal(entry(swim.id).distanceUnit, "m");
      assert.equal(entry(climb.id).duration, 1500);
      assert.equal(entry(climb.id).steps, 1300);
      assert.equal(entry(hike.id).carried_weight, 35);
      const [swimGoal, climbGoal, ruckGoal] = await Promise.all(goals.map(g => goal(g.id)));
      assert.equal(swimGoal.best.value, 380);
      assert.equal(swimGoal.reached, null);
      assert.equal(climbGoal.reached.sourceId, climb.id);
      assert.equal(ruckGoal.reached.sourceId, hike.id);
      const added = await create("results", { ...timed, date: today, value: 350 });
      assert.equal((await goal(swimGoal.id)).reached.sourceId, added.id);
      await remove("results/" + added.id);
      for (const activity of [swim, climb, hike]) await remove("training-activities/" + activity.id);
      for (const g of goals) await remove("goals/" + g.id);
    });
  });

  await t.test("templates and their exercises are readable and replaceable only by their owner", async () => {
    const body = { name: "Private routine", exercises: [{ exerciseName: "Private" }] };
    const template = await post(a, "templates", { ...body, userId: second.id });
    const path = "templates/" + template.id;
    assert.deepEqual(await request(b, "templates"), []);
    await denied(path, "GET");
    await denied(path, "PUT", { ...body, name: "Changed" });
    await denied(path, "DELETE");
    assert.deepEqual(await request(a, path), template);
    const updated = await request(a, path, "PUT", { ...body, exercises: [{ exerciseName: "Changed" }] });
    assert.equal(updated.exercises[0].exerciseName, "Changed");
    await request(a, path, "DELETE", undefined, 204);
  });

  await t.test("template choices are shared, but saved plans and phase edits stay private", async () => {
    assert.deepEqual(await request(b, "plans/prebuilt-templates"), await request(a, "plans/prebuilt-templates"));
    const body = { name: "Private plan", totalWeeks: 1, phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 1 }] };
    const plan = await post(a, "plans", { ...body, userId: second.id });
    const path = "plans/" + plan.id;
    const phasePath = "/phases/" + plan.phases[0].id;
    assert.deepEqual(await request(b, "plans"), []);
    await denied(path, "GET");
    await denied(path, "PUT", { ...body, name: "Changed" });
    await denied(path + "/notes", "PATCH", { notes: "Changed" });
    await denied(path + phasePath, "PATCH", { notes: "Changed" });
    await denied(path, "DELETE");
    const ownPlan = await post(b, "plans", body);
    await denied("plans/" + ownPlan.id + phasePath, "PATCH", { notes: "Changed" });
    assert.deepEqual(await request(a, path), plan);
    await request(a, path + "/notes", "PATCH", { notes: "Owner update" });
    assert.equal((await request(a, path)).notes, "Owner update");
    await request(a, path, "DELETE", undefined, 204);
    await request(b, "plans/" + ownPlan.id, "DELETE", undefined, 204);
  });

  await t.test("POST and PUT check new workout templates and preserve deleted references only within their plan", async () => {
    const routine = { name: "Legs", exercises: [{ exerciseName: "Squat", defaultSets: 3, defaultReps: 5 }] };
    const legs = await post(a, "templates", routine);
    const replacement = await post(a, "templates", { ...routine, name: "Lower body" });
    const foreign = await post(b, "templates", routine);
    const session = { id: randomUUID(), date: "2096-01-08", title: "Legs", notes: "Easy", sport: "strength", templateId: legs.id };
    const planBody = (sessions, interval = "weeks") => ({
      name: "Strength", startDate: "2096-01-01", totalWeeks: 2,
      phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 2 }],
      programming: { interval, weeks: 2, sessions },
    });
    const plan = await post(a, "plans", planBody([session]));
    const path = "plans/" + plan.id;
    const planned = s => ({ ...s, status: "planned", workout: null, skipReason: null });
    assert.deepEqual((await request(a, path)).programming.sessions, [planned(session)]);
    const unavailable = { error: "A workout template you picked is no longer available. Choose another." };
    for (const templateId of [foreign.id, 2147483647]) {
      const body = planBody([{ ...session, templateId }, { ...session, id: randomUUID() }]);
      assert.deepEqual(await request(a, "plans", "POST", body, 400), unavailable);
      assert.deepEqual(await request(a, path, "PUT", body, 400), unavailable);
    }
    assert.deepEqual(await request(a, path), plan);

    const updated = { ...session, templateId: replacement.id };
    const saved = await request(a, path, "PUT", planBody([updated]));
    assert.deepEqual(saved.programming.sessions, [planned(updated)]);
    const templatePath = "templates/" + replacement.id;
    await request(a, templatePath, "PUT", { name: "Renamed", exercises: [{ exerciseName: "Leg press" }] });
    assert.deepEqual(await request(a, path), saved);
    await request(a, templatePath, "DELETE", undefined, 204);
    assert.deepEqual(await request(a, path), saved);

    // Only Jan 1 is editable. Jan 8 must round trip unchanged even after deletion.
    const copy = { ...updated, id: randomUUID(), date: "2096-01-01" };
    const copied = await request(a, path, "PUT", planBody([copy, ...saved.programming.sessions], "day"));
    assert.deepEqual(copied.programming.sessions, [planned(copy), planned(updated)]);
    assert.deepEqual(await request(a, path), copied);
    assert.deepEqual(await request(a, "plans", "POST", planBody([copy]), 400), unavailable);
    const unrelated = await post(a, "plans", { ...planBody([]), forGroup: true });
    assert.deepEqual(await request(a, "plans/" + unrelated.id, "PUT", planBody([copy]), 400), unavailable);
    await request(a, path, "PUT", planBody([copy, { ...updated, templateId: legs.id }], "day"), 400);
    assert.deepEqual(await request(a, path), copied);
    await request(a, path, "DELETE", undefined, 204);
    await request(a, "plans/" + unrelated.id, "DELETE", undefined, 204);
  });

  await t.test("links and target updates require both the plan and workout owner", async () => {
    const sessions = ["cycling", "run", "strength"].map(sport => ({ id: randomUUID(), sport, date, title: sport }));
    const body = {
      name: "Owner check", startDate: date, totalWeeks: 1,
      phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 1, volumeTargets: [{ sport: "cycling", metric: "minutes", value: 45 }] }],
      programming: { interval: "day", weeks: 1, sessions },
    };
    const pa = await post(a, "plans", body);
    const pb = await post(b, "plans", body);
    const path = (plan, i = 0) => "plans/" + plan.id + "/sessions/" + sessions[i].id;
    const ride = own["training-activities"];
    const link = { kind: "activity", workoutId: ride.id };
    await denied(path(pa) + "/link", "PUT", link);
    await denied(path(pa) + "/skip", "PUT", { reason: "Other" });
    await denied(path(pa) + "/link", "DELETE");
    await denied("plans/" + pa.id + "/phases/" + pa.phases[0].id, "PATCH", { volumeTargets: [] });
    await denied(path(pb) + "/link", "PUT", link);
    await denied(path(pb, 1) + "/link", "PUT", { kind: "run", workoutId: own.runs.id });
    await denied(path(pb, 2) + "/link", "PUT", { kind: "lift", workoutId: lift.id });
    await request(a, path(pa) + "/link", "PUT", link, 204);
    await denied(path(pb) + "/link", "PUT", link);
    await denied(path(pa) + "/link", "DELETE");
    const ridePath = "training-activities/" + ride.id;
    const rejection = await request(a, ridePath, "PATCH", { updatedAt: ride.updatedAt, activityType: "swimming" }, 409);
    assert.equal(rejection.code, "linked_sport");
    const revised = await request(a, ridePath, "PATCH", { updatedAt: ride.updatedAt, durationSeconds: 2280 });
    const current = await request(a, "plans/" + pa.id);
    assert.equal(current.programming.sessions[0].workout.durationSeconds, 2280);
    assert.equal(current.phases[0].volumeTargets[0].value, 45);
    assert.equal((await request(b, "plans/" + pb.id)).programming.sessions[0].status, "planned");
    await request(a, path(pa) + "/link", "DELETE", undefined, 204);
    assert.equal((await request(a, ridePath, "PATCH", { updatedAt: revised.updatedAt, activityType: "swimming" })).activityType, "swimming");
    await request(a, "plans/" + pa.id, "DELETE", undefined, 204);
    await request(b, "plans/" + pb.id, "DELETE", undefined, 204);
  });

  const sports = { activityType: "sports", date, durationMinutes: 90 };
  const details = ({ sportType, sportName, sportSession }) => [sportType, sportName, sportSession];
  const patch = (activity, changes, status) => request(b, "training-activities/" + activity.id, "PATCH",
    { updatedAt: activity.updatedAt, ...changes }, status);

  await t.test("a game is a private Sports workout, separate from competition, run mileage and lifting volume", async () => {
    const game = await post(b, "training-activities", { ...sports,
      sportType: "soccer", sportSession: "game", sportName: "Ignored", distanceMiles: 7.75,
    });
    assert.deepEqual(details(game), ["soccer", null, "game"]);
    assert.equal(game.competition, false);
    const path = "training-activities/" + game.id;
    const day = (await request(b, month)).days[date];
    assert.deepEqual(details(day.activities[0]), details(game));
    assert.equal(day.activities[0].competition, false);
    assert.equal(day.totalActivityMinutes, 90);
    assert.equal(day.totalMiles, 0);
    assert.equal(day.totalTonnage, 0);
    const dashboard = await request(b, "dashboard");
    assert.equal(dashboard.recentActivity[0].summary, "Soccer game");
    assert.equal(dashboard.recentActivity[0].durationSeconds, 5400);
    assert.equal(dashboard.workoutsThisWeek, 1);
    assert.equal(dashboard.runMileageThisWeek, 0);
    assert.equal(dashboard.tonnageThisWeek, 0);
    assert.deepEqual((await request(b, "training-activities"))[0], game);
    await request(a, path, "GET", undefined, 404);
    await request(a, path, "PATCH", { updatedAt: game.updatedAt, sportType: "rugby" }, 404);
    assert.ok(!(await request(a, "training-activities")).some(row => row.id === game.id));
    assert.ok(!(await request(a, month)).days[date].activities.some(row => row.id === game.id));
    assert.deepEqual(await request(b, path), game);

    const flagged = await patch(game, { competition: true });
    assert.deepEqual(details(flagged), details(game));
    assert.equal((await request(b, month)).days[date].activities[0].competition, true);
    const session = { id: randomUUID(), title: "Tennis", sport: "sports", sportType: "tennis", date };
    const plan = await post(b, "plans", {
      name: "Sports", startDate: date, totalWeeks: 1,
      phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 1, volumeTargets: [{ sport: "sports", metric: "sessions", value: 2 }] }],
      programming: { interval: "day", weeks: 1, sessions: [session] },
    });
    const link = "plans/" + plan.id + "/sessions/" + session.id + "/link";
    await request(b, link, "PUT", { kind: "activity", workoutId: game.id }, 204);
    const rugby = await patch(flagged, { sportType: "rugby" });
    assert.deepEqual(details(rugby), ["rugby", null, "game"]);
    assert.equal((await patch(rugby, { activityType: "cycling" }, 409)).code, "linked_sport");
    assert.equal((await request(b, "plans/" + plan.id)).programming.sessions[0].status, "completed");
    await request(b, link, "DELETE", undefined, 204);
    assert.deepEqual(details(await patch(rugby, { activityType: "cycling" })), [null, null, null]);
    await request(b, "plans/" + plan.id, "DELETE", undefined, 204);
  });

  await t.test("sport choice, optional Other name and Practice or Game follow the merged activity", async () => {
    const reject = changes => request(b, "training-activities", "POST", { ...sports, ...changes }, 400);
    for (const sportType of [undefined, "", null]) {
      assert.equal((await reject({ sportType })).error, "Choose which sport you played.");
    }
    await reject({ sportType: "rowing" });
    await reject({ sportType: "rugby", sportSession: "tournament" });
    await reject({ sportType: "other", sportName: "x".repeat(41) });
    const other = { sportType: "other", sportName: "  Spikeball  ", sportSession: "practice" };
    const game = await post(b, "training-activities", { ...sports, ...other });
    assert.deepEqual(details(game), ["other", "Spikeball", "practice"]);
    assert.equal((await request(b, "dashboard")).recentActivity[0].summary, "Spikeball practice");
    assert.deepEqual(details((await request(b, month)).days[date].activities.find(row => row.id === game.id)), details(game));
    await patch(game, { sportName: "x".repeat(41) }, 400);
    await patch(game, { sportType: null }, 400);
    await patch(game, { sportSession: "playoff" }, 400);
    const changed = await patch(game, { rpe: 8 });
    assert.deepEqual(details(changed), details(game));
    const renamed = await patch(changed, { sportName: "  " + "a".repeat(40) + "  ", sportSession: null });
    assert.deepEqual(details(renamed), ["other", "a".repeat(40), null]);
    const cleared = await patch(renamed, { sportName: "  ", sportSession: "" });
    assert.deepEqual(details(cleared), ["other", null, null]);
    const known = await patch(cleared, { ...other, sportType: "tennis" });
    assert.deepEqual(details(known), ["tennis", null, "practice"]);
    const bike = await post(b, "training-activities", { ...sports, ...other, activityType: "cycling" });
    assert.deepEqual(details(bike), [null, null, null]);
    const stillBike = await patch(bike, other);
    assert.deepEqual(details(stillBike), [null, null, null]);
    assert.equal((await patch(stillBike, { activityType: "sports" }, 400)).error, "Choose which sport you played.");
    const converted = await patch(stillBike, { activityType: "sports", ...other });
    assert.deepEqual(details(converted), details(game));
    assert.deepEqual(details(await patch(converted, { ...other, activityType: "cycling" })), [null, null, null]);
  });

  const stairs = { activityType: "stairmaster", date, durationMinutes: 25, distanceMiles: 1.25 };
  const counts = ({ floorsClimbed, stepsClimbed }) => [floorsClimbed, stepsClimbed];
  await t.test("StairMaster counts stay independent, appear on the calendar and are private to the athlete", async () => {
    const climb = await post(b, "training-activities", { ...stairs, floorsClimbed: 64 });
    assert.deepEqual(counts(climb), [64, null]);
    const path = "training-activities/" + climb.id;
    const both = await patch(climb, { stepsClimbed: 1024 });
    assert.deepEqual(counts(both), [64, 1024]);
    assert.equal(both.distanceMiles, 1.25);
    const inList = async client => (await request(client, "training-activities")).find(row => row.id === climb.id);
    const inCalendar = async client => (await request(client, month)).days[date].activities.find(row => row.id === climb.id);
    assert.deepEqual(await inList(b), both);
    assert.deepEqual(counts(await inCalendar(b)), counts(both));
    await request(a, path, "GET", undefined, 404);
    await request(a, path, "PATCH", { updatedAt: both.updatedAt, stepsClimbed: 1 }, 404);
    assert.equal(await inList(a), undefined);
    assert.equal(await inCalendar(a), undefined);
    assert.deepEqual(await request(b, path), both);

    const unchanged = await patch(both, { notes: "Steady" });
    assert.deepEqual(counts(unchanged), counts(both));
    const stepsOnly = await patch(unchanged, { floorsClimbed: null });
    assert.deepEqual(counts(stepsOnly), [null, 1024]);
    const cleared = await patch(stepsOnly, { stepsClimbed: null });
    assert.deepEqual(counts(cleared), [null, null]);
    assert.deepEqual(counts(await inCalendar(b)), [null, null]);
  });

  await t.test("StairMaster accepts only whole counts within each field's limits on create and edit", async () => {
    const minimum = await post(b, "training-activities", { ...stairs, floorsClimbed: 1, stepsClimbed: 1 });
    assert.deepEqual(counts(minimum), [1, 1]);
    for (const [field, max] of [["floorsClimbed", 9999], ["stepsClimbed", 200000]]) {
      for (const value of [-1, 0, 1.5, max + 1, "12"]) {
        await request(b, "training-activities", "POST", { ...stairs, [field]: value }, 400);
        await patch(minimum, { [field]: value }, 400);
      }
    }
    const maximum = await patch(minimum, { floorsClimbed: 9999, stepsClimbed: 200000 });
    assert.deepEqual(counts(maximum), [9999, 200000]);
  });

  await t.test("the merged activity type determines whether to keep or clear climbing counts", async () => {
    const readings = { floorsClimbed: 64, stepsClimbed: 1024 };
    for (const activityType of ["cycling", "swimming", "elliptical", "sauna", "sports"]) {
      const row = await post(b, "training-activities", { ...stairs, activityType, sportType: "soccer", ...readings });
      assert.deepEqual(counts(row), [null, null]);
      assert.deepEqual(counts(await patch(row, readings)), [null, null]);
    }
    const climb = await post(b, "training-activities", { ...stairs, ...readings });
    assert.deepEqual(counts(climb), [64, 1024]);
    const recent = async () => (await request(b, "dashboard")).recentActivity
      .find(row => row.type === "activity" && row.id === climb.id);
    const summary = await recent();
    assert.equal(summary.summary, "StairMaster · 64 floors · 1,024 steps");
    assert.equal(summary.durationSeconds, stairs.durationMinutes * 60);
    const bike = await patch(climb, { activityType: "cycling" });
    assert.deepEqual(counts(bike), [null, null]);
    assert.equal((await recent()).summary, "Bike · 1.25 mi");
    const again = await patch(bike, { activityType: "stairmaster" });
    assert.deepEqual(counts(again), [null, null]);
    assert.equal(again.distanceMiles, stairs.distanceMiles);
    const restored = await patch(again, readings);
    const changed = await patch(restored, { activityType: "sports", sportType: "tennis", ...readings });
    assert.deepEqual(counts(changed), [null, null]);
    assert.deepEqual(details(changed), ["tennis", null, null]);
    const converted = await patch(changed, { activityType: "stairmaster", ...readings });
    assert.deepEqual(counts(converted), counts(climb));
    assert.deepEqual(details(converted), [null, null, null]);
  });

  const activity = (activityType, fields = {}) => ({ date, activityType, durationMinutes: 30, ...fields });
  const create = (activityType, fields) => post(b, "training-activities", activity(activityType, fields));
  const recent = async id => (await request(b, "dashboard")).recentActivity
    .find(item => item.type === "activity" && item.id === id);
  const onCalendar = async id => (await request(b, month)).days[date].activities.find(row => row.id === id);
  await t.test("each cross-training type belongs to one activity and is optional on create or edit", async () => {
    for (const [sport, options] of Object.entries(activityDetails)) {
      let row = await create(sport);
      assert.equal(row.activityDetail, null);
      for (const { value, label } of options) {
        row = await patch(row, { activityDetail: value, carriedWeightLbs: 35 });
        assert.equal(row.activityDetail, value);
        assert.equal(row.carriedWeightLbs, value === "ruck" ? 35 : null);
        assert.ok((await recent(row.id)).summary.startsWith(label));
      }
      const cleared = await patch(row, { activityDetail: null });
      assert.equal(cleared.activityDetail, null);
      assert.equal(cleared.carriedWeightLbs, null);
    }
    for (const [sport, activityDetail] of [["hiking", "indoor-row"], ["skiing", "sled"], ["cycling", "ruck"]]) {
      await request(b, "training-activities", "POST", activity(sport, { activityDetail }), 400);
      await patch(await create(sport), { activityDetail }, 400);
    }
  });

  await t.test("only rucks retain carried weight, which stays private through edits and activity changes", async () => {
    const fields = { activityDetail: "ruck", carriedWeightLbs: 35.5, distanceMiles: 5 };
    const ruck = await create("hiking", fields);
    const path = "training-activities/" + ruck.id;
    assert.equal(ruck.carriedWeightLbs, 35.5);
    assert.equal((await recent(ruck.id)).summary, "Ruck · 5 mi · 35.5 lb");
    const day = await onCalendar(ruck.id);
    assert.deepEqual([day.activityDetail, day.carriedWeightLbs, day.distanceMiles], ["ruck", 35.5, 5]);
    await request(a, path, "GET", undefined, 404);
    await request(a, path, "PATCH", { updatedAt: ruck.updatedAt, carriedWeightLbs: 20 }, 404);
    assert.ok(!(await request(a, "training-activities")).some(row => row.id === ruck.id));
    assert.ok(!(await request(a, month)).days[date].activities.some(row => row.id === ruck.id));
    for (const carriedWeightLbs of [0, -1, 0.01, 1.25, 500.1, "15"]) {
      await request(b, "training-activities", "POST", activity("hiking", { ...fields, carriedWeightLbs }), 400);
      await patch(ruck, { carriedWeightLbs }, 400);
    }
    await patch(ruck, { activityType: "skiing", activityDetail: "ruck" }, 400);
    assert.deepEqual(await request(b, path), ruck);
    const kept = await patch(ruck, { notes: "Pack" });
    assert.equal(kept.carriedWeightLbs, 35.5);
    assert.equal(kept.activityDetail, "ruck");
    const minimum = await patch(kept, { carriedWeightLbs: 0.1 });
    assert.equal(minimum.carriedWeightLbs, 0.1);
    const maximum = await patch(minimum, { carriedWeightLbs: 500 });
    assert.equal(maximum.carriedWeightLbs, 500);
    const cleared = await patch(maximum, { carriedWeightLbs: null });
    assert.equal(cleared.carriedWeightLbs, null);
    assert.equal(cleared.activityDetail, "ruck");
    const restored = await patch(cleared, { carriedWeightLbs: 25 });
    const hike = await patch(restored, { activityDetail: "hike" });
    assert.equal(hike.carriedWeightLbs, null);
    const other = await patch(hike, { activityType: "cycling", carriedWeightLbs: 20 });
    assert.equal(other.activityDetail, null);
    assert.equal(other.carriedWeightLbs, null);
    const back = await patch(other, { activityType: "hiking", ...fields });
    assert.equal(back.activityDetail, "ruck");
    assert.equal(back.carriedWeightLbs, 35.5);
    const switched = await patch(back, { activityType: "skiing" });
    assert.equal(switched.activityDetail, null);
    assert.equal(switched.carriedWeightLbs, null);
    assert.equal((await create("hiking", { activityDetail: "walk", carriedWeightLbs: 35 })).carriedWeightLbs, null);
  });

  await t.test("row and SkiErg distances survive storage and reload at meter precision", async () => {
    for (const [sport, activityDetail] of [["rowing", "indoor-row"], ["skiing", "ski-erg"]]) {
      for (const meters of [500, 2000, 5000, 21097]) {
        const distanceMiles = metersToMiles(meters);
        const row = await create(sport, { activityDetail, distanceMiles });
        const saved = await request(b, "training-activities/" + row.id);
        assert.equal(saved.distanceMiles, distanceMiles);
        assert.equal(milesToMeters(saved.distanceMiles), meters);
        assert.equal((await onCalendar(row.id)).distanceMiles, distanceMiles);
        assert.equal((await recent(row.id)).summary, (sport === "rowing" ? "Indoor row" : "SkiErg") +
          " · " + meters.toLocaleString("en-US") + " m");
      }
    }
    const dashboard = await request(b, "dashboard");
    assert.equal(dashboard.runMileageThisWeek, 0);
    assert.equal(dashboard.tonnageThisWeek, 0);
  });

  await t.test("a planned hike accepts a ruck and permits type changes while the activity stays linked", async () => {
    const session = { id: randomUUID(), title: "Hike", sport: "hiking", activityDetail: "hike", date };
    const plan = await post(b, "plans", {
      name: "Trails", startDate: date, totalWeeks: 1,
      phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 1 }],
      programming: { interval: "day", weeks: 1, sessions: [session] },
    });
    const path = "plans/" + plan.id;
    const link = path + "/sessions/" + session.id + "/link";
    const ruck = await create("hiking", { activityDetail: "ruck", carriedWeightLbs: 35 });
    await request(b, link, "PUT", { kind: "activity", workoutId: ruck.id }, 204);
    const linked = async () => (await request(b, path)).programming.sessions[0].workout;
    assert.equal((await linked()).activityDetail, "ruck");
    const walk = await patch(ruck, { activityDetail: "walk" });
    assert.equal(walk.carriedWeightLbs, null);
    assert.equal((await linked()).activityDetail, "walk");
    assert.equal((await patch(walk, { activityType: "rowing" }, 409)).code, "linked_sport");
    await request(b, link, "DELETE", undefined, 204);
    assert.equal((await patch(walk, { activityType: "rowing" })).activityDetail, null);
    await request(b, path, "DELETE", undefined, 204);
  });
  await testSwimUnits(t, { request, post, create, patch, recent, onCalendar, date, b });

  await t.test("plan sharing permissions, invite lifecycle and consent", async t => {
    const inactive = { error: "This invite link isn't active. Ask for a new one." };
    const name = (who, displayName) => request(who, "profile", "PUT", {
      displayName, primarySport: "general", focusAreas: [], favoriteModalities: [], trainingDaysPerWeek: 4,
    });
    const share = plan => "plans/" + plan.id;
    const invite = (plan, status = 200) => request(a, share(plan) + "/invite", "POST", {}, status);
    const state = plan => request(a, share(plan) + "/sharing");
    const preview = (who, token) => request(who, "plan-invites/preview", "POST", { token, today: date });
    const join = (who, token, shareProgress, status = 201, today = date) =>
      request(who, "plan-invites/join", "POST", { token, shareProgress, today }, status);
    const del = (who, path, body) => request(who, path, "DELETE", body, 204);
    const expired = async token => {
      assert.deepEqual(await request(c, "plan-invites/preview", "POST", { token }, 404), inactive);
      assert.deepEqual(await join(c, token, true, 404), inactive);
    };
    const keys = (row, list) => assert.deepEqual(Object.keys(row).sort(), list.split(" ").sort());
    const draft = { name: "Run club", startDate: date, totalWeeks: 2 };

    await t.test("sharing needs an active plan and display name, links rotate, and inactive tokens all look alike", async () => {
      const noStart = await post(a, "plans", { name: "No start", forGroup: true });
      const ended = await post(a, "plans", { ...draft, startDate: addDays(date, -35) });
      await invite(noStart, 400);
      await invite(ended, 400);
      for (const token of [undefined, null, 12, "", "broken", "x".repeat(43), "a".repeat(44)]) await expired(token);
      const plan = await post(a, "plans", draft);
      await name(a, null);
      await invite(plan, 400);
      await name(a, "athlete-a@example.test");
      await invite(plan, 400);
      await name(a, "Keagan");
      assert.deepEqual(await state(plan), { token: null, followers: [] });
      const [one, again] = await Promise.all([invite(plan), invite(plan)]);
      assert.deepEqual(again, one);
      keys(one, "token");
      assert.match(one.token, /^[A-Za-z0-9_-]{43}$/);
      assert.equal(Buffer.from(one.token, "base64url").length, 32);
      assert.equal((await preview(a, one.token)).own, true);
      assert.deepEqual(await join(a, one.token, true, 409), { error: "This is your plan." });
      await del(a, share(plan) + "/invite");
      await expired(one.token);
      const two = await invite(plan);
      assert.notEqual(one.token, two.token);
      await expired(one.token);
      assert.equal((await preview(c, two.token)).creatorName, "Keagan");
      // Unscheduled plans can be moved into the past after issuing a link.
      await request(a, share(plan), "PUT", { ...draft, startDate: addDays(date, -14) });
      await expired(two.token);
      for (const p of [plan, noStart, ended]) await del(a, share(p));
    });

    await testEvents(t, { a, b, date, request, post, invite, preview, join, del, month, addresses });

    await t.test("adding a race session shares the scheduled details but never the private event goal", async () => {
      const event = await post(a, "events", { date, sport: "run", name: "Club 5K", startTime: "07:15",
        distanceMeters: 5000, distanceUnit: "km", goalTimeSeconds: 1349,
        goal: "Win my age group", location: "Private meeting point", notes: "Private equipment list" });
      const details = { id: randomUUID(), date, sport: event.sport, title: event.name, time: event.startTime, distanceMiles: 3.11 };
      const session = { ...details, competition: true };
      const plan = await post(a, "plans", { ...draft, forGroup: true,
        phases: [{ phaseName: "Club races", weekStart: 1, weekEnd: 2 }],
        programming: { interval: "weeks", weeks: 1, sessions: [session] } });
      const { token } = await invite(plan);
      const info = await preview(b, token);
      assert.deepEqual(info.sessions, [details]);
      const { copyPlanId } = await join(b, token, false);
      const copy = await request(b, "plans/" + copyPlanId);
      assert.deepEqual(copy.programming.sessions, [{ ...session, status: "planned", skipReason: null, workout: null }]);
      assert.doesNotMatch(JSON.stringify([info, copy]), /Private meeting point|Private equipment list|Win my age group|goalTimeSeconds|distanceMeters/);
      assert.deepEqual(await request(b, "events"), []);
      await denied("events/" + event.id, "PATCH", { goal: "Replace" });
      assert.deepEqual(await request(a, "events"), [event]);
      await del(a, "events/" + event.id);
      assert.deepEqual(await request(b, "plans/" + copyPlanId), copy);
      await del(b, "plans/" + copyPlanId + "/follow", { keepCopy: false });
      await del(a, share(plan));
    });

    await t.test("only the consenting follower's session statuses cross accounts and hiding takes effect immediately", async t => {
      const privateStrings = /@example\.test|creator only|friend only|47\.891|83\.752|958\.5/;
      const template = await post(a, "templates", {
        name: "Legs", exercises: [{ exerciseName: "Leg press", defaultWeightLbs: 958.5 }],
      });
      const sessions = Array.from({ length: 9 }, (_, index) => ({
        id: randomUUID(), sport: "run", title: "Intervals " + index, date: addDays(date, Math.max(index - 2, 0)),
        time: "0" + index + ":00", durationMinutes: 34, notes: "Warm up", distanceMiles: 4,
      }));
      sessions[2] = { id: randomUUID(), sport: "strength", title: "Legs", templateId: template.id, date, time: "02:00" };
      const plan = await post(a, "plans", {
        ...draft, notes: "creator only plan notes", eventName: "Spring", focusAreas: ["Endurance"],
        phases: [{ phaseName: "Build", notes: "Easy days", weekStart: 1, weekEnd: 2,
          weeklyMileageTarget: 37, weeklyStrengthSessions: 2 }],
        programming: { interval: "weeks", weeks: 2, sessions, restDays: [addDays(date, 7)] },
      });
      const source = share(plan);
      const run = (who, distanceMiles, notes) =>
        post(who, "runs", { date, distanceMiles, notes, type: "Race", durationSeconds: 7861, avgHr: 175 });
      const creatorRun = await run(a, 47.891, "creator only run");
      const friendRun = await run(b, 83.752, "friend only run");
      const sessionPath = (path, i, action) => path + "/sessions/" + sessions[i].id + "/" + action;
      const record = async (who, path, run, reason) => {
        await request(who, sessionPath(path, 0, "link"), "PUT", { kind: "run", workoutId: run.id }, 204);
        await request(who, sessionPath(path, 1, "skip"), "PUT", { reason }, 204);
      };
      await record(a, source, creatorRun, "creator only skip reason");
      const { token } = await invite(plan);
      // Inspect the actual HTTP logger's request bindings even at silent test level.
      const log = [];
      function capture(req, res) {
        res.once("finish", () => log.push(req.log.bindings()));
      }
      server.on("request", capture);
      t.after(() => server.off("request", capture));
      const info = await preview(b, token);
      keys(info, "creatorName name eventName startDate targetDate totalWeeks sessions remaining own copyPlanId full");
      assert.equal(info.creatorName, "Keagan");
      assert.equal(info.own, false);
      assert.equal(info.copyPlanId, null);
      assert.equal(info.sessions.length, 7);
      assert.equal(info.remaining, 2);
      keys(info.sessions[0], "id date time title sport durationMinutes notes distanceMiles");
      keys(info.sessions[2], "id date time title sport");
      assert.doesNotMatch(JSON.stringify(info), privateStrings);
      await name(b, " ");
      await join(b, token, true, 400);
      await name(b, "Sam");
      for (const consent of [undefined, null, 0, "false"]) await join(b, token, consent, 400);
      for (const day of ["2025-02-29", addDays(date, -2), addDays(date, 2)]) await join(b, token, true, 400, day);
      await request(b, "plan-invites/join", "POST", { token, shareProgress: true }, 400);
      assert.deepEqual((await state(plan)).followers, []);
      const joined = await join(b, token, false);
      keys(joined, "copyPlanId");
      const path = "plans/" + joined.copyPlanId;
      assert.deepEqual(await join(b, token, true, 200), joined);
      assert.equal((await preview(b, token)).copyPlanId, joined.copyPlanId);
      assert.equal((await preview(c, token)).copyPlanId, null);
      assert.ok(log.some(row => row.req.url === "/api/plan-invites/preview"));
      assert.ok(log.some(row => row.req.url === "/api/plan-invites/join"));
      assert.equal(JSON.stringify(log).includes(token), false);
      const copy = await request(b, path);
      keys(copy, "id name eventName targetDate startDate endedOn forGroup totalWeeks focusAreas templateType prebuiltKey notes createdAt updatedAt currentWeek programming daysRemaining phases following followerCount");
      assert.deepEqual(copy.following, { creatorName: "Keagan", shareProgress: false });
      assert.equal(copy.followerCount, 0);
      assert.equal(copy.notes, null);
      keys(copy.phases[0], "id planId phaseName weekStart weekEnd volumeTargets weeklyMileageTarget weeklyStrengthSessions notes");
      assert.deepEqual(copy.phases[0].volumeTargets, []);
      for (const key of ["weeklyMileageTarget", "weeklyStrengthSessions"]) assert.equal(copy.phases[0][key], null);
      assert.equal(copy.phases[0].notes, "Easy days");
      keys(copy.programming, "interval weeks sessions restDays savedOn");
      assert.deepEqual(copy.programming.restDays, plan.programming.restDays);
      keys(copy.programming.sessions[0], "id date time title sport durationMinutes distanceMiles notes status workout skipReason");
      assert.ok(copy.programming.sessions.every(s => s.workout === null && s.skipReason === null && s.status === "planned"));
      assert.notEqual(copy.programming.sessions[2].templateId, template.id);
      assert.doesNotMatch(JSON.stringify(copy), privateStrings);
      assert.equal((await request(a, source)).followerCount, 1);
      const sharing = await state(plan);
      keys(sharing, "token followers");
      const [{ id }] = sharing.followers;
      const hidden = { id, displayName: "Sam", shareProgress: false };
      assert.deepEqual(sharing.followers, [hidden]);
      const removal = source + "/followers/" + id;
      for (const who of [b, c]) {
        await request(who, source + "/sharing", "GET", undefined, 404);
        await request(who, source + "/invite", "POST", {}, 404);
        await request(who, source + "/invite", "DELETE", undefined, 404);
        await request(who, removal, "DELETE", undefined, 404);
      }
      for (const who of [a, c]) {
        await request(who, path + "/follow", "PATCH", { shareProgress: true }, 404);
        await request(who, path + "/follow", "DELETE", { keepCopy: false }, 404);
        await request(who, path, "GET", undefined, 404);
        await request(who, path, "PUT", draft, 404);
        await request(who, path + "/notes", "PATCH", { notes: "Hidden" }, 404);
        await request(who, path + "/phases/" + copy.phases[0].id, "PATCH", { notes: "Hidden" }, 404);
        await request(who, path, "DELETE", undefined, 404);
        await request(who, sessionPath(path, 0, "skip"), "PUT", {}, 404);
        await request(who, sessionPath(path, 0, "link"), "DELETE", undefined, 404);
      }
      await request(b, path + "/sharing", "GET", undefined, 404);
      await request(b, path + "/invite", "DELETE", undefined, 404);
      assert.deepEqual(await request(b, path + "/invite", "POST", {}, 409), { error: "Leave this shared plan before changing it." });
      await request(b, path + "/follow", "PATCH", { shareProgress: 1 }, 400);
      await request(b, path + "/follow", "DELETE", {}, 400);
      await record(b, path, friendRun, "friend only skip reason");
      assert.deepEqual((await state(plan)).followers, [hidden]);
      const consent = shareProgress => request(b, path + "/follow", "PATCH", { shareProgress }, 204);
      await consent(true);
      const visible = await state(plan);
      assert.doesNotMatch(JSON.stringify(visible), privateStrings);
      assert.deepEqual(visible.followers, [{
        id, displayName: "Sam", shareProgress: true,
        sessions: sessions.map(({ id, date, title, sport }, i) => ({
          id, date, title, sport, status: i === 0 ? "completed" : i === 1 ? "skipped" : "planned",
        })),
      }]);
      await consent(false);
      assert.deepEqual((await state(plan)).followers, [hidden]);
      await name(b, "athlete-b@example.test");
      assert.equal((await state(plan)).followers[0].displayName, "Athlete");
      await name(b, "Sam");
      await name(a, null);
      assert.equal((await preview(c, token)).creatorName, "Plan creator");
      assert.equal((await request(b, path)).following.creatorName, "Plan creator");
      await name(a, "Keagan");
      await del(a, source + "/invite");
      await expired(token);
      assert.deepEqual((await state(plan)).followers, [hidden]);
      assert.ok((await request(b, path)).following);
      await del(a, removal);
      assert.equal((await request(b, path)).following, null);
      assert.deepEqual((await state(plan)).followers, []);
      assert.deepEqual(await request(b, "runs/" + friendRun.id), friendRun);
      await del(a, source);
      await del(b, path);
      await del(a, "runs/" + creatorRun.id);
      await del(b, "runs/" + friendRun.id);
      await del(a, "templates/" + template.id);
    });

    await t.test("two simultaneous joins compete for the fiftieth slot, retries keep the existing consent", async () => {
      await name(c, "Riley");
      const plan = await post(a, "plans", draft);
      const { token } = await invite(plan);
      await pool.query(`
        WITH people AS (
          INSERT INTO users(email,password_hash)
            SELECT 'club-' || i || '@example.test','unused' FROM generate_series(1,49) i RETURNING id
        ), copies AS (
          INSERT INTO training_plans(user_id,name) SELECT id,'Club' FROM people RETURNING id,user_id
        )
        INSERT INTO plan_follows(source_plan_id,copy_plan_id,user_id,share_progress,joined_on)
          SELECT $1,id,user_id,false,$2 FROM copies
      `, [plan.id, date]);
      const results = await Promise.all([b, c].map(client => client("plan-invites/join", {
        method: "POST", body: JSON.stringify({ token, today: date, shareProgress: false }),
      })));
      assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
      const winner = results[0].status === 201 ? b : c;
      const loser = winner === b ? c : b;
      const joined = await results.find(r => r.status === 201).json();
      assert.deepEqual(await results.find(r => r.status === 409).json(), { error: "This plan is full." });
      assert.equal((await preview(loser, token)).full, true);
      assert.deepEqual(await join(winner, token, true, 200), joined);
      assert.equal((await request(winner, "plans/" + joined.copyPlanId)).following.shareProgress, false);
      assert.equal((await state(plan)).followers.length, 50);
      await del(a, share(plan));
      await expired(token);
      assert.equal((await request(winner, "plans/" + joined.copyPlanId)).following, null);
      await del(winner, "plans/" + joined.copyPlanId);
    });
  });
  await testPlanSync(t, { a, b, request, post, pool, date });
  await testTrackResults(t, { a, b, request, post, pool, date });
  await testPlanLifecycle(t, { owner: c, stranger: b, request, post, pool, date, api });
  await testPlanRepeat(t, { owner: c, friend: b, request, post, pool, date, api });
}
