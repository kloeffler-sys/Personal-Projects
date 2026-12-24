import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { addDays } from "../../../lib/planning/src/index.ts";

// Queue both operations on a real lock in the disposable database.
// Observe the blocked queries before releasing it, regardless of machine speed.
export async function race(pool, planId, first, second) {
  const db = await pool.connect();
  const pending = [];
  try {
    await db.query("BEGIN");
    // When testing new plans there's no existing row to lock. Permit reads
    // but hold the first write until both concurrent requests are in flight.
    if (planId === null) await db.query("LOCK TABLE training_plans IN SHARE MODE");
    else await db.query("SELECT id FROM training_plans WHERE id=ANY($1) FOR UPDATE", [[planId].flat()]);
    for (const start of [first, second]) {
      const job = start();
      pending.push(job);
      const deadline = Date.now() + 5000;
      while (true) {
        const { rows: [{ n }] } = await pool.query(`
          SELECT count(*)::integer AS n FROM pg_stat_activity
          WHERE datname=current_database() AND wait_event_type='Lock'`);
        if (n >= pending.length) break;
        assert.ok(Date.now() < deadline, "both operations should contend for locks");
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
      ["/end", "POST", { today: date }], ["/reopen", "POST", { today: date }],
      ["/move", "POST", { today: date, startDate: day(2), updatedAt: before.updatedAt }],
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

  const lifecycle = (who, id, action, changes = {}) =>
    request(who, plan(id) + "/" + action, "POST", { today: date, ...changes });
  const preview = (access, status = 200) =>
    request(b, "plan-invites/preview", "POST", { ...access, today: date }, status);
  const joinBody = access => ({ ...access, today: date, shareProgress: true });
  const group = { name: "Team", startDate: date, totalWeeks: 2, forGroup: true };

  await t.test("sharing a personal plan leaves its creator's group slot free and checks only the friend's shared slot", async () => {
    const source = await post(a, "plans", draft([]));
    const access = await invite(source.id);
    const club = await post(a, "plans", group);
    const clubLink = await invite(club.id);
    const personal = await post(b, "plans", draft([]));
    const old = await post(b, "plans", { ...group, startDate: day(-14) });
    const current = await post(b, "plans", group);
    assert.deepEqual((await preview(access)).conflict, {
      id: current.id, name: current.name, startDate: date, targetDate: day(13), joined: false,
    });
    assert.match((await request(b, "plan-invites/join", "POST", joinBody(access), 409)).error, /end that plan first/);
    assert.equal((await request(a, plan(source.id))).followerCount, 0);
    await lifecycle(b, current.id, "end");
    assert.equal((await preview(access)).conflict, undefined);
    const id = await join(access);
    assert.deepEqual(await request(b, "plan-invites/join", "POST", joinBody(access)), { copyPlanId: id });
    assert.deepEqual((await preview(clubLink)).conflict, {
      id, name: source.name, startDate: date, targetDate: day(27), joined: true,
    });
    assert.match((await request(b, "plans", "POST", group, 409)).error, /leave that plan first/);
    await request(b, plan(personal.id), "PUT", { forGroup: true }, 409);
    await leave(id, false);
    const next = await join(clubLink);
    assert.equal((await copy(next)).forGroup, false);
    assert.deepEqual(await copy(personal.id), personal);
    await leave(next, false);
    for (const p of [current, old, personal]) await remove(b, plan(p.id));
    for (const p of [club, source]) await remove(a, plan(p.id));
  });

  await t.test("move, end and reopen sync even when another shared plan now overlaps, and the link follows status", async () => {
    const future = await post(a, "plans", {
      ...draft([run("Tempo", 20), run("Hills", 21)], [day(22)]), startDate: day(14), targetDate: day(41), forGroup: true,
    });
    const access = await invite(future.id);
    const id = await join(access);
    const mine = await post(b, "plans", group);
    const moved = await lifecycle(a, future.id, "move", { updatedAt: future.updatedAt, startDate: date });
    const after = await copy(id);
    assert.equal(moved.forGroup, true);
    assert.equal(after.forGroup, false);
    assert.deepEqual([after.startDate, after.targetDate], [date, day(27)]);
    assert.deepEqual(after.programming.sessions.map(s => s.date), [day(6), day(7)]);
    assert.deepEqual(after.programming.restDays, [day(8)]);
    await skip(id, after.programming.sessions[0]);
    await lifecycle(a, future.id, "end");
    assert.equal((await copy(id)).endedOn, date);
    const { followers: [friend] } = await request(a, plan(future.id) + "/sharing");
    assert.deepEqual(friend.sessions.map(s => s.status), ["skipped"]);
    await request(a, plan(future.id) + "/invite", "POST", {}, 400);
    const inactive = { error: "This invite link isn't active. Ask for a new one." };
    assert.deepEqual(await preview(access, 404), inactive);
    assert.deepEqual(await request(b, "plan-invites/join", "POST", joinBody(access), 404), inactive);
    await lifecycle(a, future.id, "reopen");
    assert.equal((await preview(access)).copyPlanId, id);
    assert.equal((await copy(id)).endedOn, null);
    assert.deepEqual((await copy(id)).programming.sessions.map(s => s.status), ["skipped", "planned"]);
    assert.deepEqual(await copy(mine.id), mine);
    await leave(id, false);
    await remove(b, plan(mine.id));
    await remove(a, plan(future.id));
  });

  await t.test("leaving, removal and simultaneous source deletion and personal save archive only overlapping copies", async () => {
    const personal = { name: "My week", startDate: day(21), totalWeeks: 1 };
    const mine = await post(b, "plans", personal);
    for (const reason of ["leave", "remove", "delete"]) {
      const last = run("Finish", 27);
      const source = await post(a, "plans", { ...draft([last]), forGroup: true });
      const id = await join(await invite(source.id));
      await skip(id, last);
      // Only extending the copy to accommodate this skip creates the overlap.
      await save(source.id, draft([]));
      await save(source.id, { ...group, phases: [{ phaseName: "Short", weekStart: 1, weekEnd: 2 }],
        programming: { interval: "weeks", weeks: 2, sessions: [] } });
      assert.equal((await copy(id)).totalWeeks, 2);
      if (reason === "leave") await leave(id, true);
      if (reason === "remove") {
        const { followers: [f] } = await request(a, plan(source.id) + "/sharing");
        await remove(a, plan(source.id) + "/followers/" + f.id);
      }
      if (reason === "delete") {
        const [, updated] = await race(pool, [source.id, mine.id], () => remove(a, plan(source.id)),
          () => request(b, plan(mine.id), "PUT", { ...personal, name: "Revised" }));
        assert.deepEqual(updated, { ...mine, name: "Revised", updatedAt: updated.updatedAt,
          programming: { ...mine.programming, savedOn: date } });
        assert.deepEqual(await copy(mine.id), updated);
      } else {
        assert.deepEqual(await copy(mine.id), mine);
        await remove(a, plan(source.id));
      }
      const detached = await copy(id);
      assert.equal(detached.following, null);
      assert.equal(detached.forGroup, false);
      assert.equal(detached.endedOn, date);
      assert.equal(detached.totalWeeks, 4);
      assert.equal(detached.programming.sessions[0].status, "skipped");
      await remove(b, plan(id));
    }
    await remove(b, plan(mine.id));
  });

  await t.test("racing joins at different sources and racing join versus group create give one shared plan", async () => {
    const one = await post(a, "plans", draft([]));
    const two = await post(a, "plans", group);
    const first = await invite(one.id), second = await invite(two.id);
    const send = (url, body) => () => b(url, { method: "POST", body: JSON.stringify(body) });
    for (const challenger of [send("plan-invites/join", joinBody(second)), send("plans", group)]) {
      const responses = await race(pool, null, send("plan-invites/join", joinBody(first)), challenger);
      assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
      assert.match((await responses.find(r => r.status === 409).json()).error, /These dates overlap/);
      const winner = await responses.find(r => r.status === 201).json();
      if (winner.copyPlanId) await leave(winner.copyPlanId, false);
      else await remove(b, plan(winner.id));
    }
    await remove(a, plan(one.id));
    await remove(a, plan(two.id));
  });
}
