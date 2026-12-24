import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { distanceToMiles } from "@workspace/planning";

export async function testImportedSwims(t, { query, me, log, date, save }) {
  await t.test("automatic and on-demand watch saves retain all five swim decimals and the meter unit", async () => {
    for (const [day, provider, manual] of [[25, "garmin", false], [26, "coros", true]]) {
      const session = log(day, { sport: "swimming", sportLabel: "Pool swim", distanceMeters: 400 });
      assert.equal(await save(session, provider, me, manual), "imported");
      const [swim] = await query("SELECT * FROM training_activities WHERE user_id=$1 AND date=$2", me, date(day));
      assert.equal(swim.distance_unit, "m");
      assert.equal(Number(swim.distance_miles), 0.24855);
    }
  });
}

export async function testSwimUnits(t, { request, post, create, patch, recent, onCalendar, date, b }) {
  await t.test("pool distances and units round-trip through the log, calendar and recent activity", async () => {
    for (const [unit, amounts] of [["m", [50, 400, 1500]], ["yd", [500, 1650]]]) {
      for (const amount of amounts) {
        const distanceMiles = distanceToMiles(amount, unit);
        const row = await create("swimming", { distanceUnit: unit, distanceMiles });
        const saved = await request(b, "training-activities/" + row.id);
        for (const item of [row, saved, await onCalendar(row.id)]) {
          assert.equal(item.distanceUnit, unit);
          assert.equal(item.distanceMiles, distanceMiles);
        }
        assert.equal((await recent(row.id)).summary, "Swim · " + amount.toLocaleString("en-US") + " " + unit);
      }
    }
  });
  await t.test("activity edits apply the unit to the merged sport and clear it when leaving Swim", async () => {
    const row = await create("swimming", { distanceMiles: 1 });
    assert.equal(row.distanceUnit, null);
    for (const distanceUnit of ["mi", "km", ""]) {
      await request(b, "training-activities", "POST", { date, activityType: "swimming", durationMinutes: 6, distanceUnit }, 400);
      await patch(row, { distanceUnit }, 400);
    }
    const meters = await patch(row, { distanceUnit: "m" });
    const retained = await patch(meters, { notes: "Drills" });
    assert.equal(retained.distanceUnit, "m");
    const miles = await patch(retained, { distanceUnit: null });
    assert.equal(miles.distanceUnit, null);
    const yards = await patch(miles, { distanceUnit: "yd" });
    assert.equal(yards.distanceUnit, "yd");
    const bike = await patch(yards, { activityType: "cycling" });
    assert.equal(bike.distanceUnit, null);
    assert.equal((await patch(bike, { distanceUnit: "yd" })).distanceUnit, null);
    assert.equal((await create("rowing", { distanceUnit: "m" })).distanceUnit, null);
  });
  await t.test("a swim's plan comparison can show actual meters beside planned miles", async () => {
    const session = { id: randomUUID(), title: "Pool", sport: "swimming", date, distanceMiles: 0.25 };
    const { id } = await post(b, "plans", {
      name: "Swimming", startDate: date, totalWeeks: 1,
      phases: [{ phaseName: "Base", weekStart: 1, weekEnd: 1 }],
      programming: { interval: "day", weeks: 1, sessions: [session] },
    });
    const path = "plans/" + id;
    const swim = await create("swimming", { distanceMiles: 0.24855, distanceUnit: "m" });
    await request(b, path + "/sessions/" + session.id + "/link", "PUT", { kind: "activity", workoutId: swim.id }, 204);
    const [linked] = (await request(b, path)).programming.sessions;
    assert.equal(linked.distanceMiles, 0.25);
    assert.equal(linked.workout.distanceUnit, "m");
    assert.equal(linked.workout.distanceMiles, 0.24855);
    await request(b, path, "DELETE", undefined, 204);
  });
}
