import assert from "node:assert/strict"
import test from "node:test"
import { metersToMiles } from "@workspace/planning"
import { activityPeriod, activityRecords, recordSports, swimPaceSeconds, weeklyStats } from "../src/lib/activity-stats.ts"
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
      { week: "2026-10-12", seconds: 1260, sessions: 1, distanceMiles: 0 },
      { week: "2026-10-19", seconds: 0, sessions: 0, distanceMiles: 0 },
      { week: "2026-10-26", seconds: 26, sessions: 1, distanceMiles: 0.1 },
      { week: "2026-11-02", seconds: 73, sessions: 2, distanceMiles: 0.25 },
    ],
    weeksLogged: 3, totalSeconds: 1359, sessionCount: 4, distanceMiles: 0.35, distanceCount: 2,
    floors: 0, floorCount: 0, steps: 0, stepCount: 0, bySport: [],
  })
  assert.equal(weeklyStats(data, "cycling", 52, today).sessionCount, 5)
})

test("All time uses the earliest matching workout and counts sessions before the graph limit", () => {
  const today = "2026-12-24"
  const data = [
    entry("sauna", "2010-01-01", 300),
    { ...entry("sports", today, 5400, 4), sportType: "soccer" },
    { ...entry("sports", "2019-02-01", 3000, 2), sportType: "soccer" },
    { ...entry("sports", "2019-01-31", 4500, 5), sportType: "rugby" },
    { ...entry("sports", "2026-12-25", 7200, 3), sportType: "rugby" },
    entry("cycling", "2025-06-01", 3600, 16),
  ]
  const frame = activityPeriod(data, "sports", "all", today)
  assert.deepEqual(frame.request, { dateTo: today })
  assert.equal(frame.weeks, 260)
  assert.equal(frame.truncated, true)
  const stats = weeklyStats(data, "sports", frame.weeks, today, frame.allTime)
  assert.equal(stats.sessionCount, 3)
  assert.equal(stats.weeksLogged, 2)
  assert.equal(stats.totalSeconds, 12900)
  assert.equal(stats.distanceMiles, 11)
  assert.equal(stats.weeks.reduce((sum, week) => sum + week.distanceMiles, 0), 4)
  assert.deepEqual(stats.bySport, [
    { label: "Soccer", sessions: 2, seconds: 8400 },
    { label: "Rugby", sessions: 1, seconds: 4500 },
  ])
  const cycling = activityPeriod(data, "cycling", "all", today)
  assert.equal(cycling.range.dateFrom, "2025-05-26")
  assert.equal(cycling.truncated, false)
  assert.equal(activityPeriod(data, "swimming", "all", today).weeks, 4)
  assert.equal(activityPeriod(data, "sports", "4", today).range.dateFrom, "2026-11-30")
})

test("Sports trends group games, practices and case-insensitive custom names inside the selected weeks", () => {
  const today = "2026-12-23"
  const data = [
    { ...entry("sports", today, 5400, 4), sportType: "soccer", sportSession: "game" },
    { ...entry("sports", "2026-12-22", 600, 1), sportType: "other", sportName: "Spikeball" },
    { ...entry("sports", "2026-12-21", 720, null), sportType: "other", sportName: "spikeBALL", sportSession: "game" },
    { ...entry("sports", "2026-12-16", 123, null), sportType: "other", sportName: "Bouldering" },
    { ...entry("sports", "2026-12-13", 4500, 3), sportType: "soccer", sportSession: "practice" },
    { ...entry("sports", "2026-12-10", null, null, 30), sportType: "soccer" },
    { ...entry("sports", "2026-11-29", 3600, 3), sportType: "rugby" },
    { ...entry("sports", "2026-12-24", 3600, 3), sportType: "rugby" },
    entry("cycling", today, 7200, 22),
  ]
  const stats = weeklyStats(data, "sports", 4, today)
  assert.deepEqual(stats.bySport, [
    { label: "Soccer", sessions: 3, seconds: 11700 },
    { label: "Spikeball", sessions: 2, seconds: 1320 },
    { label: "Bouldering", sessions: 1, seconds: 123 },
  ])
  assert.equal(stats.sessionCount, 6)
  assert.equal(stats.totalSeconds, 13143)
  assert.equal(stats.distanceCount, 3)
  assert.equal(stats.distanceMiles, 8)
  assert.equal(weeklyStats(data, "sports", 1, today).bySport[0].label, "Spikeball")
  assert.equal(weeklyStats(data, "sports", 8, today).bySport.find(s => s.label === "Rugby").sessions, 1)
  assert.ok(!recordSports.includes("sports"))
  assert.deepEqual(activityRecords(data, "sports", today), {
    sessionCount: 0, duration: null, distance: null, speed: null, floors: null, steps: null, heaviestRuck: null,
  })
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
  const tie = activityRecords(data.slice(0, 2), "swimming", "2026-08-01")
  assert.deepEqual(tie.duration, { date: "2026-07-31", value: 3600 })
})

test("StairMaster totals count recorded sessions separately and records keep the earliest tied date", () => {
  const today = "2026-12-23"
  const climb = (date, floorsClimbed, stepsClimbed, miles) =>
    ({ ...entry("stairmaster", date, 1500, miles), floorsClimbed, stepsClimbed })
  const data = [
    climb(today, 64, 1024, 1.2),
    climb(today, null, 825),
    climb("2026-12-22", 64, null),
    climb("2026-12-22", 15),
    climb("2026-12-21"),
    climb("2026-12-20", 60, 1240),
    climb("2026-12-24", 90, 1450),
    { ...climb(today, 110, 1800), activityType: "cycling" },
  ]
  const stats = weeklyStats(data, "stairmaster", 1, today)
  assert.equal(stats.sessionCount, 5)
  assert.equal(stats.floors, 143)
  assert.equal(stats.floorCount, 3)
  assert.equal(stats.steps, 1849)
  assert.equal(stats.stepCount, 2)
  assert.equal(stats.distanceMiles, 1.2)
  const records = activityRecords(data, "stairmaster", today)
  assert.deepEqual(records.floors, { date: "2026-12-22", value: 64 })
  assert.deepEqual(records.steps, { date: "2026-12-20", value: 1240 })
  assert.equal(weeklyStats(data, "cycling", 1, today).stepCount, 0)
  assert.equal(activityRecords(data, "cycling", today).floors, null)
})

test("time-only sessions work without inventing distance, speed or climbing records", () => {
  for (const sport of ["stairmaster", "elliptical"]) {
    const records = activityRecords([entry(sport, "2026-01-02", 35, 0)], sport, "2026-01-02")
    assert.deepEqual(records.duration, { date: "2026-01-02", value: 35 })
    assert.equal(records.distance, null)
    assert.equal(records.speed, null)
    assert.equal(records.floors, null)
    assert.equal(records.steps, null)
    assert.equal(activityRecords([], sport).sessionCount, 0)
  }
})

test("skiing totals include SkiErg miles, but snow distance and speed records exclude them", () => {
  const today = "2026-12-23"
  const ski = (activityDetail, duration, miles) => ({ ...entry("skiing", today, duration, miles), activityDetail })
  const erg = ski("ski-erg", 900, metersToMiles(5000))
  const data = [ski("cross-country-ski", 1000, 2), ski("snowboard", 300, 1), erg]
  const stats = weeklyStats(data, "skiing", 1, today)
  assert.equal(stats.distanceMiles, 3 + erg.distanceMiles)
  assert.equal(stats.distanceCount, 3)
  assert.equal(stats.totalSeconds, 2200)
  assert.deepEqual(stats.bySport.map(s => s.label), ["Cross-country ski", "SkiErg", "Snowboard"])
  const records = activityRecords(data, "skiing", today)
  assert.equal(records.distance.value, 2)
  assert.equal(records.speed.value, 12)
  assert.equal(activityRecords([erg], "skiing", today).distance, null)
  assert.equal(activityRecords([erg], "skiing", today).speed, null)
})

test("rowing uses 500 m splits and only rucks qualify for heaviest pack", () => {
  const today = "2026-12-23"
  const rowing = activityRecords([entry("rowing", today, 480, metersToMiles(2000)),
    entry("rowing", today, 121, metersToMiles(500))], "rowing", today)
  assert.equal(Math.round(500 / rowing.speed.value), 120)
  const pack = (activityDetail, carriedWeightLbs) => ({ ...entry("hiking", today, 1800, 2), activityDetail, carriedWeightLbs })
  const hikes = [pack("walk", 80), pack("hike", 70), pack("ruck", 35.5), pack("ruck", 20)]
  assert.deepEqual(activityRecords(hikes, "hiking", today).heaviestRuck, { value: 35.5, date: today })
  assert.equal(activityRecords(hikes.slice(0, 2), "hiking", today).heaviestRuck, null)
})

test("mobility and conditioning group logged types by time without distance or records", () => {
  const today = "2026-12-23"
  for (const [sport, first, second] of [["mobility", "yoga", "pilates"], ["conditioning", "hyrox", "hiit"]]) {
    const data = [first, second, first, null].map(activityDetail => ({ ...entry(sport, today, 600, 1), activityDetail }))
    const stats = weeklyStats(data, sport, 1, today)
    assert.equal(stats.sessionCount, 4)
    assert.equal(stats.totalSeconds, 2400)
    assert.equal(stats.distanceCount, 0)
    assert.deepEqual(stats.bySport.map(s => s.seconds), [1200, 600])
    assert.equal(activityRecords(data, sport, today).sessionCount, 0)
  }
})

test("sauna stays in progress trends but is excluded from the PR picker and all records", () => {
  const data = [
    entry("sauna", "2026-01-05", 700, 1),
    entry("sauna", "2026-01-03", null, null, 12),
    entry("sauna", "2025-12-30", 120),
  ]
  assert.deepEqual(recordSports, ["strength", "run", "track", "cycling", "swimming", "rowing", "skiing", "hiking", "elliptical", "stairmaster"])
  const trends = weeklyStats(data, "sauna", 4, "2026-01-05")
  assert.equal(trends.sessionCount, 3)
  assert.equal(trends.totalSeconds, 1540)
  assert.equal(trends.distanceCount, 0)
  assert.ok(trends.weeks.every(week => week.distanceMiles === 0))
  assert.deepEqual(activityRecords(data, "sauna", "2026-01-05"), {
    sessionCount: 0, duration: null, distance: null, speed: null, floors: null, steps: null, heaviestRuck: null,
  })
})
