import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { addDays } from "../../../lib/planning/src/index.ts";

// Queue both HTTP requests on a real row lock in the disposable database.
// Observe the blocked queries before releasing it, regardless of machine speed.
async function race(pool, planId, first, second) {
  const db = await pool.connect();
  const pending = [];
  try {
    await db.query("BEGIN");
    await db.query("SELECT id FROM training_plans WHERE id=$1 FOR UPDATE", [planId]);
    for (const start of [first, second]) {
      const job = start();
      pending.push(job);
      const deadline = Date.now() + 5000;
      while (true) {
        const { rows: [{ n }] } = await pool.query(`
          SELECT count(*)::integer AS n FROM pg_stat_activity
          WHERE datname=current_database() AND wait_event_type='Lock'`);
        if (n >= pending.length) break;
        assert.ok(Date.now() < deadline, "both requests should contend for a plan row");
        await Promise.race([job, delay(10)]);
      }
    }
  } finally {
    await db.query("ROLLBACK");
    db.release();
  }
  return Promise.all(pending);
}

export async function testPlanSync(t, { a, b, request, post, pool, date }) {
  const day = n => addDays(date, n);
  const run = (title, n) => ({ id: randomUUID(), sport: "run", title, date: day(n) });
  const draft = (sessions, restDays = []) => ({
    name: "Trail club", eventName: "Autumn", focusAreas: ["Endurance"], startDate: date, targetDate: day(27),
    notes: "My own plan notes",
    phases: [
      { phaseName: "Build", weekStart: 1, weekEnd: 2, notes: "Easy start", weeklyMileageTarget: 39 },
      { phaseName: "Taper", weekStart: 3, weekEnd: 4, weeklyStrengthSessions: 1 },
    ],
    programming: { interval: "weeks", weeks: 4, sessions, restDays },
  });
  const plan = id => "plans/" + id;
  const copy = id => request(b, plan(id));
  const save = (id, body) => request(a, plan(id), "PUT", body);
  const remove = (client, path, body) => request(client, path, "DELETE", body, 204);
  const sessionPath = (id, session) => plan(id) + "/sessions/" + session.id;
  const skip = (id, session) => request(b, sessionPath(id, session) + "/skip", "PUT", { reason: "Private" }, 204);
  const link = (id, session, workoutId) => request(b, sessionPath(id, session) + "/link", "PUT", { kind: "run", workoutId }, 204);
  const leave = (id, keepCopy) => remove(b, plan(id) + "/follow", { keepCopy });
  const invite = id => request(a, plan(id) + "/invite", "POST", {});
  const join = async ({ token }, today = date) => (await post(b, "plan-invites/join", { token, today, shareProgress: true })).copyPlanId;
  const record = () => post(b, "runs", { date, type: "Easy", durationSeconds: 1490, distanceMiles: 3 });
  const targetsArePrivate = ({ phases, notes }) => {
    assert.equal(notes, null);
    for (const phase of phases) {
      assert.deepEqual(phase.volumeTargets, []);
      assert.equal(phase.weeklyMileageTarget, null);
      assert.ok(!("weeklySpeedSessions" in phase));
      assert.equal(phase.weeklyStrengthSessions, null);
    }
  };

  await t.test("late joins protect outcomes, sync schedule and phase changes, then detach as an editable outline", async () => {
    const past = run("Before joining", 0), done = run("Easy", 1), skipped = run("Hills", 27);
    const move = run("Tempo", 5), drop = run("Drop", 6);
    const body = draft([past, done, skipped, move, drop], [day(4)]);
    const source = await post(a, "plans", body);
    await pool.query("UPDATE training_plan_phases SET weekly_speed_sessions=3 WHERE id=$1", [source.phases[0].id]);
    const speed = async phase => (await pool.query("SELECT weekly_speed_sessions FROM training_plan_phases WHERE id=$1",
      [phase.id])).rows[0].weekly_speed_sessions;
    const id = await join(await invite(source.id), day(1));
    const before = await copy(id);
    assert.deepEqual(before.programming.sessions.map(s => s.id), [done.id, move.id, drop.id, skipped.id]);
    assert.deepEqual(before.following, { creatorName: "Keagan", shareProgress: true });
    assert.equal(before.followerCount, 0);
    assert.equal((await request(a, "plans")).find(s => s.id === source.id).followerCount, 1);
    targetsArePrivate(before);
    assert.equal(await speed(before.phases[0]), null);
    for (const [suffix, method, data] of [
      ["", "PUT", body], ["/notes", "PATCH", { notes: "change" }],
      ["/phases/" + before.phases[0].id, "PATCH", { weeklyMileageTarget: 1 }],
      ["", "DELETE"], ["/invite", "POST", {}],
    ]) {
      assert.deepEqual(await request(b, plan(id) + suffix, method, data, 409),
        { error: "Leave this shared plan before changing it." });
    }
    const workout = await record();
    await link(id, done, workout.id);
    await remove(b, sessionPath(id, done) + "/link");
    await skip(id, done);
    await remove(b, sessionPath(id, done) + "/link");
    await link(id, done, workout.id);
    await skip(id, skipped);

    await request(a, plan(source.id) + "/notes", "PATCH", { notes: "Private edit" });
    await request(a, plan(source.id) + "/phases/" + source.phases[0].id, "PATCH", {
      weeklyMileageTarget: 44, notes: "Start with strides",
    });
    const patched = await copy(id);
    assert.equal(patched.phases[0].notes, "Start with strides");
    assert.equal(await speed(source.phases[0]), 3);
    assert.equal(await speed(patched.phases[0]), null);
    targetsArePrivate(patched);
    const moved = { ...move, title: "Faster", date: day(7), notes: "Shared" };
    const added = run("More hills", 9);
    const edits = [{ ...done, title: "Replaced", date: day(3) }, { ...skipped, title: "Changed" }, moved, added];
    await save(source.id, { ...draft(edits, [date, day(1), day(8)]), name: "New name" });
    const edited = await copy(id);
    assert.equal(edited.name, "New name");
    assert.deepEqual(edited.programming.restDays, [day(8)]);
    assert.deepEqual(edited.programming.sessions.map(s => [s.id, s.title, s.date, s.status]), [
      [done.id, done.title, done.date, "completed"], [move.id, moved.title, moved.date, "planned"],
      [added.id, added.title, added.date, "planned"], [skipped.id, skipped.title, skipped.date, "skipped"],
    ]);
    assert.equal(edited.programming.sessions[1].notes, "Shared");
    targetsArePrivate(edited);

    await save(source.id, draft([]));
    await save(source.id, { ...draft([]), startDate: day(10), targetDate: day(23),
      phases: [{ phaseName: "First", weekStart: 1, weekEnd: 1 }, { phaseName: "Last", weekStart: 2, weekEnd: 2 }] });
    const short = await copy(id);
    assert.deepEqual(short.programming.sessions, [edited.programming.sessions[0], edited.programming.sessions.at(-1)]);
    assert.equal(short.startDate, day(10));
    assert.equal(short.targetDate, day(23));
    await leave(id, true);
    const own = await copy(id);
    assert.equal(own.following, null);
    assert.equal(own.startDate, done.date);
    assert.equal(own.targetDate, skipped.date);
    assert.equal(own.totalWeeks, 4);
    assert.deepEqual(own.phases.map(p => [p.weekStart, p.weekEnd]), [[1, 3], [4, 4]]);
    const saved = await request(b, plan(id), "PUT", { ...own, name: "My next race" });
    await save(source.id, draft([run("Unrelated", 2)]));
    assert.deepEqual(await copy(id), saved);
    await remove(a, plan(source.id));
    await remove(b, plan(id));
    await remove(b, "runs/" + workout.id);
  });

  await t.test("past unresolved sessions and past rest days survive a later sync and source deletion", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: new Date(date + "T12:00:00") });
    const early = run("First", 0);
    const source = await post(a, "plans", draft([early], [day(1)]));
    const id = await join(await invite(source.id));
    t.mock.timers.setTime(+new Date(day(2) + "T12:00:00"));
    const next = run("Next", 2);
    await save(source.id, draft([early, next], [day(1), day(3)]));
    const synced = await copy(id);
    assert.deepEqual(synced.programming.sessions.map(s => [s.id, s.status]), [[early.id, "planned"], [next.id, "planned"]]);
    assert.deepEqual(synced.programming.restDays, [day(1), day(3)]);
    await remove(a, plan(source.id));
    const detached = await copy(id);
    assert.equal(detached.following, null);
    assert.deepEqual(detached.programming, synced.programming);
    await remove(b, plan(id));
  });

  await t.test("a friend's strength templates are separate, weight-free snapshots with no resurrection after deletion", async () => {
    const legs = { name: "Legs", exercises: [
      { exerciseName: "Lunge", orderIndex: 1, defaultSets: 4, defaultReps: 9, defaultWeightLbs: 91 },
      { exerciseName: "Squat", orderIndex: 0, defaultSets: 2, defaultReps: 5, defaultWeightLbs: 253 },
    ] };
    const original = await post(a, "templates", legs);
    const previous = await post(b, "templates", { name: "Legs", exercises: [{ exerciseName: "Step up" }] });
    const retired = await post(a, "templates", { ...legs, name: "Old" });
    const strength = (n, templateId) => ({ ...run("Gym", n), sport: "strength", templateId });
    const sessions = [strength(1, original.id), strength(3, original.id), strength(4, retired.id)];
    const source = await post(a, "plans", draft(sessions));
    await remove(a, "templates/" + retired.id);
    const id = await join(await invite(source.id));
    const references = async () => (await copy(id)).programming.sessions.map(s => s.templateId);
    const [mine] = await references();
    assert.ok(mine && mine !== previous.id && mine !== original.id);
    assert.deepEqual(await references(), [mine, mine, undefined]);
    assert.deepEqual(await request(b, "templates/" + previous.id), previous);
    const local = await request(b, "templates/" + mine);
    assert.equal(local.name, "Legs (Keagan)");
    assert.deepEqual(local.exercises.map(ex => [ex.templateId, ex.exerciseName, ex.orderIndex, ex.defaultSets, ex.defaultReps, ex.defaultWeightLbs]),
      [[mine, "Squat", 0, 2, 5, null], [mine, "Lunge", 1, 4, 9, null]]);
    const customized = await request(b, "templates/" + mine, "PUT", {
      ...local, exercises: local.exercises.map(ex => ({ ...ex, defaultWeightLbs: 75 })),
    });
    await request(a, "templates/" + original.id, "PUT", { name: "Edited", exercises: [{ exerciseName: "Jump" }] });
    const later = await post(a, "templates", { ...legs, name: "New routine" });
    sessions.push(strength(7, later.id));
    await save(source.id, draft(sessions));
    const added = (await references()).at(-1);
    assert.ok(added && added !== later.id && added !== mine);
    assert.equal((await request(b, "templates/" + added)).exercises[0].defaultWeightLbs, null);
    assert.deepEqual(await request(b, "templates/" + mine), customized);
    await remove(a, "templates/" + original.id);
    await remove(b, "templates/" + added);
    await save(source.id, draft(sessions));
    assert.deepEqual(await references(), [mine, mine, undefined, undefined]);
    await leave(id, false);
    await request(b, plan(id), "GET", undefined, 404);
    assert.deepEqual(await request(b, "templates/" + mine), customized);
    await remove(b, "templates/" + mine);
    await remove(b, "templates/" + previous.id);
    await remove(a, "templates/" + later.id);
    await remove(a, plan(source.id));
  });

  await t.test("concurrent join, link and leave serialize with saves and cannot miss or revive a follow", async () => {
    const planned = run("Original", 1);
    const source = await post(a, "plans", draft([planned]));
    const access = await invite(source.id);
    const updated = { ...planned, title: "Changed" };
    const [id] = await race(pool, source.id, () => join(access), () => save(source.id, draft([updated])));
    assert.equal((await copy(id)).programming.sessions[0].title, updated.title);
    const workout = await record();
    await race(pool, id, () => link(id, planned, workout.id), () => save(source.id, draft([])));
    const [done] = (await copy(id)).programming.sessions;
    assert.equal(done.title, updated.title);
    assert.equal(done.workout.workoutId, workout.id);
    await race(pool, source.id, () => leave(id, true), () => save(source.id, { ...draft([]), name: "After leaving" }));
    const detached = await copy(id);
    assert.equal(detached.following, null);
    assert.equal(detached.name, source.name);
    assert.equal((await request(a, plan(source.id))).followerCount, 0);
    await remove(b, plan(id));
    await remove(a, plan(source.id));
    await remove(b, "runs/" + workout.id);
  });

  await t.test("a failed copy rolls back the source and phase changes, leaving without a copy preserves workouts", async () => {
    const planned = run("Intervals", 0);
    const source = await post(a, "plans", draft([planned]));
    const id = await join(await invite(source.id));
    const before = await Promise.all([request(a, plan(source.id)), copy(id)]);
    await pool.query("ALTER TABLE training_plans ADD CONSTRAINT test_copy_failure CHECK (id <> " + Number(id) + " OR name <> 'Fault')");
    try {
      const failed = await a(plan(source.id), { method: "PUT", body: JSON.stringify({ ...draft([]), name: "Fault" }) });
      assert.equal(failed.status, 500);
      assert.deepEqual(await Promise.all([request(a, plan(source.id)), copy(id)]), before);
    } finally {
      await pool.query("ALTER TABLE training_plans DROP CONSTRAINT test_copy_failure");
    }
    const workout = await record();
    await link(id, planned, workout.id);
    await leave(id, false);
    await request(b, plan(id), "GET", undefined, 404);
    assert.deepEqual(await request(b, "runs/" + workout.id), workout);
    await remove(a, plan(source.id));
    await remove(b, "runs/" + workout.id);
  });
}
