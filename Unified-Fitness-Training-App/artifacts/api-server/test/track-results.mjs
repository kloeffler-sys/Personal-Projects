import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { addDays, trackEvents, trackMeasure } from "../../../lib/planning/src/index.ts";

// The caller supplies authenticated clients on the suite's disposable Postgres database.
export async function testTrackResults(t, { a, b, request, post, pool, date }) {
  const root = "training-activities";
  const path = activity => root + "/" + activity.id;
  const get = url => request(b, url);
  const create = fields => post(b, root, { date, activityType: "track", ...fields });
  const patch = (activity, fields, status = 200) => request(b, path(activity), "PATCH",
    { updatedAt: activity.updatedAt, ...fields }, status);
  const remove = url => request(b, url, "DELETE", undefined, 204);
  const onDay = (url, today = date) => url + "?today=" + today;
  const trackOnly = rows => rows.filter(r => r.sport === "track");
  const entries = async (today = date) => trackOnly(await get(onDay("prs/performances", today)));
  const goal = async id => (await get(onDay("goals"))).find(g => g.id === id);
  const manual = async () => trackOnly(await get(onDay("results")));
  const month = "calendar?year=" + date.slice(0, 4) + "&month=" + date.slice(5, 7);
  const jump = { event: "vertical-jump", value: 72.39 };
  const sprint = { event: "40yd", value: 4.705, timing: "gates" };
  const power = { event: "peak-power", value: 4850 };
  const omitIds = attempts => attempts.map(({ id, ...result }) => result);

  await t.test("track results enforce event rules, the 100-attempt cap and the merged duration exception", async () => {
    const bad = [
      null, {}, { event: "mile", value: 280 }, { ...jump, timing: "hand" }, { ...sprint, timing: "auto" },
      { ...sprint, value: 0 }, { ...sprint, value: -1 }, { ...sprint, value: 3600.001 }, { ...sprint, value: 4.7051 },
      { ...jump, value: 2000.001 }, { ...jump, value: "50" }, { event: "rsi", value: 20.01 },
      { event: "rsi", value: 2.141 }, { ...power, value: 0.5 }, { ...power, value: 20001 },
    ];
    const before = await get(root);
    const reject = fields => request(b, root, "POST", { date, activityType: "track", ...fields }, 400);
    for (const result of bad) await reject({ results: [jump, result] });
    for (const fields of [{}, { durationMinutes: 0 }, { durationSeconds: null, results: [] }, { results: null },
      { results: [jump], activityDetail: "vertical-jump" }, { results: Array(101).fill(jump) },
      { activityType: "cycling", durationSeconds: 60, results: [jump] }, { activityType: "cycling" },
      { activityType: "cycling", durationMinutes: 0 }]) await reject(fields);
    assert.deepEqual(await get(root), before);
    assert.deepEqual(await entries(), []);

    const limits = { time: 3600, jump: 2000, rsi: 20, peak_power: 20000 };
    const results = Array.from({ length: 100 }, (_, i) => {
      const { key, metric } = trackEvents[i % trackEvents.length];
      return { event: key, value: limits[metric], timing: null };
    });
    const full = await create({ results });
    assert.deepEqual(omitIds(full.results), results);
    for (const attempt of bad) await patch(full, { results: [sprint, attempt], notes: "Reject this" }, 400);
    await patch(full, { results: [...results, jump] }, 400);
    await patch(full, { results: [] }, 400);
    await patch(full, { activityType: "cycling" }, 400);
    await patch(full, { activityType: "cycling", durationSeconds: 1, results: [jump] }, 400);
    assert.deepEqual(await get(path(full)), full);
    const timed = await patch(full, { durationSeconds: 1, results: [] });
    assert.deepEqual([timed.durationMinutes, timed.durationSeconds, timed.results], [1, 1, []]);
    await patch(timed, { durationSeconds: null }, 400);
    const onlyResults = await patch(timed, { durationSeconds: null, results: [sprint] });
    assert.deepEqual([onlyResults.durationMinutes, onlyResults.durationSeconds], [0, null]);
    const bike = await patch(onlyResults, { activityType: "cycling", durationSeconds: 1 });
    assert.deepEqual(bike.results, []);
    assert.deepEqual(await entries(), []);
    await patch(bike, { results: [sprint] }, 400);
    await patch(bike, { durationSeconds: null }, 400);
    const track = await patch(bike, { activityType: "track", distanceMiles: 1, results: [sprint] });
    assert.equal(track.distanceMiles, null);
    const cleared = await patch(track, { durationMinutes: 0, durationSeconds: null });
    assert.deepEqual([cleared.durationMinutes, cleared.durationSeconds, cleared.results], [0, null, track.results]);
    await remove(path(cleared));
  });

  await t.test("track writes roll back the parent and attempts together on database failure", async () => {
    const existing = await create({ results: [jump] });
    const clientSessionId = randomUUID();
    const fail = { results: [sprint, { ...power, value: 19191 }] };
    await pool.query("ALTER TABLE performance_results ADD CONSTRAINT test_track_failure CHECK (value <> 19191)");
    try {
      const rejected = await b(root, { method: "POST", body: JSON.stringify({ date, activityType: "track", clientSessionId, ...fail }) });
      assert.equal(rejected.status, 500);
      assert.ok(!(await get(root)).some(row => row.clientSessionId === clientSessionId));
      const edit = await b(path(existing), { method: "PATCH", body: JSON.stringify({
        updatedAt: existing.updatedAt, ...fail, notes: "No partial update",
      }) });
      assert.equal(edit.status, 500);
      assert.deepEqual(await get(path(existing)), existing);
      assert.equal((await entries()).length, 1);
    } finally {
      await pool.query("ALTER TABLE performance_results DROP CONSTRAINT test_track_failure");
    }
    const retry = await create({ clientSessionId, ...fail });
    assert.equal(retry.results.length, 2);
    await remove(path(retry));
    await remove(path(existing));
  });

  await t.test("concurrent track saves keep ordered, private attempts and propagate date edits without changing ids", async () => {
    const owner = (await get("profile")).id;
    const other = (await request(a, "profile")).id;
    const body = { date, activityType: "track", clientSessionId: randomUUID(), userId: other, distanceMiles: 2,
      results: [{ ...sprint, value: 4.9 }, { ...sprint, userId: other, distanceMeters: 5000 }, jump, power] };
    const responses = await Promise.all(Array.from({ length: 4 }, () => b(root, { method: "POST", body: JSON.stringify(body) })));
    assert.deepEqual(responses.map(row => row.status).sort(), [200, 200, 200, 201]);
    const rows = await Promise.all(responses.map(row => row.json()));
    const saved = rows[0];
    for (const row of rows) assert.deepEqual(row, saved);
    assert.deepEqual(await request(b, root, "POST", { ...body, results: [power] }), saved);
    assert.deepEqual([saved.durationMinutes, saved.durationSeconds, saved.activityDetail, saved.distanceMiles], [0, null, null, null]);
    assert.deepEqual(omitIds(saved.results), [{ ...sprint, value: 4.9 }, sprint, { ...jump, timing: null }, { ...power, timing: null }]);
    const stored = async () => (await pool.query(
      "SELECT * FROM performance_results WHERE training_activity_id=$1 ORDER BY order_index", [saved.id])).rows;
    const attempts = await stored();
    assert.deepEqual(attempts.map(r => r.id), saved.results.map(r => r.id));
    assert.deepEqual(attempts.map(r => r.order_index), [0, 1, 2, 3]);
    assert.ok(attempts.every(r => r.user_id === owner));
    assert.deepEqual(attempts.map(r => r.distance_meters), ["36.58", "36.58", null, null]);
    assert.deepEqual((await get(root)).find(r => r.id === saved.id), saved);
    assert.deepEqual((await get(month)).days[date].activities.find(r => r.id === saved.id).results, saved.results);
    const recent = (await get("dashboard")).recentActivity.find(r => r.type === "activity" && r.id === saved.id);
    assert.equal(recent.summary, "40 yd 4.705 s · Vertical jump 28.5 in · +1 more");
    assert.equal(recent.durationSeconds, null);
    const protectedResult = "results/" + saved.results[0].id;
    for (const client of [a, b]) {
      await request(client, protectedResult, "PATCH", { value: 1 }, 404);
      await request(client, protectedResult, "DELETE", undefined, 404);
      assert.deepEqual(trackOnly(await request(client, onDay("results"))), []);
    }
    await request(a, path(saved), "GET", undefined, 404);
    await request(a, path(saved), "PATCH", { updatedAt: saved.updatedAt, results: [power] }, 404);
    await request(a, path(saved), "DELETE", undefined, 404);
    assert.deepEqual(trackOnly(await request(a, onDay("prs/performances"))), []);
    assert.ok(!(await request(a, root)).some(r => r.id === saved.id));
    assert.ok(!(await request(a, month)).days[date]?.activities.some(r => r.id === saved.id));
    const yesterday = addDays(date, -1);
    const moved = await patch(saved, { date: yesterday });
    assert.deepEqual(moved.results, saved.results);
    assert.equal((await entries(yesterday)).length, 4);
    assert.ok((await entries()).every(row => row.date === yesterday && row.source === "activity" && row.sourceId === saved.id));
    const replaced = await patch(moved, { results: [power, sprint], date });
    assert.deepEqual(omitIds(replaced.results), [{ ...power, timing: null }, sprint]);
    assert.deepEqual(await entries(yesterday), []);
    assert.deepEqual((await get(path(replaced))).results, replaced.results);
    await remove(path(replaced));
    assert.deepEqual(await stored(), []);
  });

  await t.test("manual and session track results share goals, exact event keys and timing but have separate edit paths", async () => {
    const forty = trackMeasure("40yd");
    const time = { ...forty, date, value: 4.705, timing: "gates" };
    const invalid = [{ activityDetail: null }, { activityDetail: "mile" }, { metric: "jump" }, { value: 4.7001 },
      { ...trackMeasure("vertical-jump"), value: 75 }, { ...trackMeasure("peak-power"), timing: null, value: 20001 }];
    for (const change of invalid) await request(b, onDay("results"), "POST", { ...time, ...change }, 400);
    const target = await post(b, onDay("goals"), { ...forty, distanceMeters: 100, targetValue: 4.605 });
    assert.equal(target.distanceMeters, 36.58);
    const before = await get(root);
    const best = await post(b, onDay("results"), { ...time, distanceMeters: 999, trainingActivityId: 1 });
    assert.equal(best.distanceMeters, 36.58);
    assert.deepEqual(await get(root), before);
    const hand = await create({ results: [{ ...sprint, value: 4.6, timing: "hand" }, { event: "fly-10m", value: 1.01 }] });
    const match = { source: "activity", sourceId: hand.id, date, value: 4.6, timing: "hand" };
    assert.deepEqual((await goal(target.id)).best, match);
    assert.deepEqual((await goal(target.id)).reached, match);
    assert.deepEqual(await manual(), [best]);
    assert.deepEqual((await entries()).filter(r => r.activityDetail === "40yd").map(r => [r.source, r.timing]),
      [["activity", "hand"], ["result", "gates"]]);
    const ten = await post(b, onDay("goals"), { ...trackMeasure("10m"), targetValue: 2 });
    assert.equal(ten.best, null);
    const changed = await patch(hand, { results: [{ ...sprint, value: 4.8 }, { event: "10m", value: 1.8 }] });
    assert.equal((await goal(ten.id)).best.value, 1.8);
    assert.deepEqual((await goal(target.id)).best, { source: "result", sourceId: best.id, date, value: 4.705, timing: "gates" });
    assert.equal((await goal(target.id)).reached, null);
    const earlier = await patch(changed, { results: [sprint], date: addDays(date, -1) });
    assert.equal((await goal(target.id)).best.sourceId, earlier.id);
    assert.equal((await goal(target.id)).best.source, "activity");
    await remove(path(earlier));
    assert.equal((await goal(target.id)).best.source, "result");
    assert.equal((await goal(ten.id)).best, null);
    const edited = await request(b, onDay("results/" + best.id), "PATCH", { value: 4.604, timing: "hand" });
    assert.deepEqual(await manual(), [edited]);
    assert.equal((await goal(target.id)).reached.timing, "hand");
    await remove("results/" + best.id);
    assert.equal((await goal(target.id)).best, null);
    await remove("goals/" + target.id);
    await remove("goals/" + ten.id);
  });

  await t.test("a 1500 m track session stays separate from runs in mileage, PRs, goals and linked plans", async () => {
    const session = { id: randomUUID(), title: "Track work", sport: "track", date };
    const plan = await post(b, "plans", {
      name: "Speed", startDate: date, totalWeeks: 1,
      phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 1, volumeTargets: [{ sport: "track", metric: "sessions", value: 2 }] }],
      programming: { interval: "day", weeks: 1, sessions: [session] },
    });
    const url = "plans/" + plan.id;
    const link = url + "/sessions/" + session.id + "/link";
    const linked = async () => (await get(url)).programming.sessions[0].workout;
    const run = await post(b, "runs", { date, type: "Race", durationSeconds: 200, distanceMiles: 0.93 });
    await request(b, link, "PUT", { kind: "run", workoutId: run.id }, 400);
    const target = await post(b, onDay("goals"), { ...trackMeasure("1500m"), targetValue: 255 });
    assert.equal(target.best, null);
    const reports = async () => {
      const { runMileageThisWeek, runMileageThisYear, longestRunEver, tonnageThisMonth } = await get("dashboard");
      return [runMileageThisWeek, runMileageThisYear, longestRunEver, tonnageThisMonth,
        (await get(month)).days[date].totalMiles, await get(onDay("prs/runs")), await get("stats/runs")];
    };
    const baseline = await reports();
    const track = await create({ results: [{ event: "1500m", value: 252.36 }] });
    assert.deepEqual(await reports(), baseline);
    assert.equal((await goal(target.id)).best.value, 252.36);
    await request(b, link, "PUT", { kind: "activity", workoutId: track.id }, 204);
    assert.deepEqual((await linked()).results, track.results);
    assert.equal((await linked()).durationSeconds, null);
    const updated = await patch(track, { results: [jump] });
    assert.deepEqual((await linked()).results, updated.results);
    assert.equal((await goal(target.id)).best, null);
    await remove(path(updated));
    assert.equal(await linked(), null);
    await remove("goals/" + target.id);
    await remove(url);
    await remove("runs/" + run.id);
  });
}
