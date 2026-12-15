import assert from "node:assert/strict"
import test from "node:test"
import { activityRecords, swimPaceSeconds, weeklyStats } from "../src/lib/activity-stats.ts"
import { activityRange } from "../src/lib/dashboard-activities.ts"

const entry = (activityType, date, durationSeconds, distanceMiles, durationMinutes = 1) =>
  ({ activityType, date, durationSeconds, distanceMiles, durationMinutes })

test("weekly trends respect the selected sport, local Mondays, timeframe, and sub-minute sessions", () => {
  const today = "2026-11-02"
  const data = [
    entry("cycling", "2026-10-11", 3000, 9),
    entry("cycling", "2026-10-12", null, null, 21),
    entry("swimming", "2026-10-15", 2400, 1),
    entry("cycling", "2026-11-01", 26, 0.1),
    entry("cycling", today, 65, 0.25),
    entry("cycling", today, 8, 0),
    entry("cycling", "2026-11-03", 4800, 14),
  ]
  assert.deepEqual(activityRange(today, 4), { dateFrom: "2026-10-12", dateTo: today })
  assert.deepEqual(weeklyStats(data, "cycling", 4, today), {
    weeks: [
      { week: "2026-10-12", seconds: 1260, sessions: 1 },
      { week: "2026-10-19", seconds: 0, sessions: 0 },
      { week: "2026-10-26", seconds: 26, sessions: 1 },
      { week: "2026-11-02", seconds: 73, sessions: 2 },
    ],
    totalSeconds: 1359, sessionCount: 4, distanceMiles: 0.35, distanceCount: 2,
  })
  assert.equal(weeklyStats(data, "cycling", 52, today).sessionCount, 5)
})

test("all-time records use the first achievement, distinct efforts for each metric, and completed dates", () => {
  const data = [
    entry("swimming", "2026-08-01", 3600, 1),
    entry("swimming", "2026-07-31", 3600, 1.5),
    entry("swimming", "2026-04-01", null, 0.5, 10),
    entry("swimming", "2021-12-31", 5400),
    entry("swimming", "2027-01-01", 7200, 12),
    entry("cycling", "2026-08-02", 7200, 40),
  ]
  const result = activityRecords(data, "swimming", "2026-12-15")
  assert.deepEqual(result.duration, { date: "2021-12-31", value: 5400 })
  assert.deepEqual(result.distance, { date: "2026-07-31", value: 1.5 })
  assert.deepEqual(result.speed, { date: "2026-04-01", value: 3 })
  assert.equal(swimPaceSeconds(result.speed.value), 68)
  assert.equal(result.sessionCount, 4)
  assert.equal(activityRecords(data, "swimming", "2026-08-01").latestDate, "2026-08-01")
  const tie = activityRecords(data.slice(0, 2), "swimming", "2026-08-01")
  assert.deepEqual(tie.duration, { date: "2026-07-31", value: 3600 })
})

test("time-only sessions work without inventing distance or speed records", () => {
  for (const sport of ["stairmaster", "elliptical"]) {
    const records = activityRecords([entry(sport, "2026-01-02", 35, 0)], sport, "2026-01-02")
    assert.deepEqual(records.duration, { date: "2026-01-02", value: 35 })
    assert.equal(records.distance, null)
    assert.equal(records.speed, null)
    assert.equal(activityRecords([], sport).sessionCount, 0)
  }
})

test("sauna shows session history without duration, distance, or speed records", () => {
  const data = [
    entry("sauna", "2026-01-05", 700, 1),
    entry("sauna", "2026-01-03", null, null, 12),
    entry("sauna", "2025-12-30", 120),
  ]
  assert.deepEqual(activityRecords(data, "sauna", "2026-01-05"), {
    sessionCount: 3, saunaWeeks: 2, latestDate: "2026-01-05", duration: null, distance: null, speed: null,
  })
})
