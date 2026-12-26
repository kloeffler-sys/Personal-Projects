import assert from "node:assert/strict";
import { addDays } from "../../../lib/planning/src/index.ts";

// Account A already has workouts today. B starts empty and supplies its
// own date, even when the server is on the other side of midnight.
export async function testStatsPeriods(t, { b, first, request, post, date }) {
  const monday = addDays(date, -((new Date(date).getUTCDay() + 6) % 7));
  const start = addDays(monday, -21);
  const sunday = addDays(start, -1);
  const future = addDays(date, 1);
  const range = "weeks=4&today=" + date + "&allTime=false";
  const allTime = "weeks=1&today=" + date + "&allTime=true";
  const stats = (kind, query) => request(b, "stats/" + kind + "?userId=" + first.id + "&" + query);
  const remove = (kind, id) => request(b, kind + "/" + id, "DELETE", undefined, 204);
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

  await t.test("account week starts regroup runs and strength without moving any workout", async () => {
    const saved = [];
    try {
      for (const [index, day] of [-3, -2, -1, 0].map(i => addDays(monday, i)).entries()) {
        const run = await post(b, "runs", { date: day, type: "Easy", distanceMiles: index + 1, durationSeconds: 600 });
        saved.push(["runs", run.id]);
        const lift = await post(b, "lift-sessions", { date: day, exercises: [
          { exerciseName: "Week test", sets: [{ weightLbs: 10, reps: index + 1 }] },
        ] });
        saved.push(["lift-sessions", lift.id]);
      }
      for (const [weekStartsOn, week, total] of [[0, addDays(monday, -1), 7], [6, addDays(monday, -2), 9], [1, monday, 4]]) {
        await request(b, "profile/calendar", "PATCH", { weekStartsOn });
        const query = "today=" + date + "&weeks=2";
        const run = await stats("runs", query);
        assert.equal(run.weeklyMileage.find(w => w.week === week)?.mileage, total);
        const lift = await stats("lifts", query);
        assert.equal(lift.weeklyTonnage.find(w => w.week === week)?.tonnage, total * 10);
        const all = await stats("runs", "today=" + date + "&allTime=true");
        assert.equal(all.totalMiles, 10);
        assert.equal(all.weeklyMileage.find(w => w.week === week)?.mileage, total);
      }
    } finally {
      await request(b, "profile/calendar", "PATCH", { weekStartsOn: 1 });
      for (const [kind, id] of saved) await remove(kind, id);
    }
  });

  await t.test("empty All time reports start this Monday and reject invalid local dates and flags", async () => {
    assert.deepEqual(await stats("runs", allTime), {
      firstWorkoutDate: null, weeklyMileage: [{ week: monday, mileage: 0, runCount: 0 }],
      totalRuns: 0, totalMiles: 0, longestRun: null, avgPace: null, typeBreakdown: [],
    });
    assert.deepEqual(await stats("lifts", allTime), {
      firstWorkoutDate: null, weeklyTonnage: [{ week: monday, tonnage: 0, sessionCount: 0 }],
      totalSessions: 0, totalTonnage: 0, exerciseBests: [],
    });
    for (const kind of ["runs", "lifts"]) {
      for (const value of ["today=invalid", "today=2026-02-29", "today=" + addDays(date, -2),
        "today=" + addDays(date, 2), "allTime=no", "weeks=-4", "weeks=1.5"]) {
        await request(b, "stats/" + kind + "?" + value, "GET", undefined, 400);
      }
    }
  });

  await t.test("fractional workouts retain the same precision in weekly buckets, totals and bests", async () => {
    const saved = [];
    try {
      for (const day of [start, addDays(start, 7), addDays(start, 14), monday]) {
        const run = await post(b, "runs", { date: day, type: "Easy", distanceMiles: 1.005, durationSeconds: 600 });
        saved.push(["runs", run.id]);
        const session = await post(b, "lift-sessions", { date: day, exercises: [
          { exerciseName: "Row", sets: [{ weightLbs: 20.5, reps: 1 }] },
        ] });
        saved.push(["lift-sessions", session.id]);
      }
      const runs = await stats("runs", "allTime=true&weeks=invalid");
      assert.equal(runs.totalMiles, 4.02);
      assert.equal(runs.totalMiles, sum(runs.weeklyMileage, "mileage"));
      assert.equal(runs.typeBreakdown[0].totalMiles, runs.totalMiles);
      const lifts = await stats("lifts", "allTime=true&weeks=0");
      assert.equal(lifts.totalTonnage, 82);
      assert.equal(lifts.totalTonnage, sum(lifts.weeklyTonnage, "tonnage"));
      assert.equal(lifts.exerciseBests[0].totalVolume, lifts.totalTonnage);
    } finally {
      for (const [kind, id] of saved) await remove(kind, id);
    }
  });

  await t.test("run totals, types, longest run and weighted pace follow the selected local weeks", async () => {
    const saved = [];
    async function run(date, type, distanceMiles, minutes) {
      saved.push(await post(b, "runs", { date, type, distanceMiles, durationSeconds: minutes * 60 }));
    }
    try {
      await run(future, "Race", 20, 180);
      assert.equal((await stats("runs", allTime)).firstWorkoutDate, null);
      await run(sunday, "Long Run", 10, 100);
      await run(start, "Easy", 3, 27);
      const recent = await stats("runs", range);
      assert.deepEqual([recent.firstWorkoutDate, recent.totalRuns, recent.totalMiles, recent.longestRun, recent.avgPace],
        [sunday, 1, 3, 3, 9]);
      assert.deepEqual(recent.typeBreakdown, [{ type: "Easy", count: 1, totalMiles: 3 }]);
      assert.deepEqual(recent.weeklyMileage.map(w => [w.week, w.mileage, w.runCount]),
        [[start, 3, 1], [addDays(start, 7), 0, 0], [addDays(start, 14), 0, 0], [monday, 0, 0]]);
      const all = await stats("runs", allTime);
      assert.deepEqual([all.totalRuns, all.totalMiles, all.longestRun, all.avgPace], [2, 13, 10, 127 / 13]);
      assert.equal(all.weeklyMileage.length, 5);
      assert.equal(all.weeklyMileage[0].week, addDays(start, -7));
      assert.deepEqual(all.typeBreakdown, [...recent.typeBreakdown, { type: "Long Run", count: 1, totalMiles: 10 }]);
      for (const report of [recent, all]) assert.equal(report.totalMiles, sum(report.weeklyMileage, "mileage"));
      assert.equal((await stats("runs", "today=" + future + "&weeks=1")).totalMiles, 20);
      assert.equal((await stats("runs", "weeks=1")).totalMiles, 0);
      await run(addDays(monday, -261 * 7 + 2), "Easy", 2, 18);
      const long = await stats("runs", allTime);
      assert.equal(long.weeklyMileage.length, 262);
      assert.equal(long.totalMiles, 15);
      assert.equal((await stats("runs", "")).totalMiles, 13);
    } finally {
      for (const row of saved) await remove("runs", row.id);
    }
  });

  await t.test("lifting totals and best sets follow the period while the exercise filter affects weekly tonnage only", async () => {
    const saved = [];
    const exercise = (exerciseName, weightLbs, reps) => ({ exerciseName, sets: [{ weightLbs, reps }] });
    async function lift(date, ...exercises) {
      saved.push(await post(b, "lift-sessions", { date, exercises }));
    }
    try {
      await lift(future, exercise("Squat", 400, 5));
      assert.equal((await stats("lifts", allTime)).firstWorkoutDate, null);
      await lift(sunday, exercise("Squat", 200, 5));
      await lift(start, exercise("Squat", 100, 3), exercise("Press", 50, 4));
      const recent = await stats("lifts", range);
      assert.deepEqual([recent.firstWorkoutDate, recent.totalSessions, recent.totalTonnage], [sunday, 1, 500]);
      assert.deepEqual(recent.weeklyTonnage.map(w => [w.week, w.tonnage, w.sessionCount]),
        [[start, 500, 1], [addDays(start, 7), 0, 0], [addDays(start, 14), 0, 0], [monday, 0, 0]]);
      assert.deepEqual(recent.exerciseBests, [
        { exerciseName: "Squat", bestWeightLbs: 100, bestReps: 3, estimatedOneRepMax: 110, totalVolume: 300 },
        { exerciseName: "Press", bestWeightLbs: 50, bestReps: 4, estimatedOneRepMax: 57, totalVolume: 200 },
      ]);
      const all = await stats("lifts", allTime);
      assert.deepEqual([all.totalSessions, all.totalTonnage], [2, 1500]);
      assert.equal(all.weeklyTonnage.length, 5);
      assert.equal(all.weeklyTonnage[0].week, addDays(start, -7));
      assert.deepEqual(all.exerciseBests, [
        { exerciseName: "Squat", bestWeightLbs: 200, bestReps: 5, estimatedOneRepMax: 233, totalVolume: 1300 },
        recent.exerciseBests[1],
      ]);
      for (const report of [recent, all]) assert.equal(report.totalTonnage, sum(report.weeklyTonnage, "tonnage"));
      const filtered = await stats("lifts", allTime + "&exerciseName=Press");
      assert.deepEqual(filtered, { ...all, weeklyTonnage: all.weeklyTonnage.map(w => ({ ...w, tonnage: w.week === start ? 200 : 0 })) });
      assert.equal((await stats("lifts", "today=" + future + "&weeks=1")).totalTonnage, 2000);
      assert.equal((await stats("lifts", "weeks=1")).totalTonnage, 0);
      await lift(addDays(monday, -261 * 7 + 2), exercise("Curl", 10, 5));
      const long = await stats("lifts", allTime);
      assert.equal(long.weeklyTonnage.length, 262);
      assert.equal(long.totalTonnage, 1550);
      assert.equal((await stats("lifts", "")).totalTonnage, 1500);
    } finally {
      for (const row of saved) await remove("lift-sessions", row.id);
    }
  });
}
