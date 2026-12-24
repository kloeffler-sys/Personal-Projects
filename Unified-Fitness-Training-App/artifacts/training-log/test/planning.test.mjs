import assert from "node:assert/strict"
import test from "node:test"
import {
  addDays, allowedMetrics, defaultMetric, legacyFromTargets, outlineError, programmingWindow,
  programmingSchema, quickFill, sessionSchema, targetsFromLegacy, validDate, volumeTargetsSchema, weeksBetween, workoutTypes,
} from "../../../lib/planning/src/index.ts"

const session = { id: crypto.randomUUID(), sport: "run", title: "Run", date: "2026-03-08" }

test("only strength sessions keep optional positive 32-bit workout template IDs", () => {
  const strength = { ...session, sport: "strength", title: "Legs" }
  const legacy = { interval: "weeks", weeks: 1, sessions: [strength] }
  assert.deepEqual(programmingSchema.parse(legacy), legacy)
  for (const templateId of [1, 2147483647]) {
    assert.deepEqual(sessionSchema.parse({ ...strength, templateId }), { ...strength, templateId })
  }
  for (const templateId of [0, -1, 1.5, 2147483648, "1", null]) {
    assert.equal(sessionSchema.safeParse({ ...strength, templateId }).success, false)
  }
  for (const sport of workoutTypes.filter(s => s !== "strength")) {
    assert.deepEqual(sessionSchema.parse({ ...session, sport, templateId: 1 }), { ...session, sport })
  }
})

test("competition is optional for every sport and older schedules round trip unchanged", () => {
  const oldPlan = { interval: "weeks", weeks: 1, sessions: [session] }
  assert.deepEqual(programmingSchema.parse(oldPlan), oldPlan)
  for (const sport of ["run", "strength", "cycling", "swimming", "elliptical", "stairmaster", "sauna"]) {
    const event = { ...session, sport, competition: true }
    assert.deepEqual(sessionSchema.parse(event), event)
  }
  assert.equal(sessionSchema.safeParse({ ...session, competition: "false" }).success, false)
})

test("planned runs keep independent run and treadmill options with the logged incline limits", () => {
  for (const runType of ["Easy", "Tempo", "Interval", "Long Run", "Trail", "Other"]) {
    const run = { ...session, runType, treadmill: true, inclinePercent: 2.5 }
    assert.deepEqual(sessionSchema.parse(run), run)
    for (const sport of ["strength", "cycling", "swimming", "elliptical", "stairmaster", "sauna"]) {
      assert.deepEqual(sessionSchema.parse({ ...run, sport }), { ...session, sport })
    }
  }
  assert.equal(sessionSchema.safeParse({ ...session, runType: "Race" }).success, false)
  for (const treadmill of [false, undefined]) {
    assert.equal(sessionSchema.safeParse({ ...session, inclinePercent: 0, treadmill }).success, false)
  }
  for (const inclinePercent of [-1, 30.1, 1.23]) {
    assert.equal(sessionSchema.safeParse({ ...session, treadmill: true, inclinePercent }).success, false)
  }
  for (const inclinePercent of [0, 30]) {
    assert.ok(sessionSchema.safeParse({ ...session, treadmill: true, inclinePercent }).success)
  }
})

test("planned distance is positive, below 1000 miles and limited to hundredths on supported sports", () => {
  for (const sport of ["run", "cycling", "swimming", "elliptical", "stairmaster"]) {
    for (const distanceMiles of [0.01, 0.29, 5, 20.1, 999.99]) {
      assert.equal(sessionSchema.parse({ ...session, sport, distanceMiles }).distanceMiles, distanceMiles)
    }
    for (const distanceMiles of [0, -1, 0.001, 5.111, 1000, Infinity, NaN, "10"]) {
      assert.equal(sessionSchema.safeParse({ ...session, sport, distanceMiles }).success, false)
    }
  }
  for (const sport of ["strength", "sauna"]) {
    assert.equal(sessionSchema.safeParse({ ...session, sport, distanceMiles: 5 }).success, false)
  }
})

test("plan dates include both ends and count partial weeks without a DST shift", () => {
  for (const start of ["2026-03-07", "2026-10-31", "2028-02-28", "2026-12-31"]) {
    assert.equal(weeksBetween(start, start), 1)
    assert.equal(weeksBetween(start, addDays(start, 6)), 1)
    assert.equal(weeksBetween(start, addDays(start, 7)), 2)
    assert.equal(weeksBetween(start, addDays(start, 727)), 104)
    assert.equal(weeksBetween(start, addDays(start, -1)), 0)
  }
  assert.equal(validDate("2026-02-29"), false)
  assert.equal(weeksBetween("2028-02-29", "2028-03-06"), 1)
})

test("programming rolls from the later of today and the start, and ends by the target", () => {
  const make = (start, today, interval, weeks = 1, end = "2029-12-31") =>
    programmingWindow(start, end, today, { interval, weeks })
  const day = make("2027-01-01", "2026-12-29", "day")
  assert.equal(day.from, "2027-01-01")
  assert.equal(day.to, day.from)
  const month = make("2026-01-01", "2028-01-31", "month")
  assert.equal(month.from, "2028-01-31")
  assert.equal(month.to, "2028-02-29")
  assert.equal(month.contains("2028-01-30"), false)
  assert.equal(month.contains("2028-03-01"), false)
  assert.equal(make("2027-02-01", "2027-02-01", "month").to, "2027-02-28")
  assert.equal(make("2027-01-01", "2027-12-08", "month").to, "2028-01-07")
  for (const count of [1, 2, 3, 4]) {
    assert.equal(make("2027-01-01", "2027-02-01", "weeks", count).to, "2027-02-" + String(7 * count).padStart(2, "0"))
  }
  assert.equal(make("2027-01-01", "2027-01-01", "weeks", 4, "2027-01-09").to, "2027-01-09")
})

test("each week in an outline belongs to exactly one named phase", () => {
  const phase = (weekStart, weekEnd) => ({ weekStart, weekEnd, phaseName: "Build" })
  assert.equal(outlineError([phase(1, 3), phase(4, 6)], 6), null)
  for (const bad of [[], [phase(1, 5)], [phase(1, 7)], [phase(1, 2), phase(2, 6)],
    [phase(1, 2), phase(4, 6)], [{ ...phase(1, 6), phaseName: " " }]]) {
    assert.ok(outlineError(bad, 6))
  }
})

test("each sport has a default volume unit and rejects unsupported metrics", () => {
  const endurance = ["minutes", "miles", "sessions"]
  const allowed = {
    run: ["miles", "minutes", "sessions"], strength: ["sessions", "minutes"],
    cycling: endurance, swimming: endurance, elliptical: endurance, stairmaster: endurance,
    sauna: ["sessions", "minutes"],
  }
  for (const [sport, metrics] of Object.entries(allowed)) {
    assert.equal(defaultMetric(sport), metrics[0])
    assert.deepEqual(allowedMetrics(sport), metrics)
    for (const metric of [...endurance, "yards"]) {
      assert.equal(volumeTargetsSchema.safeParse([{ sport, metric, value: 0 }]).success, metrics.includes(metric))
    }
  }
})

test("weekly targets are optional and allow one finite value per sport", () => {
  const run = { sport: "run", metric: "miles", value: 0 }
  const bike = { sport: "cycling", metric: "minutes", value: 99999.9 }
  assert.deepEqual(volumeTargetsSchema.parse([]), [])
  assert.deepEqual(volumeTargetsSchema.parse([run, bike]), [run, bike])
  for (const invalid of [[run, run], [run, { ...run, metric: "minutes" }], [{ ...run, sport: "rowing" }],
    ...[-0.1, 100000, Infinity, NaN, null, "5"].map(value => [{ ...run, value }])]) {
    assert.equal(volumeTargetsSchema.safeParse(invalid).success, false)
  }
})

test("quick fill ramps through regular phases, with a separate taper and a stable single-phase start", () => {
  assert.deepEqual(quickFill(["Base", "Build", "Peak", "Taper"], 15, 30), [15, 22.5, 30, 18])
  assert.deepEqual(quickFill(["Base", " TaPER ", "Peak"], 3, 5), [3, 3, 5])
  assert.deepEqual(quickFill(["Base"], 12, 30), [12])
  assert.deepEqual(quickFill(["Taper"], 12, 30), [18])
  assert.deepEqual(quickFill([], 15, 30), [])
  assert.deepEqual(quickFill(["A", "B", "C", "D"], 10, 0), [10, 6.7, 3.3, 0])
})

test("legacy conversion keeps zeros, ignores speed and unrelated units, and rounds only compatibility fields", () => {
  const legacy = { weeklyMileageTarget: 0, weeklyStrengthSessions: 3 }
  const targets = targetsFromLegacy({ ...legacy, weeklySpeedSessions: 2 })
  assert.deepEqual(targets, [
    { sport: "run", metric: "miles", value: 0 }, { sport: "strength", metric: "sessions", value: 3 },
  ])
  assert.deepEqual(legacyFromTargets(targets), legacy)
  assert.deepEqual(targetsFromLegacy({ weeklyMileageTarget: null }), [])
  assert.deepEqual(legacyFromTargets([
    { sport: "run", metric: "minutes", value: 35 }, { sport: "strength", metric: "minutes", value: 60 },
    { sport: "cycling", metric: "miles", value: 30 },
  ]), { weeklyMileageTarget: null, weeklyStrengthSessions: null })
  const exact = [{ ...targets[0], value: 21.78 }, { ...targets[1], value: 2.5 }]
  assert.deepEqual(legacyFromTargets(exact), { weeklyMileageTarget: 21.8, weeklyStrengthSessions: 3 })
  assert.deepEqual(exact.map(t => t.value), [21.78, 2.5])
})
