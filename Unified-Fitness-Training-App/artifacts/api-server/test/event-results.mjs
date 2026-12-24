import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { addDays } from "../../../lib/planning/src/index.ts";

export async function testEventResults(t, { a, b, date, request, post }) {
  const create = (sport, client = b) => post(client, "events?today=" + date, {
    name: "Private competition", date, sport, notes: "Private notes",
  });
  const event = async id => (await request(b, "events")).find(row => row.id === id);
  const del = (path, client = b) => request(client, path, "DELETE", undefined, 204);
  const run = { type: "Race", date, distanceMiles: 3.1, durationSeconds: 1701 };
  const lift = { competition: true, date, exercises: [{ exerciseName: "Squat", sets: [{ weightLbs: 200, reps: 1 }] }] };
  const bike = { competition: true, date, activityType: "cycling", durationMinutes: 57, distanceMiles: 15.2 };

  for (const [path, kind, sport, fields, seconds] of [
    ["runs", "run", "run", run, 1701],
    ["lift-sessions", "lift", "strength", lift, null],
    ["training-activities", "activity", "cycling", bike, 3420],
  ]) {
    await t.test(path + " link on create, retry, edit, unlink and delete without exposing private fields", async () => {
      const { id } = await create(sport);
      const ordinary = kind === "run" ? { type: "Easy" } : { competition: false };
      const data = { ...fields, eventId: id, date: addDays(date, -1), clientSessionId: randomUUID(), notes: "My workout" };
      assert.equal((await request(b, path, "POST", { ...data, ...ordinary }, 400)).code, "event_mismatch");
      assert.deepEqual(await request(b, path), []);
      const submit = () => b(path, { method: "POST", body: JSON.stringify(data) });
      const responses = await Promise.all([submit(), submit()]);
      assert.deepEqual(responses.map(r => r.status).sort(), [200, 201]);
      const saved = await responses[0].json();
      assert.deepEqual(await responses[1].json(), saved);
      const detail = path + "/" + saved.id;
      assert.equal(saved.eventId, id);
      assert.equal((await request(b, path))[0].eventId, id);
      assert.deepEqual(await request(b, detail), saved);
      assert.deepEqual(await request(b, path, "POST", { ...data, eventId: null }), saved);
      assert.deepEqual(await request(a, "events"), []);
      await request(a, detail, "GET", undefined, 404);
      const actual = { id: saved.id, date: data.date, kind, sport, durationSeconds: seconds, distanceMiles: fields.distanceMiles ?? null };
      assert.deepEqual((await event(id)).result, actual);
      const edited = kind === "lift"
        ? await request(b, detail + "/full", "PUT", { ...lift, updatedAt: saved.updatedAt, durationSeconds: 1234 })
        : await request(b, detail, "PATCH", { updatedAt: saved.updatedAt, date, durationSeconds: 1234, distanceMiles: 4 });
      assert.equal(edited.eventId, id);
      assert.deepEqual((await event(id)).result, { ...actual, date, durationSeconds: 1234, distanceMiles: kind === "lift" ? null : 4 });
      const patch = (row, fields) => request(b, detail, "PATCH", { updatedAt: row.updatedAt, ...fields });
      const cleared = await patch(edited, { eventId: null });
      assert.equal(cleared.eventId, null);
      assert.equal((await event(id)).result, null);
      // Replaying the original create after a later edit must not revive the link.
      assert.equal((await request(b, path, "POST", data)).eventId, null);
      const linked = await patch(cleared, { eventId: id });
      assert.equal(linked.eventId, id);
      const unflagged = await patch(linked, ordinary);
      assert.equal(unflagged.eventId, null);
      assert.equal((await event(id)).result, null);
      const relinked = await patch(unflagged, { eventId: id, ...(kind === "run" ? { type: "Race" } : { competition: true }) });
      assert.equal(relinked.eventId, id);
      await del(detail);
      assert.equal((await event(id)).result, null);
      await del("events/" + id);
    });
  }

  await t.test("unknown and foreign events fail identically and invalid edits leave the original workout and event intact", async () => {
    const other = await create("run", a);
    const own = await create("run");
    const wrong = await create("swimming");
    const denied = eventId => request(b, "runs", "POST", { ...run, eventId }, 404);
    const error = await denied(other.id);
    assert.equal(error.code, "event_unavailable");
    assert.deepEqual(error, await denied(2147483647));
    for (const eventId of [0, -1, 1.5, "1", 2147483648]) await request(b, "runs", "POST", { ...run, eventId }, 400);
    assert.deepEqual(await request(b, "runs"), []);
    const saved = await post(b, "runs", { ...run, eventId: own.id });
    const path = "runs/" + saved.id;
    const update = (eventId, status) => request(b, path, "PATCH", { updatedAt: saved.updatedAt, distanceMiles: 9, eventId }, status);
    assert.deepEqual(await update(other.id, 404), error);
    assert.equal((await update(wrong.id, 400)).code, "event_mismatch");
    assert.deepEqual(await request(b, path), saved);
    assert.equal((await event(own.id)).result.distanceMiles, run.distanceMiles);
    assert.deepEqual(await request(a, "events"), [other]);
    await del("events/" + other.id, a);
    await del("events/" + own.id);
    assert.deepEqual(await request(b, path), { ...saved, eventId: null });
    await del(path);
    await del("events/" + wrong.id);
  });

  await t.test("only one simultaneous save can claim a multi-sport event and a failed move preserves the previous link", async () => {
    const { id } = await create(null);
    const contenders = [["runs", run], ["training-activities", bike]];
    const responses = await Promise.all(contenders.map(([path, data]) => b(path, {
      method: "POST", body: JSON.stringify({ ...data, eventId: id }),
    })));
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    const winner = responses.findIndex(r => r.status === 201);
    const [path] = contenders[winner];
    assert.equal((await responses[1 - winner].json()).code, "event_taken");
    assert.deepEqual(await request(b, contenders[1 - winner][0]), []);
    const saved = await responses[winner].json();
    const meet = await create("strength");
    const session = await post(b, "lift-sessions", { ...lift, eventId: meet.id });
    const detail = "lift-sessions/" + session.id;
    const move = () => request(b, detail + "/full", "PUT", {
      date, updatedAt: session.updatedAt, exercises: [], eventId: id,
    }, 409);
    assert.equal((await move()).code, "event_taken");
    assert.deepEqual(await request(b, detail), session);
    assert.equal((await event(meet.id)).result.id, session.id);
    await del(path + "/" + saved.id);
    const moved = await request(b, detail, "PATCH", { eventId: id });
    assert.equal(moved.eventId, id);
    assert.equal((await event(meet.id)).result, null);
    assert.equal((await event(id)).result.kind, "lift");
    await del(detail);
    await del("events/" + id);
    await del("events/" + meet.id);
  });

  await t.test("event or activity sport changes keep compatible results and detach incompatible workouts", async () => {
    const { id } = await create("cycling");
    const saved = await post(b, "training-activities", { ...bike, eventId: id });
    const path = "training-activities/" + saved.id;
    const sport = sport => request(b, "events/" + id, "PATCH", { sport });
    assert.equal((await sport(null)).result.sport, "cycling");
    const changed = await request(b, path, "PATCH", { updatedAt: saved.updatedAt, activityType: "rowing" });
    assert.equal((await sport("rowing")).result.sport, "rowing");
    assert.equal((await sport("swimming")).result, null);
    assert.deepEqual(await request(b, path), { ...changed, eventId: null });
    await sport("rowing");
    const linked = await request(b, path, "PATCH", { updatedAt: changed.updatedAt, eventId: id });
    const edited = await request(b, path, "PATCH", { updatedAt: linked.updatedAt, activityType: "cycling" });
    assert.equal(edited.eventId, null);
    assert.equal((await event(id)).result, null);
    await del(path);
    await del("events/" + id);
  });

  await t.test("a failed event edit rolls back track attempts and preserves a result-only competition", async () => {
    const { id } = await create("track");
    const row = await post(b, "training-activities", {
      date, competition: true, activityType: "track", eventId: id, results: [{ event: "40yd", value: 4.8 }],
    });
    assert.deepEqual((await event(id)).result, {
      kind: "activity", id: row.id, sport: "track", date, durationSeconds: null, distanceMiles: null,
    });
    const path = "training-activities/" + row.id;
    const denial = await request(b, path, "PATCH", {
      eventId: 2147483647, updatedAt: row.updatedAt, results: [{ event: "40yd", value: 4.7 }],
    }, 404);
    assert.equal(denial.code, "event_unavailable");
    assert.deepEqual(await request(b, path), row);
    await del(path);
    await del("events/" + id);
  });

  await t.test("a race can complete a planned workout independently of its private event", async () => {
    const { id } = await create("run");
    const saved = await post(b, "runs", { ...run, eventId: id });
    const session = { id: randomUUID(), title: "Race", sport: "run", date };
    const plan = await post(b, "plans", {
      name: "Build", startDate: date, totalWeeks: 1,
      phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 1 }],
      programming: { interval: "day", weeks: 1, sessions: [session] },
    });
    const path = "plans/" + plan.id;
    const link = path + "/sessions/" + session.id + "/link";
    const complete = () => request(b, link, "PUT", { kind: "run", workoutId: saved.id }, 204);
    await complete();
    const before = await request(b, path);
    assert.equal(before.programming.sessions[0].status, "completed");
    assert.doesNotMatch(JSON.stringify(before), /Private competition|Private notes|eventId/);
    await del(link);
    assert.equal((await event(id)).result.id, saved.id);
    await complete();
    await del("events/" + id);
    assert.deepEqual(await request(b, path), before);
    await del(link);
    await del(path);
    await del("runs/" + saved.id);
  });
}
