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
      id: late.id, result: null, name: "City Triathlon", date: day(140), sport: null, startTime: null, location: null,
      distanceMeters: null, distanceUnit: null, goalTimeSeconds: null, goal: null,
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

  await t.test("each event activity accepts only its own distance and goal time fields", async () => {
    for (const sport of [null, ...workoutTypes]) {
      const distance = ["run", "cycling", "swimming", "rowing", "skiing", "hiking"].includes(sport);
      const timed = distance || sport === null || sport === "conditioning";
      const input = { date, name: "Competition", sport, goal: "  Finish strong  " };
      const length = { distanceMeters: 15000, distanceUnit: "km" };
      const event = await create({ ...input, ...(distance && length), ...(timed && { goalTimeSeconds: 4500 }) });
      assert.equal(event.goal, "Finish strong");
      assert.equal(event.goalTimeSeconds, timed ? 4500 : null);
      assert.equal(event.distanceMeters, distance ? 15000 : null);
      assert.equal(event.distanceUnit, distance ? "km" : null);
      const reject = async data => {
        await request(a, "events", "POST", { ...input, ...data }, 400);
        await patch(event, data, date, 400);
      };
      if (!distance) await reject(length);
      if (!timed) await reject({ goalTimeSeconds: 123 });
      await del(a, path(event));
    }
  });

  await t.test("event goals validate pairs, precision, limits and the full event after partial changes", async () => {
    const input = { name: "Race", sport: "run", date };
    const race = await create(input);
    for (const bad of [
      { distanceMeters: 5000 }, { distanceUnit: "m" }, { distanceMeters: 5000, distanceUnit: "ft" },
      ...[0, -1, 0.001, 1.234, 100000000, "10"].map(distanceMeters => ({ distanceMeters, distanceUnit: "mi" })),
      ...[0, -1, 1.5, 360000, "60"].map(goalTimeSeconds => ({ goalTimeSeconds })),
      { goal: "G".repeat(101) }, { goal: 1 },
    ]) {
      await request(a, "events", "POST", { ...input, ...bad }, 400);
      await patch(race, bad, date, 400);
    }
    assert.deepEqual(await request(a, "events"), [race]);
    const goal = "G".repeat(100);
    let saved = await patch(race, {
      distanceMeters: 99999999.99, distanceUnit: "mi", goalTimeSeconds: 359999, goal: " " + goal + " ",
    });
    assert.equal(saved.goal, goal);
    assert.equal(saved.distanceMeters, 99999999.99);
    assert.equal(saved.goalTimeSeconds, 359999);
    async function change(data, expected = data) {
      // The date is now in the past. Updating a goal must not move the event.
      const next = await patch(race, data, day(1));
      assert.deepEqual(next, { ...saved, ...expected, updatedAt: next.updatedAt });
      saved = next;
    }
    await change({ goal: "Even splits" });
    await change({ distanceMeters: 0.01 });
    await change({ distanceUnit: "m" });
    await change({ goalTimeSeconds: 1 });
    await patch(race, { distanceUnit: null }, date, 400);
    await patch(race, { distanceMeters: null }, date, 400);
    await change({ sport: "swimming" });
    await change({ distanceMeters: 365.76, distanceUnit: "yd" });
    await change({ distanceMeters: null, distanceUnit: null });
    await change({ goalTimeSeconds: null });
    await change({ goal: null });
    await change({ distanceMeters: 400, distanceUnit: "m", goalTimeSeconds: 330, goal: "Personal best" });
    await change({ sport: "conditioning" }, { sport: "conditioning", distanceMeters: null, distanceUnit: null });
    await change({ sport: "strength" }, { sport: "strength", goalTimeSeconds: null });
    await change({ goal: "   " }, { goal: null });
    await del(a, path(race));
  });

  await t.test("events stay out of plans, invitations, follower copies, workouts, totals, records and trends", async () => {
    const plan = await post(a, "plans", { name: "Club build", startDate: date, totalWeeks: 3 });
    const { token } = await invite(plan);
    const info = await preview(b, token);
    const reports = ["plans", ...addresses, month, "dashboard", "stats/runs", "stats/lifts",
      "prs/runs", "prs/lifts", "prs/performances", "goals", "results"];
    const snapshot = () => Promise.all(reports.map(url => request(a, url)));
    const before = await snapshot();
    const race = await create({ date, name: "Private trail race", sport: "run", location: "Private course",
      notes: "Private instructions", goal: "Private target", distanceMeters: 13911, distanceUnit: "km", goalTimeSeconds: 6839 });
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(await preview(b, token), info);
    const { copyPlanId } = await join(b, token, false);
    const copy = await request(b, "plans/" + copyPlanId);
    assert.doesNotMatch(JSON.stringify(copy), /Private trail race|Private course|planPromptHidden/);
    assert.doesNotMatch(JSON.stringify(copy), /Private instructions|Private target|13911|6839|distanceMeters|goalTimeSeconds/);
    assert.deepEqual(await request(b, "events"), []);
    // The join itself changes the follower count. Compare against the new baseline.
    const joined = await snapshot();
    await patch(race, { name: "Revised race", date: day(12), startTime: "08:00", goal: "Revised goal", goalTimeSeconds: 6000 });
    assert.deepEqual(await snapshot(), joined);
    assert.deepEqual(await request(b, "plans/" + copyPlanId), copy);
    await del(a, path(race));
    assert.deepEqual(await snapshot(), joined);
    assert.deepEqual(await request(b, "plans/" + copyPlanId), copy);
    await del(b, "plans/" + copyPlanId + "/follow", { keepCopy: false });
    await del(a, "plans/" + plan.id);
  });
}
