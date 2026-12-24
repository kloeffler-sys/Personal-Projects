import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { activityDetails, addDays, workoutTypes } from "../../../lib/planning/src/index.ts";
import { race } from "./plan-sync.mjs";

export async function testPlanRepeat(t, { owner, friend, request, post, pool, date, api }) {
  const day = n => addDays(date, n);
  const path = p => "plans/" + p.id;
  const create = body => post(owner, "plans", body);
  const read = (p, who = owner) => request(who, path(p));
  const remove = (p, who = owner) => request(who, path(p), "DELETE", undefined, 204);
  const end = p => request(owner, path(p) + "/end", "POST", { today: date });
  const result = (p, s, action, body) => request(owner, path(p) + "/sessions/" + s.id + "/" + action, "PUT", body, 204);
  const options = {
    name: "Second season", eventName: null, startDate: date, targetDate: null,
    today: date, copyNotes: false, forGroup: false,
  };
  const repeat = (p, changes = {}, status = 201, who = owner) =>
    request(who, path(p) + "/repeat", "POST", { ...options, ...changes }, status);
  const run = date => ({ id: randomUUID(), date, sport: "run", title: "Easy" });

  async function snapshot(p) {
    const rows = async query => (await pool.query(query, [p.id])).rows;
    return {
      plan: await rows("SELECT * FROM training_plans WHERE id=$1"),
      phases: await rows("SELECT * FROM training_plan_phases WHERE plan_id=$1 ORDER BY id"),
      links: await rows("SELECT * FROM plan_session_links WHERE plan_id=$1 ORDER BY id"),
      followers: await rows("SELECT * FROM plan_follows WHERE source_plan_id=$1 ORDER BY id"),
      invite: await rows("SELECT * FROM plan_invites WHERE plan_id=$1"),
    };
  }

  await t.test("an early finish repeats the full group schedule, keeping results, revisions and sharing separate", async () => {
    await request(owner, "profile", "PUT", {
      displayName: "Coach", primarySport: "general", focusAreas: [], favoriteModalities: [], trainingDaysPerWeek: 4,
    });
    const template = (who, name) => post(who, "templates", { name, exercises: [{ exerciseName: "Row" }] });
    const strength = await template(owner, "Rows");
    const deleted = await template(owner, "Old rows");
    const foreign = await template(friend, "Other rows");
    const source = await create({
      name: "First season", eventName: "Autumn race", forGroup: true, startDate: day(-14), targetDate: day(68),
      templateType: "prebuilt", prebuiltKey: "half-marathon-build", focusAreas: ["Endurance", "Strength"],
      notes: "How the race went",
      phases: [
        { phaseName: "Base", weekStart: 1, weekEnd: 4, notes: "Start easy", weeklyMileageTarget: 19.5, weeklyStrengthSessions: 2 },
        { phaseName: "Build", weekStart: 5, weekEnd: 12, notes: "Hills", volumeTargets: [
          { sport: "cycling", metric: "minutes", value: 45 }, { sport: "sports", metric: "sessions", value: 2 },
        ] },
      ],
    });
    // Model a schedule saved across several windows, with one pre-backfill phase.
    const sessions = [
      { ...run(day(-14)), time: "07:45", runType: "Tempo", treadmill: true, inclinePercent: 2.5, distanceMiles: 4.25 },
      run(day(-13)), run(day(-12)),
      ...workoutTypes.filter(s => s !== "run").map((sport, i) => ({
        id: randomUUID(), title: "Practice " + sport, sport, date: day(i - 11), durationMinutes: 30, notes: "Warm up",
        ...(activityDetails[sport] && { activityDetail: activityDetails[sport][0].value }),
        ...(sport === "sports" && { sportType: "other", sportName: "Ultimate", sportSession: "game" }),
        ...(sport === "strength" && { templateId: strength.id }),
      })),
      run(day(2)), // Falls on the repeat's watch import day, after this plan's early finish.
      ...[strength, deleted, foreign].map(({ id }, i) => ({
        id: randomUUID(), title: "Row", date: day(35 + i), sport: "strength", templateId: id,
      })),
      { ...run(day(68)), title: "Race", competition: true, distanceMiles: 13.1 },
    ];
    const schedule = { interval: "weeks", weeks: 2, savedOn: day(-1), sessions, restDays: [day(4), day(31), day(67)] };
    await pool.query("UPDATE training_plans SET programming=$1 WHERE id=$2", [schedule, source.id]);
    await pool.query("UPDATE training_plan_phases SET volume_targets='[]' WHERE id=$1", [source.phases[0].id]);
    await request(owner, "templates/" + deleted.id, "DELETE", undefined, 204);
    const logged = await post(owner, "runs", { date: day(-14), type: "Easy", durationSeconds: 1200, distanceMiles: 2 });
    await result(source, sessions[0], "link", { kind: "run", workoutId: logged.id });
    await result(source, sessions[1], "skip", { reason: "Personal reason" });
    const invite = p => request(owner, path(p) + "/invite", "POST", {});
    const join = async ({ token }) => {
      const { copyPlanId } = await post(friend, "plan-invites/join", { token, today: date, shareProgress: true });
      return read({ id: copyPlanId }, friend);
    };
    const originalInvite = await invite(source);
    const follower = await join(originalInvite);
    const original = await end(source);
    const before = await snapshot(source);
    assert.deepEqual([before.links.length, before.followers.length, before.invite.length], [2, 1, 1]);
    const unchanged = async () => assert.deepEqual(await snapshot(source), before);

    const changes = { targetDate: day(82), eventName: "Spring race", forGroup: true };
    await repeat(source, {}, 400);
    await repeat(source, { ...changes, targetDate: day(83) }, 400);
    const copy = await repeat(source, changes);
    await unchanged();
    assert.deepEqual(await read(copy), copy);
    assert.notEqual(copy.id, original.id);
    assert.notEqual(copy.createdAt, original.createdAt);
    assert.notEqual(copy.updatedAt, original.updatedAt);
    assert.deepEqual([copy.name, copy.eventName, copy.startDate, copy.targetDate, copy.forGroup],
      [options.name, changes.eventName, date, changes.targetDate, true]);
    assert.deepEqual([copy.endedOn, copy.notes, copy.following, copy.followerCount], [null, null, null, 0]);
    assert.deepEqual(await request(owner, path(copy) + "/sharing"), { token: null, followers: [] });
    for (const key of ["focusAreas", "templateType", "prebuiltKey", "totalWeeks"]) assert.deepEqual(copy[key], original[key]);
    assert.equal(copy.phases.length, original.phases.length);
    copy.phases.forEach((phase, i) => {
      assert.notEqual(phase.id, original.phases[i].id);
      assert.deepEqual(phase, { ...original.phases[i], id: phase.id, planId: copy.id });
    });
    assert.equal(copy.phases[0].volumeTargets.length, 2);
    const copiedRows = await snapshot(copy);
    assert.deepEqual(copiedRows.phases[0].volume_targets, copy.phases[0].volumeTargets);
    assert.deepEqual(copiedRows.links, []);
    const ids = new Set(sessions.map(s => s.id));
    const expected = sessions.map((s, i) => {
      const id = copy.programming.sessions[i].id;
      assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      assert.ok(!ids.has(id));
      ids.add(id);
      const shifted = { ...s, id, date: addDays(s.date, 14), status: "planned", workout: null, skipReason: null };
      if (s.templateId !== strength.id) delete shifted.templateId;
      return shifted;
    });
    assert.deepEqual(copy.programming, { ...schedule, savedOn: date, sessions: expected, restDays: [day(18), day(45), day(81)] });
    const again = await repeat(source, {
      startDate: day(1), targetDate: day(83), copyNotes: true, forGroup: false,
    });
    assert.equal(again.notes, original.notes);
    const moved = await request(owner, path(again) + "/move", "POST", {
      today: date, startDate: day(7), updatedAt: again.updatedAt,
    });
    assert.equal(moved.targetDate, day(89));
    assert.deepEqual(moved.programming, {
      ...again.programming,
      sessions: again.programming.sessions.map(s => ({ ...s, date: addDays(s.date, 6) })),
      restDays: [day(25), day(52), day(88)],
    });
    await remove(again);
    const newInvite = await invite(copy);
    assert.notEqual(newInvite.token, originalInvite.token);
    const joined = await join(newInvite);
    assert.deepEqual(joined.programming.sessions.map(s => s.id), expected.map(s => s.id));
    assert.deepEqual(joined.programming.restDays, copy.programming.restDays);
    const next = { startDate: day(84), targetDate: day(166) };
    assert.deepEqual(await repeat(joined, next, 409, friend),
      { error: "Leave this shared plan and keep a copy before repeating it." });
    await request(friend, path(joined) + "/follow", "DELETE", { keepCopy: true }, 204);
    const kept = await repeat(joined, next, 201, friend);
    assert.equal(kept.following, null);
    assert.equal(kept.programming.sessions.length, sessions.length);
    await remove(kept, friend);
    await remove(joined, friend);

    // The regular save route can edit this window but cannot change later weeks.
    const edit = structuredClone(copy);
    edit.programming.sessions.at(-1).title = "Too far ahead";
    await request(owner, path(copy), "PUT", edit, 400);
    edit.programming.sessions.at(-1).title = "Race";
    edit.programming.sessions[0].title = "New tempo";
    const saved = await request(owner, path(copy), "PUT", edit);
    assert.deepEqual(saved.programming, edit.programming);
    await unchanged();
    const newRun = await post(owner, "runs", { date, type: "Tempo", durationSeconds: 1500, distanceMiles: 3 });
    await result(copy, expected[0], "link", { kind: "run", workoutId: newRun.id });
    await result(copy, expected[1], "skip", { reason: "New reason" });
    const { id: userId } = await request(owner, "profile");
    assert.equal(await api.db.transaction(tx => api.deviceLog.saveDeviceActivity(tx, userId, "garmin", {
      sourceId: randomUUID(), date: day(2), startTime: day(2) + "T11:00:00Z", sport: "run",
      sportLabel: "Running", durationSeconds: 2230, distanceMeters: 7200,
    })), "imported");
    const results = (await read(copy)).programming.sessions;
    assert.equal(results[0].workout.workoutId, newRun.id);
    assert.equal(results[1].skipReason, "New reason");
    assert.equal(results[2].workout.durationSeconds, 2230);
    await unchanged();
    await remove(copy);
    await unchanged();
    assert.deepEqual(await request(owner, "runs/" + newRun.id), newRun);
    assert.deepEqual(await read(original), original);
    await request(friend, path(follower) + "/follow", "DELETE", { keepCopy: false }, 204);
    await remove(original);
  });

  await t.test("one-week repeats preserve calendar offsets over New Year, leap day and both US clock changes", async () => {
    const source = await create({
      name: "New Year", startDate: "2095-12-30", totalWeeks: 1,
      phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 1 }],
      programming: { interval: "month", weeks: 3, restDays: ["2096-01-02"],
        sessions: ["2095-12-31", "2096-01-01", "2096-01-05"].map(run) },
    });
    for (const [startDate, first, second, rest, targetDate] of [
      ["2096-02-28", "2096-02-29", "2096-03-01", "2096-03-02", "2096-03-05"],
      ["2096-03-10", "2096-03-11", "2096-03-12", "2096-03-13", "2096-03-16"],
      ["2096-11-03", "2096-11-04", "2096-11-05", "2096-11-06", "2096-11-09"],
    ]) {
      const copy = await repeat(source, { startDate, targetDate, eventName: "Race" });
      assert.deepEqual([copy.startDate, copy.targetDate, copy.totalWeeks], [startDate, targetDate, 1]);
      assert.deepEqual(copy.programming.sessions.map(s => s.date), [first, second, targetDate]);
      assert.deepEqual(copy.programming.restDays, [rest]);
      await remove(copy);
    }
    await remove(source);
  });

  await t.test("a completed legacy plan starts from its creation day and can keep more than 104 weeks", async () => {
    // Kept copies can exceed the ordinary create limit. Recreate one with
    // no explicit start so using the current date as its anchor would fail.
    const source = await create({ name: "Long term", totalWeeks: 1 });
    const schedule = { interval: "day", weeks: 1, sessions: [run(day(-800)), run(day(-66))], restDays: [day(-67)] };
    await pool.query("UPDATE training_plans SET total_weeks=105, created_at=$1, programming=$2 WHERE id=$3",
      [new Date(day(-800) + "T12:00:00"), schedule, source.id]);
    await pool.query("UPDATE training_plan_phases SET week_end=105 WHERE plan_id=$1", [source.id]);
    const legacy = await read(source);
    assert.deepEqual([legacy.startDate, legacy.inferredStartDate], [null, day(-800)]);
    const copy = await repeat(source);
    assert.deepEqual([copy.totalWeeks, copy.targetDate, copy.phases[0].weekEnd], [105, null, 105]);
    assert.deepEqual(copy.programming.sessions.map(s => s.date), [date, day(734)]);
    assert.deepEqual(copy.programming.restDays, [day(733)]);
    await remove(source);
    await repeat(source, { startDate: day(735) }, 404);
    assert.deepEqual(await request(owner, "plans"), [copy]);
    await remove(copy);
  });

  await t.test("an active targets-only plan and a plan ended on day one repeat for their full lengths", async () => {
    const source = await create({
      name: "Strength", startDate: date, totalWeeks: 1,
      phases: [{ phaseName: "Start", weekStart: 1, weekEnd: 1, weeklyStrengthSessions: 3 }],
    });
    const future = await repeat(source, { startDate: day(7) });
    assert.equal(future.phases[0].weeklyStrengthSessions, 3);
    assert.deepEqual(future.programming.sessions, []);
    await end(source);
    const now = await repeat(source, { targetDate: day(6) });
    assert.deepEqual([now.startDate, now.targetDate, now.endedOn, now.totalWeeks], [date, day(6), null, 1]);
    await remove(source);
    await remove(future);
    await remove(now);
  });

  await t.test("repeat validates ownership, athlete day, both slots and concurrent requests without partial saves", async () => {
    const source = await create({ name: "Personal", startDate: date, totalWeeks: 2 });
    const group = await create({ name: "Group", startDate: date, totalWeeks: 2, forGroup: true });
    const free = { startDate: day(14) };
    await repeat(source, free, 404, friend);
    for (const today of [day(-2), day(2), null]) await repeat(source, { ...free, today }, 400);
    await repeat(source, { startDate: day(-1) }, 400);
    await repeat(source, { ...free, targetDate: day(26) }, 400);
    for (const forGroup of [true, false]) {
      const dates = { startDate: day(13), forGroup };
      const conflict = await request(owner, "plans", "POST", { ...dates, name: "Overlap", totalWeeks: 2 }, 409);
      assert.deepEqual(await repeat(source, dates, 409), conflict);
    }
    const send = p => () => owner(path(p) + "/repeat", { method: "POST", body: JSON.stringify({ ...options, ...free }) });
    // Even two different source rows must serialize on the destination slot.
    for (const other of [source, group]) {
      const responses = await race(pool, [source.id, other.id], send(source), send(other));
      assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
      const winner = await responses.find(r => r.status === 201).json();
      assert.equal((await request(owner, "plans")).length, 3);
      await remove(winner);
    }
    await remove(group);
    const [, stale] = await race(pool, source.id, () => remove(source), send(source));
    assert.equal(stale.status, 404);
    assert.deepEqual(await request(owner, "plans"), []);
  });
}
