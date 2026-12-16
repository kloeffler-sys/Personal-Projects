import assert from "node:assert/strict"
import test from "node:test"
import {
  activePlanForSport, chartMetrics, loggedWeeks, planWeekForChartWeek, volumeSeries, weeklyTarget,
} from "../src/lib/plan-volume.ts"

const goal = (sport, metric, value) => ({ sport, metric, value })
const phase = (weekStart, weekEnd, ...volumeTargets) => ({ weekStart, weekEnd, volumeTargets })
const plan = {
  startDate: "2026-03-04", targetDate: "2026-03-31", totalWeeks: 4, focusAreas: ["Power"],
  updatedAt: "2026-03-05T12:00:00Z",
  phases: [
    phase(1, 2, goal("run", "miles", 15), goal("cycling", "minutes", 45)),
    phase(3, 4, goal("run", "minutes", 120), goal("strength", "sessions", 0)),
  ],
}

test("Monday, Wednesday and Sunday starts use the week covering most calendar days across DST", () => {
  for (const [start, weeks] of [
    ["2026-03-02", [1, 2, 3]], ["2026-03-04", [1, 2, 3]], ["2026-03-08", [0, 1, 2]],
  ]) {
    assert.deepEqual(["2026-03-02", "2026-03-09", "2026-03-16"].map(day => planWeekForChartWeek(start, day)), weeks)
  }
  assert.equal(planWeekForChartWeek("2026-04-01", "2026-04-06"), 2)
  assert.equal(planWeekForChartWeek("2026-10-28", "2026-11-02"), 2)
})

test("phase transitions select a matching metric and preserve explicit zero and cleared targets", () => {
  assert.equal(weeklyTarget(plan, "run", "2026-02-23"), null)
  assert.deepEqual(weeklyTarget(plan, "run", "2026-03-02"), { metric: "miles", value: 15 })
  assert.deepEqual(weeklyTarget(plan, "run", "2026-03-09"), { metric: "miles", value: 15 })
  assert.deepEqual(weeklyTarget(plan, "run", "2026-03-16"), { metric: "minutes", value: 120 })
  assert.deepEqual(weeklyTarget(plan, "strength", "2026-03-16"), { metric: "sessions", value: 0 })
  assert.equal(weeklyTarget(plan, "cycling", "2026-03-16"), null)
  assert.equal(weeklyTarget(plan, "run", "2026-04-06"), null)
  const legacy = { ...plan, phases: [{ weekStart: 1, weekEnd: 4, weeklyMileageTarget: 12, weeklyStrengthSessions: 3 }] }
  assert.deepEqual(weeklyTarget(legacy, "run", "2026-03-02"), { metric: "miles", value: 12 })
  assert.deepEqual(weeklyTarget(legacy, "strength", "2026-03-02"), { metric: "sessions", value: 3 })
  legacy.phases[0].volumeTargets = []
  assert.equal(weeklyTarget(legacy, "run", "2026-03-02"), null)
})

test("most recently updated active plan wins regardless of focus, ignoring wrong sports and dates", () => {
  const recent = { ...plan, updatedAt: "2026-03-08T12:00:00Z" }
  const ended = { ...recent, targetDate: "2026-03-09" }
  const future = { ...recent, startDate: "2026-03-11" }
  const otherSport = { ...recent, phases: [phase(1, 4, goal("sauna", "sessions", 1))] }
  const plans = [ended, future, otherSport, plan, recent]
  assert.equal(activePlanForSport(plans, "run", "2026-03-10"), recent)
  assert.equal(activePlanForSport(plans, "cycling", "2026-03-10"), recent)
  assert.equal(activePlanForSport(plans, "strength", "2026-03-10"), recent)
  assert.equal(activePlanForSport(plans, "swimming", "2026-03-10"), null)
  assert.equal(activePlanForSport([plan], "run", plan.targetDate), plan)
  assert.equal(activePlanForSport([{ ...plan, targetDate: null }], "run", "2026-04-01"), null)
})

test("mixed metrics keep separate series with gaps, future actuals stay empty and lookahead is bounded", () => {
  const today = "2026-03-10"
  const actual = [
    { week: "2026-03-02", miles: 11, minutes: 60 },
    { week: "2026-03-09", miles: 4, minutes: 23 },
  ]
  assert.deepEqual(chartMetrics(plan, "run", "2026-03-18"), ["minutes", "miles"])
  assert.deepEqual(chartMetrics(null, "sauna", today), ["sessions"])
  const miles = volumeSeries(actual, plan, "run", "miles", today, false)
  assert.deepEqual(miles.map(row => [row.actual, row.target]), [[11, 15], [4, 15]])
  const minutes = volumeSeries(actual, plan, "run", "minutes", today, true)
  assert.deepEqual(minutes.map(row => [row.actual, row.target]),
    [[60, null], [23, null], [null, 120], [null, 120], [null, null]])
  assert.equal(minutes.at(-1).week, "2026-03-30")
  const long = { ...plan, totalWeeks: 30, targetDate: null, phases: [phase(1, 30, goal("run", "miles", 10))] }
  assert.equal(volumeSeries(actual, long, "run", "miles", today, true).length, actual.length + 12)
  assert.equal(volumeSeries(actual, null, "run", "miles", today, true).length, actual.length)
})

test("run and strength logs count each session, sum exact durations and omit future dates", () => {
  const totals = loggedWeeks([
    { date: "2026-03-08", durationSeconds: 35 }, { date: "2026-03-08", durationSeconds: 31 },
    { date: "2026-03-09", durationSeconds: null }, { date: "2026-03-10", durationSeconds: 3600 },
  ], "2026-03-09")
  assert.deepEqual([...totals], [
    ["2026-03-02", { seconds: 66, sessions: 2 }], ["2026-03-09", { seconds: 0, sessions: 1 }],
  ])
})
