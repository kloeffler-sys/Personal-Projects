import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { addDays } from "../../../lib/planning/src/index.ts";
import { race } from "./plan-sync.mjs";

export async function testPlanLifecycle(t, { owner, stranger, request, post, pool, date, api }) {
  const { id: userId } = await request(owner, "profile");
  const day = n => addDays(date, n);
  const session = n => ({ id: randomUUID(), title: "Easy", sport: "run", date: day(n) });
  const plan = (start, weeks = 2) => ({ name: "Base", startDate: day(start), totalWeeks: weeks });
  const create = body => post(owner, "plans", body);
  const path = p => "plans/" + p.id;
  const edit = (p, body, status = 200) => request(owner, path(p), "PUT", body, status);
  const read = p => request(owner, path(p));
  const remove = p => request(owner, path(p), "DELETE", undefined, 204);
  const action = (p, name, status = 200, body = {}) =>
    request(owner, path(p) + "/" + name, "POST", { today: date, ...body }, status);
  const move = (p, n, status) => action(p, "move", status, { startDate: day(n), updatedAt: p.updatedAt });
  const link = (p, s, command, body) =>
    request(owner, path(p) + "/sessions/" + s.id + "/" + command, "PUT", body, 204);

  await t.test("plan slots block concurrent creates, allow old bodies and preserve schedules on a slot change", async () => {
    const body = { ...plan(0), name: "Club", notes: "Race day",
      phases: [{ phaseName: "Build", weekStart: 1, weekEnd: 2 }],
      programming: { interval: "weeks", weeks: 2, sessions: [session(2)], restDays: [day(1)] } };
    const send = () => owner("plans", { method: "POST", body: JSON.stringify(body) });
    const responses = await race(pool, null, send, send);
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    const [mine] = await request(owner, "plans");
    assert.equal(mine.forGroup, false);
    assert.equal(mine.endedOn, null);
    const label = n => new Date(day(n)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
    assert.deepEqual(await responses.find(r => r.status === 409).json(),
      { error: "These dates overlap Club (" + label(0) + " – " + label(13) + "). Start on " + label(14) + " or later, or end that plan first." });
    const other = await create({ ...plan(0), forGroup: true });
    await request(owner, "plans", "POST", { ...plan(13), forGroup: true }, 409);
    await edit(mine, { forGroup: true }, 409);
    await edit(other, { forGroup: false }, 409);
    assert.equal((await edit(other, plan(0))).forGroup, true);
    await remove(other);
    const group = await edit(mine, { forGroup: true, updatedAt: mine.updatedAt });
    assert.deepEqual(group, { ...mine, forGroup: true, updatedAt: group.updatedAt });
    await edit(group, { forGroup: false, updatedAt: mine.updatedAt }, 409);
    assert.equal((await edit(group, { forGroup: false })).forGroup, false);
    const next = await create(plan(14));
    await edit(next, plan(13), 409);
    assert.equal((await edit(next, plan(15))).startDate, day(15));
    await remove(next);
    await remove(mine);
  });

  await t.test("old overlaps allow edits and shortening, but extensions and slot changes check again", async () => {
    const mine = await create(plan(0));
    const other = await create({ ...plan(0), forGroup: true });
    await pool.query("UPDATE training_plans SET for_group=false WHERE id=$1", [other.id]);
    const body = { ...plan(0), phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 2 }],
      programming: { interval: "weeks", weeks: 1, sessions: [session(1)] } };
    assert.equal((await edit(mine, body)).programming.sessions[0].id, body.programming.sessions[0].id);
    assert.equal((await edit(mine, plan(0, 1))).totalWeeks, 1);
    await edit(mine, plan(0), 409);
    await edit(other, { forGroup: true });
    await edit(other, { forGroup: false }, 409);
    await remove(other);
    await remove(mine);
  });

  await t.test("lifecycle routes check owner and today, allow notes, and give back the ended day", async () => {
    const mine = await create(plan(-2));
    for (const name of ["end", "reopen", "move"]) {
      const body = { today: date, startDate: day(2), updatedAt: mine.updatedAt };
      await request(stranger, path(mine) + "/" + name, "POST", body, 404);
      for (const today of [day(-2), day(2), null]) await action(mine, name, 400, { ...body, today });
    }
    await move(mine, 2, 409);
    const ended = await action(mine, "end");
    assert.equal(ended.endedOn, date);
    assert.deepEqual(await action(mine, "end", 200, { today: day(1) }), ended);
    const locked = { error: "Reopen this plan before changing it." };
    assert.deepEqual(await edit(mine, plan(0), 409), locked);
    assert.deepEqual(await request(owner, path(mine) + "/phases/" + mine.phases[0].id, "PATCH", { notes: "No" }, 409), locked);
    await request(owner, path(mine) + "/notes", "PATCH", { notes: "Reflection" });
    await request(owner, "plans", "POST", plan(-1), 409);
    const next = await create(plan(0));
    await action(mine, "reopen", 409);
    assert.equal((await read(mine)).endedOn, date);
    await remove(next);
    const back = await action(mine, "reopen");
    assert.equal(back.endedOn, null);
    assert.equal(back.notes, "Reflection");
    await remove(mine);
    const last = await create(plan(-6, 1));
    await action(last, "end");
    await action(last, "reopen", 409, { today: day(1) });
    await action(last, "reopen");
    await action(last, "end", 409, { today: day(1) });
    await remove(last);
  });

  await t.test("move preserves IDs, templates and workouts, shifts dates together and refuses stale or resolved plans", async () => {
    const run = await post(owner, "runs", { date: day(-15), type: "Easy", distanceMiles: 2, durationSeconds: 900 });
    await post(owner, "lift-sessions", { date, exercises: [{ exerciseName: "Row", sets: [{ weightLbs: 50, reps: 4 }] }] });
    await post(owner, "training-activities", { date, activityType: "cycling", durationMinutes: 30 });
    const workouts = () => Promise.all(["runs", "lift_sessions", "training_activities"].map(async table =>
      (await pool.query("SELECT * FROM " + table + " WHERE user_id=$1 ORDER BY id", [userId])).rows));
    const before = await workouts();
    assert.deepEqual(before.map(rows => rows.length), [1, 1, 1]);
    const template = await post(owner, "templates", { name: "Strength", exercises: [{ exerciseName: "Row" }] });
    const lift = { ...session(9), sport: "strength", title: "Row", templateId: template.id };
    const easy = session(11);
    const active = await create(plan(0, 1));
    const future = await create({ ...plan(7), targetDate: day(19),
      phases: [{ phaseName: "Build", weekStart: 1, weekEnd: 2 }],
      programming: { interval: "weeks", weeks: 2, sessions: [lift, easy], restDays: [day(8), day(18)] } });
    await action(future, "end", 409);
    await move(future, -1, 400);
    await move(future, 6, 409);
    assert.deepEqual(await read(future), future);
    const shifted = await move(future, 14);
    assert.deepEqual([shifted.startDate, shifted.targetDate, shifted.totalWeeks], [day(14), day(26), 2]);
    assert.deepEqual(shifted.phases, future.phases);
    assert.deepEqual(shifted.programming, { ...future.programming, restDays: [day(15), day(25)],
      sessions: future.programming.sessions.map(s => ({ ...s, date: addDays(s.date, 7) })) });
    assert.match((await move(future, 21, 409)).error, /This plan has changed/);
    assert.deepEqual(await workouts(), before);
    await link(shifted, lift, "skip", {});
    assert.match((await move(shifted, 21, 409)).error, /completed or skipped/);
    await request(owner, path(shifted) + "/sessions/" + lift.id + "/link", "DELETE", undefined, 204);
    await link(shifted, easy, "link", { kind: "run", workoutId: run.id });
    assert.match((await move(shifted, 21, 409)).error, /completed or skipped/);
    await remove(active);
    const ended = await action(shifted, "end", 409);
    assert.match(ended.error, /active/);
    await remove(shifted);
    const scheduled = session(2);
    const flexible = await create({ ...plan(2),
      phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 2 }],
      programming: { interval: "weeks", weeks: 2, sessions: [scheduled] } });
    const started = await move(flexible, 0);
    assert.equal(started.targetDate, null);
    assert.equal(started.startDate, date);
    await link(started, scheduled, "link", { kind: "run", workoutId: run.id });
    const linked = (await read(started)).programming;
    assert.equal(linked.sessions[0].workout.workoutId, run.id);
    assert.deepEqual((await action(started, "end")).programming, linked);
    assert.deepEqual(await workouts(), before);
    assert.deepEqual((await action(started, "reopen")).programming, linked);
    assert.deepEqual(await workouts(), before);
    await remove(started);
    assert.deepEqual(await workouts(), before);
  });

  await t.test("save during a watch import does not deadlock, late sync uses the recording day before the ended cutoff", async () => {
    const mine = await create(plan(-3));
    const sessions = [session(-2), session(-1), session(0)];
    await pool.query("UPDATE training_plans SET programming=$1 WHERE id=$2",
      [{ interval: "weeks", weeks: 2, sessions }, mine.id]);
    const sync = n => api.db.transaction(tx => api.deviceLog.saveDeviceActivity(tx, userId, "garmin", {
      sourceId: randomUUID(), date: day(n), startTime: day(n) + "T15:30:00Z", sport: "run",
      sportLabel: "Running", durationSeconds: 2600, distanceMeters: 7500,
    }));
    const [, imported] = await race(pool, mine.id, () => edit(mine, plan(-3)), () => sync(-2));
    assert.equal(imported, "imported");
    await action(mine, "end");
    assert.equal(await sync(-1), "imported");
    assert.equal(await sync(0), "imported");
    const ended = await read(mine);
    assert.deepEqual(ended.programming.sessions.map(s => s.status), ["completed", "completed", "planned"]);
    const run = await post(owner, "runs", { date, type: "Easy", distanceMiles: 1, durationSeconds: 600 });
    await link(mine, sessions[2], "link", { kind: "run", workoutId: run.id });
    const reopened = await action(mine, "reopen");
    assert.deepEqual(reopened.programming.sessions.map(s => s.status), ["completed", "completed", "completed"]);
    await remove(mine);
    assert.deepEqual(await request(owner, "runs/" + run.id), run);
  });
}
