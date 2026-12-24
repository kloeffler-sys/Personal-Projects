import assert from "node:assert/strict"
import test from "node:test"
import { activityRange, dashboardProgress, mondayOf } from "../src/lib/dashboard-activities.ts"
import { chartLabels, glanceStats, statHint } from "../src/lib/dashboard-settings.ts"
import { chartStats, coverageNote, hasReading, statValue, summaryText } from "../src/lib/glance-stats.ts"

const entry = (date, activityType, durationSeconds, durationMinutes = 1) =>
  ({ date, activityType, durationSeconds, durationMinutes })
const run = (date, distanceMiles, durationSeconds) => ({ date, distanceMiles, durationSeconds })
const lift = (date, totalTonnage, durationSeconds = null) => ({ date, totalTonnage, durationSeconds })
const empty = { sessions: 0, seconds: 0, results: 0, volume: 0, miles: 0, floors: 0, steps: 0, recorded: { miles: 0, floors: 0, steps: 0 } }

test("all dashboard activities have the expected summary priority and initial chart stat", () => {
  assert.deepEqual(Object.keys(glanceStats).sort(), Object.keys(chartLabels).sort())
  assert.deepEqual(glanceStats.running, { stats: ["miles", "seconds"], bars: "miles" })
  assert.deepEqual(glanceStats.strength, { stats: ["volume"], bars: "volume" })
  for (const type of ["cycling", "swimming", "rowing", "skiing", "hiking", "elliptical"]) {
    assert.deepEqual(glanceStats[type], { stats: ["miles", "seconds"], bars: "seconds" })
  }
  assert.deepEqual(glanceStats.stairmaster, { stats: ["floors", "steps", "seconds"], bars: "seconds" })
  for (const type of ["conditioning", "sports", "mobility", "sauna"]) {
    assert.deepEqual(glanceStats[type], { stats: ["seconds"], bars: "seconds" })
  }
  assert.equal(statHint("running"), "Distance + time")
  assert.equal(statHint("stairmaster"), "Floors + time")
  assert.equal(statHint("strength"), "Volume")
  assert.equal(statHint("sports"), "Time")
})

test("all fourteen charts show the past seven local dates with zeroes on rest days", () => {
  const today = "2026-12-16"
  const oldest = "2026-12-10"
  const earlier = "2026-12-09"
  const future = "2026-12-17"
  assert.deepEqual(activityRange(today), { dateFrom: oldest, dateTo: today })
  const sports = ["track", "cycling", "swimming", "rowing", "skiing", "hiking", "elliptical", "stairmaster", "conditioning", "sports", "mobility", "sauna"]
  const { byType, workouts } = dashboardProgress({
    runs: [run(earlier, 50, 15000), run(oldest, 3, 1440), run(today, 1, 510), run(future, 30, 14400)],
    lifts: [lift(earlier, 30000), lift(oldest, 1234), lift(today, 5600, 1801), lift(future, 13000)],
    activities: sports.flatMap(type => [
      entry(earlier, type, 1200), entry(oldest, type, 75), entry(today, type, null, 32), entry(future, type, 1800),
    ]),
  }, today)
  assert.equal(workouts, 28)
  assert.deepEqual(Object.keys(byType), ["strength", "running", ...sports])
  for (const [sport, summary] of Object.entries(byType)) {
    assert.equal(summary.total.sessions, 2)
    assert.deepEqual(summary.days.map(day => day.date), [
      "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16",
    ])
    const [first, last] = sport === "running" ? [1440, 510] : sport === "strength" ? [0, 1801] : [75, 1920]
    assert.deepEqual(summary.days.map(day => day.seconds), [first, 0, 0, 0, 0, 0, last])
    assert.equal(summary.total.seconds, first + last)
    for (const { date, ...totals } of summary.days.slice(1, -1)) assert.deepEqual(totals, empty, date)
  }
  assert.deepEqual(byType.running.days.map(day => day.miles), [3, 0, 0, 0, 0, 0, 1])
  assert.deepEqual(byType.strength.days.map(day => day.volume), [1234, 0, 0, 0, 0, 0, 5600])
  assert.deepEqual(summaryText("running", byType.running.total), { value: "4 mi", detail: "32:30 · 2 sessions" })
  assert.deepEqual(summaryText("strength", byType.strength.total), { value: "6,834 lbs", detail: "2 sessions" })
  assert.deepEqual(summaryText("sauna", byType.sauna.total), { value: "33:15", detail: "2 sessions" })
})

test("a GPS-tracked game counts as a workout without contributing run miles or strength tonnage", () => {
  const day = "2026-12-15"
  const game = { ...entry(day, "sports", 5400), sportType: "soccer", sportSession: "game", distanceMiles: 6 }
  const { workouts, byType, longestRun, avgPace } = dashboardProgress({
    runs: [run(day, 3, 1440)], lifts: [lift(day, 1240)], activities: [game],
  }, day)
  assert.equal(workouts, 3)
  assert.equal(byType.sports.total.seconds, 5400)
  assert.deepEqual(summaryText("sports", byType.sports.total), { value: "1:30:00", detail: "1 session" })
  assert.equal(byType.running.total.miles, 3)
  assert.equal(byType.strength.total.volume, 1240)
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
  assert.deepEqual(progress.byType.running.days.at(-1), {
    ...empty, date: day, miles: 8, seconds: 3810, sessions: 2, recorded: { ...empty.recorded, miles: 2 },
  })
  assert.deepEqual(progress.byType.strength.days.at(-1), { ...empty, date: day, volume: 350.75, sessions: 3 })
  assert.deepEqual(progress.byType.swimming.days.at(-1), { ...empty, date: day, seconds: 1997, sessions: 2 })
  assert.equal(progress.byType.running.days[0].date, "2026-12-26")
})

test("rides, swims and elliptical sessions add all time and only recorded miles without changing run stats", () => {
  const today = "2026-12-16"
  const types = ["cycling", "swimming", "elliptical"]
  const { byType, longestRun, avgPace } = dashboardProgress({
    runs: [run(today, 3, 1440)], lifts: [],
    activities: types.flatMap(type => [
      { ...entry("2026-12-09", type, 900), distanceMiles: 100 },
      { ...entry("2026-12-10", type, 1200), distanceMiles: 4.25 },
      { ...entry(today, type, 2890), distanceMiles: 12.4 },
      { ...entry(today, type, null, 44), distanceMiles: null },
      { ...entry("2026-12-17", type, 900), distanceMiles: 100 },
    ]),
  }, today)
  for (const type of types) {
    const { days, total } = byType[type]
    assert.deepEqual(total, { ...empty, sessions: 3, miles: 16.65, seconds: 6730, recorded: { ...empty.recorded, miles: 2 } })
    assert.deepEqual(days.at(-1), {
      ...empty, date: today, sessions: 2, miles: 12.4, seconds: 5530, recorded: { ...empty.recorded, miles: 1 },
    })
    assert.equal(coverageNote("miles", total), "Distance in 2 of 3 sessions")
    assert.equal(coverageNote("miles", days.at(-1)), "Distance in 1 of 2 sessions")
    assert.equal(coverageNote("miles", days[0]), undefined)
    assert.deepEqual(summaryText(type, total), { value: "16.65 mi", detail: "1:52:10 · 3 sessions" })
  }
  assert.equal(byType.running.total.miles, 3)
  assert.equal(longestRun, 3)
  assert.equal(avgPace, 8)
})

test("StairMaster combines same-day readings independently and never shows mileage on its card", () => {
  const today = "2026-12-16"
  const climb = (date, floorsClimbed, stepsClimbed) => ({
    ...entry(date, "stairmaster", null, 25), floorsClimbed, stepsClimbed, distanceMiles: 5,
  })
  const { byType, longestRun, avgPace } = dashboardProgress({
    runs: [], lifts: [], activities: [
      climb("2026-12-09", 100, 1600), climb("2026-12-10", 64, 1024),
      climb(today, 10, null), climb(today, null, 50), climb("2026-12-17", 100, 1600),
    ],
  }, today)
  const { total, days } = byType.stairmaster
  assert.deepEqual(total, {
    ...empty, sessions: 3, seconds: 4500, miles: 15, floors: 74, steps: 1074, recorded: { miles: 3, floors: 2, steps: 2 },
  })
  assert.deepEqual(days.at(-1), {
    ...empty, date: today, sessions: 2, seconds: 3000, miles: 10, floors: 10, steps: 50,
    recorded: { miles: 2, floors: 1, steps: 1 },
  })
  assert.deepEqual(chartStats("stairmaster", total), ["floors", "steps", "seconds"])
  assert.deepEqual(summaryText("stairmaster", total), { value: "74 floors", detail: "1,074 steps · 1:15:00 · 3 sessions" })
  assert.equal(coverageNote("floors", total), "Floors in 2 of 3 sessions")
  assert.equal(coverageNote("steps", total), "Steps in 2 of 3 sessions")
  assert.equal(byType.running.total.miles, 0)
  assert.equal(longestRun, null)
  assert.equal(avgPace, null)
})

test("StairMaster displays the available count or falls back to time if both are missing", () => {
  const today = "2026-12-16"
  const total = readings => dashboardProgress({
    runs: [], lifts: [], activities: [{ ...entry(today, "stairmaster", 1500), distanceMiles: 1.25, ...readings }],
  }, today).byType.stairmaster.total
  const floors = total({ floorsClimbed: 1 })
  const steps = total({ stepsClimbed: 1024 })
  assert.deepEqual(chartStats("stairmaster", floors), ["floors", "seconds"])
  assert.deepEqual(chartStats("stairmaster", steps), ["steps", "seconds"])
  assert.deepEqual(summaryText("stairmaster", floors), { value: "1 floor", detail: "25:00 · 1 session" })
  assert.deepEqual(summaryText("stairmaster", steps), { value: "1,024 steps", detail: "25:00 · 1 session" })
  const neither = total({})
  assert.deepEqual(summaryText("stairmaster", neither), { value: "25:00", detail: "1 session" })
  assert.deepEqual(chartStats("stairmaster", neither), ["floors", "seconds"])
  assert.equal(hasReading("floors", neither), false)
  assert.equal(statValue("floors", neither, "stairmaster"), "—")
  assert.equal(coverageNote("floors", neither), "No floors logged")
})

test("missing or zero distance shows time on the summary and an unavailable distance stat on the chart", () => {
  const today = "2026-12-16"
  const { byType } = dashboardProgress({
    runs: [], lifts: [], activities: [
      { ...entry(today, "cycling", 1499), distanceMiles: 0 },
      { ...entry(today, "swimming", 1499), distanceMiles: null },
      entry(today, "elliptical", 1499),
    ],
  }, today)
  for (const type of ["running", "cycling", "swimming", "elliptical"]) {
    const { total } = byType[type]
    const expected = type === "running" ? { value: "0:00", detail: "0 sessions" } : { value: "24:59", detail: "1 session" }
    assert.deepEqual(summaryText(type, total), expected)
    assert.deepEqual(chartStats(type, total), ["miles", "seconds"])
    assert.equal(hasReading("miles", total), false)
    assert.equal(statValue("miles", total, type), "—")
    assert.equal(coverageNote("miles", total), "No distance logged")
  }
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
    assert.deepEqual(summary.total, empty)
    for (const { date, ...totals } of summary.days) assert.deepEqual(totals, empty, date)
  }
})

test("the spring and fall clock changes keep seven distinct calendar dates", () => {
  for (const [first, sunday, monday] of [
    ["2026-03-03", "2026-03-08", "2026-03-09"],
    ["2026-03-31", "2026-04-05", "2026-04-06"],
    ["2026-09-22", "2026-09-27", "2026-09-28"],
    ["2026-10-27", "2026-11-01", "2026-11-02"],
  ]) {
    assert.deepEqual(activityRange(monday), { dateFrom: first, dateTo: monday })
    const { byType } = dashboardProgress({
      runs: [], lifts: [], activities: [entry(sunday, "stairmaster", 75), entry(monday, "elliptical", 150)],
    }, monday)
    assert.equal(new Set(byType.stairmaster.days.map(day => day.date)).size, 7)
    assert.deepEqual(byType.stairmaster.days.at(-2), { ...empty, date: sunday, seconds: 75, sessions: 1 })
    assert.deepEqual(byType.elliptical.days.at(-1), { ...empty, date: monday, seconds: 150, sessions: 1 })
  }
})

test("explicit week ranges still start on Mondays in long-term Progress", () => {
  assert.equal(mondayOf("2026-11-01"), "2026-10-26")
  assert.deepEqual(activityRange("2026-12-15", 26), { dateFrom: "2026-06-22", dateTo: "2026-12-15" })
  assert.deepEqual(activityRange("2027-01-03", 1), { dateFrom: "2026-12-28", dateTo: "2027-01-03" })
})
