import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { addDays } from "../../../lib/planning/src/index.ts";
import { localDateInput } from "../../training-log/src/lib/training.ts";

// Uses the authenticated client and disposable database from active-workouts.
export async function testRestDays(t, client) {
  async function remove(plan) {
    assert.equal((await client("plans/" + plan.id, { method: "DELETE" })).status, 204);
  }
  const start = "2096-01-30";
  const tomorrow = addDays(start, 1);
  const later = addDays(start, 9);
  const base = {
    name: "Rest days", startDate: start, totalWeeks: 2,
    phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 2 }],
  };
  const schedule = (restDays, interval = "weeks", sessions = []) => ({ interval, weeks: 2, sessions, restDays });
  const session = date => ({ id: randomUUID(), date, sport: "cycling", title: "Easy ride" });
  const get = async plan => (await client("plans/" + plan.id)).json();
  async function save(plan, programming, status = plan ? 200 : 201, changes = {}) {
    const method = plan ? "PUT" : "POST";
    const response = await client(plan ? "plans/" + plan.id : "plans", {
      method, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...base, programming, updatedAt: plan?.updatedAt, ...changes }),
    });
    const result = await response.json();
    assert.equal(response.status, status, method + " plans: " + (result.error ?? "unexpected success"));
    return result;
  }

  await t.test("a plan with only rest days sorts marks and rejects duplicates, invalid dates and out-of-window additions", async () => {
    const plan = await save(null, schedule([later, start, tomorrow]));
    assert.deepEqual(plan.programming.restDays, [start, tomorrow, later]);
    assert.deepEqual(plan.programming.sessions, []);
    assert.deepEqual((await get(plan)).programming, plan.programming);
    await save(null, schedule([start]), 400, { startDate: null });
    for (const days of [[start, start], ["2096-02-31"], [addDays(start, -1)], [addDays(start, 14)]]) {
      await save(null, schedule(days), 400);
    }
    await save(null, schedule([tomorrow], "day"), 400);
    await save(plan, schedule([start, tomorrow, later, addDays(start, 2)], "day"), 400);
    await save(plan, schedule([], "day"), 400);
    await save(plan, schedule([start, tomorrow], "day"), 400);
    assert.deepEqual((await get(plan)).programming, plan.programming);
    const narrowed = await save(plan, schedule([later, tomorrow], "day"));
    assert.deepEqual(narrowed.programming.restDays, [tomorrow, later]);
    const cleared = await save(narrowed, schedule([]));
    assert.deepEqual(cleared.programming.restDays, []);
    await remove(cleared);
  });

  await t.test("sessions take precedence over rest marks even when a client omits restDays", async () => {
    const ride = session(start);
    const plan = await save(null, schedule([tomorrow, start, later], "weeks", [ride]));
    assert.deepEqual(plan.programming.restDays, [tomorrow, later]);
    const moved = await save(plan, schedule(undefined, "weeks", [{ ...ride, date: tomorrow }]));
    assert.deepEqual(moved.programming.restDays, [later]);
    const removed = await save(moved, schedule(undefined));
    assert.deepEqual(removed.programming.restDays, [later]);
    const scheduled = await save(removed, schedule([later], "weeks", [session(later)]));
    assert.deepEqual(scheduled.programming.restDays, []);
    await remove(scheduled);
  });

  await t.test("old plans keep restDays absent and old clients retain saved marks inside the plan dates", async () => {
    const legacy = await save(null, schedule(undefined));
    assert.ok(!Object.hasOwn(legacy.programming, "restDays"));
    const reopened = await save(legacy, schedule(undefined));
    assert.deepEqual(reopened.programming, legacy.programming);
    const marked = await save(reopened, schedule([start, later]));
    const oldClient = await save(marked, schedule(undefined, "day"));
    assert.deepEqual(oldClient.programming.restDays, [start, later]);
    const untouched = await save(oldClient, undefined);
    assert.deepEqual(untouched.programming.restDays, [start, later]);
    const shorter = { targetDate: addDays(start, 6), phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 1 }] };
    await save(untouched, schedule([start, later]), 400, shorter);
    const shortened = await save(untouched, schedule(undefined), 200, shorter);
    assert.deepEqual(shortened.programming.restDays, [start]);
    await remove(shortened);
  });

  await t.test("past rest days survive later saves and cannot be added or removed retroactively", async t => {
    const today = localDateInput();
    const dayTwo = addDays(today, 1);
    const dayThree = addDays(today, 2);
    const dates = { startDate: today };
    t.mock.timers.enable({ apis: ["Date"], now: new Date(today + "T12:00:00") });
    const plan = await save(null, schedule([today]), 201, dates);
    t.mock.timers.setTime(new Date(dayThree + "T12:00:00").getTime());
    await save(plan, schedule([]), 400, dates);
    await save(plan, schedule([today, dayTwo]), 400, dates);
    const updated = await save(plan, schedule([today, dayThree], "day"), 200, dates);
    assert.deepEqual(updated.programming.restDays, [today, dayThree]);
    const legacy = await save(updated, schedule(undefined, "day", [session(dayThree)]), 200, dates);
    assert.deepEqual((await get(legacy)).programming.restDays, [today]);
  });
}
