import assert from "node:assert/strict";
import { addDays, workoutTypes } from "../../../lib/planning/src/index.ts";

export async function testEvents(t, { a, b, date, request, post, invite, preview, join, del, month, addresses }) {
  const day = offset => addDays(date, offset);
  const create = (data, today = date) => post(a, "events?today=" + today, data);
  const path = event => "events/" + event.id;
  const patch = (event, data, today = date, status = 200) =>
    request(a, path(event) + "?today=" + today, "PATCH", data, status);

  await t.test("private events sort by date, timed starts then id, with no user or client-selected owner", async () => {
    const late = await create({ date: day(140), name: "  City Triathlon  " });
    assert.deepEqual(late, {
      id: late.id, name: "City Triathlon", date: day(140), sport: null, startTime: null, location: null,
      notes: null, planPromptHidden: false, createdAt: late.createdAt, updatedAt: late.updatedAt,
    });
    const untimed = await create({ date, name: "Free start" });
    const afternoon = await create({ date, startTime: "14:00", sport: "cycling", name: "Crit" });
    const first = await create({ date, startTime: "08:30", sport: "run", name: "Road race" });
    const second = await create({ date, startTime: "08:30", sport: "swimming", name: "Open water" });
    const expected = [first, second, afternoon, untimed, late];
    assert.deepEqual(await request(a, "events"), expected);
    assert.deepEqual(await request(b, "events?userId=" + (await request(a, "profile")).id), []);
    for (const method of ["PATCH", "DELETE"]) {
      const data = method === "PATCH" ? { name: "Changed" } : undefined;
      const foreign = await request(b, path(late), method, data, 404);
      assert.deepEqual(await request(a, "events/2147483647", method, data, 404), foreign);
    }
    assert.deepEqual(await request(a, "events"), expected);
    for (const event of expected) await del(a, path(event));
    assert.deepEqual(await request(a, "events"), []);
  });

  await t.test("event limits, optional fields, local day validation, date changes and past edits", async () => {
    const input = { name: "A".repeat(100), date, startTime: "23:59", location: "B".repeat(150), notes: "C".repeat(2000) };
    const created = await create(input);
    for (const [key, value] of Object.entries(input)) assert.equal(created[key], value);
    for (const invalid of [
      { name: " " }, { name: input.name + "X" }, { sport: "unknown" }, { date: day(-1) }, { date: "2027-02-29" },
      { startTime: "8:00" }, { startTime: "24:00" }, { startTime: "12:60" }, { startTime: "00:00:00" },
      { location: input.location + "X" }, { notes: input.notes + "X" }, { userId: 1 }, { date: null },
    ]) {
      await request(a, "events?today=" + date, "POST", { ...input, ...invalid }, 400);
      await patch(created, invalid, date, 400);
    }
    for (const bad of [{}, { name: "Race" }, { date }, { ...input, planPromptHidden: true }]) {
      await request(a, "events", "POST", bad, 400);
    }
    await request(a, "events?today=invalid", "GET", undefined, 400);
    await request(a, "events?today=invalid", "POST", input, 400);
    await patch(created, { planPromptHidden: "true" }, date, 400);
    await patch(created, {}, date, 400);
    await patch(created, { name: "Edited" }, "invalid", 400);
    assert.deepEqual(await request(a, "events"), [created]);
    for (const sport of workoutTypes) assert.equal((await patch(created, { sport })).sport, sport);
    const hidden = await patch(created, { planPromptHidden: true });
    assert.equal(hidden.planPromptHidden, true);
    assert.equal(hidden.createdAt, created.createdAt);
    assert.ok(hidden.updatedAt > created.updatedAt);
    assert.deepEqual(await request(a, "events?today=" + day(2)), [hidden]);
    const edited = await patch(created, {
      name: "  5K  ", date, startTime: "00:00", sport: null, location: null, notes: "  Finished  ",
    }, day(2));
    assert.deepEqual(edited, { ...hidden, name: "5K", startTime: "00:00", sport: null, notes: "Finished",
      location: null, updatedAt: edited.updatedAt });
    await patch(created, { date: day(1) }, day(2), 400);
    const moved = await patch(created, { date: day(2), planPromptHidden: true }, day(2));
    assert.deepEqual(moved, { ...edited, date: day(2), planPromptHidden: false, updatedAt: moved.updatedAt });
    await del(a, path(created));
  });

  await t.test("events stay out of plans, invitations, follower copies, workouts, totals, records and trends", async () => {
    const plan = await post(a, "plans", { name: "Club build", startDate: date, totalWeeks: 3 });
    const { token } = await invite(plan);
    const info = await preview(b, token);
    const reports = ["plans", ...addresses, month, "dashboard", "stats/runs", "stats/lifts",
      "prs/runs", "prs/lifts", "prs/performances", "goals", "results"];
    const snapshot = () => Promise.all(reports.map(url => request(a, url)));
    const before = await snapshot();
    const race = await create({ date, name: "Private trail race", sport: "run", location: "Private course" });
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await preview(b, token), info);
    const { copyPlanId } = await join(b, token, false);
    const copy = await request(b, "plans/" + copyPlanId);
    assert.doesNotMatch(JSON.stringify(copy), /Private trail race|Private course|planPromptHidden/);
    assert.deepEqual(await request(b, "events"), []);
    // The join itself changes the follower count. Compare against the new baseline.
    const joined = await snapshot();
    await patch(race, { name: "Revised race", date: day(12), startTime: "08:00" });
    assert.deepEqual(await snapshot(), joined);
    assert.deepEqual(await request(b, "plans/" + copyPlanId), copy);
    await del(a, path(race));
    assert.deepEqual(await snapshot(), joined);
    assert.deepEqual(await request(b, "plans/" + copyPlanId), copy);
    await del(b, "plans/" + copyPlanId + "/follow", { keepCopy: false });
    await del(a, "plans/" + plan.id);
  });
}
