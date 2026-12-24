import assert from "node:assert/strict"
import test from "node:test"
import { distanceToMiles, formatActivityDistance, milesToDistance } from "@workspace/planning"
import { logEntry, possibleMatch, reviewSessions, storedMiles } from "@workspace/devices"
import { activityRecords, swimPaceSeconds, weeklyStats } from "../src/lib/activity-stats.ts"
import { activityPayload, activityValues, convertDistance, swimUnit } from "../src/lib/edit-session.ts"
import { planComparison } from "../src/lib/plan-links.ts"
import { historyItems } from "../src/workout/history.ts"
import { draftSchema, finishIssue, finishPayload, startWorkout } from "../src/workout/model.ts"

const start = new Date(2026, 11, 12, 10).getTime()
const swim = startWorkout({ sport: "swimming" }, start)
const finish = (distance, distanceUnit) =>
  finishPayload({ ...swim, distance: String(distance), distanceUnit }, start + 380000).body

test("pool distances survive the timer, edit, repeat, history and plan comparison", () => {
  for (const [unit, amounts] of [["m", [50, 400, 1500]], ["yd", [500, 1650]]]) {
    for (const amount of amounts) {
      const label = amount.toLocaleString("en-US") + " " + unit
      const saved = finish(amount, unit)
      assert.equal(saved.distanceUnit, unit)
      assert.equal(saved.distanceMiles, Number((amount / (unit === "m" ? 1609.344 : 1760)).toFixed(5)))
      assert.equal(milesToDistance(saved.distanceMiles, unit), amount)
      const values = activityValues(saved)
      assert.equal(values.distance, amount)
      const edit = activityPayload("swimming", values)
      assert.equal(edit.distanceUnit, unit)
      assert.equal(edit.distanceMiles, saved.distanceMiles)
      const repeat = startWorkout({ activity: saved }, start)
      assert.equal(repeat.distance, "")
      assert.equal(repeat.distanceUnit, unit)
      assert.equal(repeat.lookupSwimUnit, undefined)
      assert.equal(repeat.reference, label + " · 00:06:20")
      assert.equal(historyItems([], [], [saved])[0].summary, label + " · 6:20")
      assert.equal(planComparison(undefined, saved, 0.25), "Planned 0.25 mi · Did " + label + " in 6:20")
    }
  }
})

test("switching swim units converts existing values, and requires whole pool distances", () => {
  assert.equal(convertDistance("400", "m", "mi"), "0.24855")
  assert.equal(convertDistance("0.24855", "mi", "m"), "400")
  assert.equal(convertDistance("400", "m", "yd"), "437")
  assert.equal(convertDistance("437", "yd", "m"), "400")
  assert.equal(convertDistance("500", "yd", "mi"), "0.28409")
  assert.equal(convertDistance("", "m", "yd"), "")
  for (const distanceUnit of ["m", "yd"]) {
    for (const distance of ["0", "-1", "1.1", "1e2"]) assert.ok(finishIssue({ ...swim, distanceUnit, distance }))
  }
  assert.equal(finish("0.24855", null).distanceMiles, 0.24855)
  assert.equal(activityPayload("cycling", activityValues(finish(400, "m"))).distanceUnit, undefined)
})

test("fresh swims use meters and a last swim in miles differs from no previous swim", () => {
  assert.equal(swim.distanceUnit, "m")
  assert.equal(swimUnit(), "m")
  assert.equal(swimUnit({ distanceUnit: "yd" }), "yd")
  assert.equal(swimUnit({ distanceUnit: null }), null)
  assert.equal(swimUnit({}), null)
  const { distanceUnit, lookupSwimUnit, ...old } = swim
  const restored = draftSchema.parse({ ...old, distance: "1.5" })
  assert.equal(restored.distanceUnit, null)
  assert.equal(restored.lookupSwimUnit, undefined)
  const saved = finishPayload(restored, start + 380000).body
  assert.equal(saved.distanceMiles, 1.5)
  assert.equal(saved.distanceUnit, null)
  assert.equal(startWorkout({ activity: saved }).distanceUnit, null)
  assert.equal(formatActivityDistance(1.5, "swimming"), "1.5 mi")
  assert.equal(formatActivityDistance(1.5, "cycling", null, undefined, "yd"), "1.5 mi")
})

test("swim pace follows the session unit while totals stay in miles", () => {
  const session = finish(400, "m")
  const yards = finish(500, "yd")
  for (const [swim, expected] of [[session, 95], [yards, 76], [finish(1, null), 22]]) {
    const { speed } = activityRecords([swim], "swimming", swim.date)
    assert.equal(swimPaceSeconds(speed.value, speed.distanceUnit), expected)
  }
  const stats = weeklyStats([session, yards], "swimming", 1, session.date)
  assert.equal(stats.distanceMiles, session.distanceMiles + yards.distanceMiles)
})

test("watch and file imports store meter swims at five decimal places and flag prior two-decimal imports", async () => {
  const session = { date: "2026-12-12", startTime: "2026-12-12T10:00:00Z", sport: "swimming",
    sportLabel: "Pool swim", durationSeconds: 380, distanceMeters: 400 }
  for (const provider of ["garmin", "coros"]) {
    for (const sourceId of [undefined, "swim-1"]) {
      const [row] = await reviewSessions(provider, [{ ...session, sourceId }], [])
      assert.equal(storedMiles(row), 0.24855)
      const { body } = logEntry(provider, row)
      assert.equal(body.distanceMiles, distanceToMiles(400, "m"))
      assert.equal(body.distanceUnit, "m")
      const logged = { date: row.date, sport: row.sport, durationSeconds: row.durationSeconds }
      for (const miles of [0.25, 0.24855]) assert.ok(possibleMatch(row, [{ ...logged, distanceMiles: miles }]))
      assert.ok(!possibleMatch(row, [{ ...logged, distanceMiles: 0.249 }]))
    }
  }
})
