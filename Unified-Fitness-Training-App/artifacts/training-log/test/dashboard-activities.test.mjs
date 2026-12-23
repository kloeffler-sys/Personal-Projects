import assert from "node:assert/strict"
import test from "node:test"
import { activityRange, dashboardProgress, mondayOf } from "../src/lib/dashboard-activities.ts"

const entry = (date, activityType, durationSeconds, durationMinutes = 1) =>
  ({ date, activityType, durationSeconds, durationMinutes })
const run = (date, distanceMiles, durationSeconds) => ({ date, distanceMiles, durationSeconds })
const lift = (date, totalTonnage) => ({ date, totalTonnage })

test("all eight charts show the past seven local dates with zeroes on rest days", () => {
  const today = "2026-12-16"
  const oldest = "2026-12-10"
  const earlier = "2026-12-09"
  const future = "2026-12-17"
  assert.deepEqual(activityRange(today), { dateFrom: oldest, dateTo: today })
  const sports = ["cycling", "swimming", "elliptical", "stairmaster", "sports", "sauna"]
  const { byType, workouts } = dashboardProgress({
    runs: [run(earlier, 50, 15000), run(oldest, 3, 1440), run(today, 1, 510), run(future, 30, 14400)],
    lifts: [lift(earlier, 30000), lift(oldest, 1234), lift(today, 5600), lift(future, 13000)],
    activities: sports.flatMap(type => [
      entry(earlier, type, 1200), entry(oldest, type, 75), entry(today, type, null, 32), entry(future, type, 1800),
    ]),
  }, today)
  assert.equal(workouts, 16)
  assert.deepEqual(Object.keys(byType), ["running", "strength", ...sports])
  for (const [sport, summary] of Object.entries(byType)) {
    assert.equal(summary.sessions, 2)
    assert.deepEqual(summary.days.map(day => day.date), [
      "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16",
    ])
    const [first, last] = sport === "running" ? [3, 1] : sport === "strength" ? [1234, 5600] : [75, 1920]
    assert.deepEqual(summary.days.map(day => day.value), [first, 0, 0, 0, 0, 0, last])
    assert.equal(summary.total, first + last)
  }
})

test("a GPS-tracked game counts as a workout without contributing run miles or strength tonnage", () => {
  const day = "2026-12-15"
  const game = { ...entry(day, "sports", 5400), sportType: "soccer", sportSession: "game", distanceMiles: 6 }
  const { workouts, byType, longestRun, avgPace } = dashboardProgress({
    runs: [run(day, 3, 1440)], lifts: [lift(day, 1240)], activities: [game],
  }, day)
  assert.equal(workouts, 3)
  assert.equal(byType.sports.total, 5400)
  assert.equal(byType.running.total, 3)
  assert.equal(byType.strength.total, 1240)
  assert.equal(longestRun, 3)
  assert.equal(avgPace, 8)
})

test("same-day sessions add to the daily bars without combining individual longest runs", () => {
  const day = "2027-01-01"
  const progress = dashboardProgress({
    runs: [run(day, 3, 1260), run(day, 5, 2550), run("2026-12-30", 6, 2910), run("2026-12-24", 22, 10200)],
    lifts: [lift(day, 100.5), lift(day, 250.25), lift(day, 0)],
    activities: [entry(day, "swimming", 77), entry(day, "swimming", null, 32)],
  }, day)
  assert.equal(progress.workouts, 8)
  assert.equal(progress.longestRun, 6)
  assert.equal(progress.avgPace, 8)
  assert.deepEqual(progress.byType.running.days.at(-1), { date: day, value: 8, sessions: 2 })
  assert.deepEqual(progress.byType.strength.days.at(-1), { date: day, value: 350.75, sessions: 3 })
  assert.deepEqual(progress.byType.swimming.days.at(-1), { date: day, value: 1997, sessions: 2 })
  assert.equal(progress.byType.running.days[0].date, "2026-12-26")
})

test("a rest week never shows old workouts, pace, a longest run or planned mileage", () => {
  const progress = dashboardProgress({
    runs: [run("2026-12-06", 8, 3600)],
    lifts: [], activities: [],
  }, "2026-12-16")
  assert.equal(progress.avgPace, null)
  assert.equal(progress.longestRun, null)
  assert.equal(progress.workouts, 0)
  for (const summary of Object.values(progress.byType)) {
    assert.equal(summary.days.length, 7)
    assert.ok(summary.days.every(day => day.value === 0 && day.sessions === 0))
  }
})

test("the spring and fall clock changes keep seven distinct calendar dates", () => {
  for (const [first, sunday, monday] of [
    ["2026-03-03", "2026-03-08", "2026-03-09"],
    ["2026-10-27", "2026-11-01", "2026-11-02"],
  ]) {
    assert.deepEqual(activityRange(monday), { dateFrom: first, dateTo: monday })
    const { byType } = dashboardProgress({
      runs: [], lifts: [], activities: [entry(sunday, "stairmaster", 75), entry(monday, "elliptical", 150)],
    }, monday)
    assert.equal(new Set(byType.stairmaster.days.map(day => day.date)).size, 7)
    assert.deepEqual(byType.stairmaster.days.at(-2), { date: sunday, value: 75, sessions: 1 })
    assert.deepEqual(byType.elliptical.days.at(-1), { date: monday, value: 150, sessions: 1 })
  }
})

test("explicit week ranges still start on Mondays in long-term Progress", () => {
  assert.equal(mondayOf("2026-11-01"), "2026-10-26")
  assert.deepEqual(activityRange("2026-12-15", 26), { dateFrom: "2026-06-22", dateTo: "2026-12-15" })
  assert.deepEqual(activityRange("2027-01-03", 1), { dateFrom: "2026-12-28", dateTo: "2027-01-03" })
})
