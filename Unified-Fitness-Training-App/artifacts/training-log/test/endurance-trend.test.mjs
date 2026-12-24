import assert from "node:assert/strict"
import test from "node:test"
import { distanceToMiles } from "@workspace/planning"
import { enduranceAxis, enduranceTrend, sessionRate } from "../src/lib/endurance-trend.ts"

const today = "2026-03-11"
const dates = ["2026-02-16", "2026-02-23", "2026-03-02", "2026-03-09"]
const ride = (date, distanceMiles, durationSeconds, durationMinutes = 30) =>
  ({ date, activityType: "cycling", distanceMiles, durationSeconds, durationMinutes })
const swim = (date, distance, unit, durationSeconds, createdAt = date + "T10:00:00Z") => ({
  date, activityType: "swimming", durationSeconds, durationMinutes: 60, createdAt,
  distanceUnit: unit, distanceMiles: distanceToMiles(distance, unit ?? "mi"),
})
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, actual + " vs " + expected)

test("bike speed divides miles by total hours and only falls back to minutes when seconds are missing", () => {
  const short = ride("2026-03-09", 5, 900)
  const long = ride(today, 10, null, 60)
  const offSport = swim(today, 1500, "m", 1800)
  const { weeks, omitted, trend } = enduranceTrend(Object.freeze([
    short, offSport, long, ride("2026-02-15", 8, 1600), ride("2026-03-12", 6, 1800),
  ]), "cycling", 4, today)
  assert.deepEqual(weeks.map(w => w.week), dates)
  assert.deepEqual(weeks[3], { week: dates[3], distance: 15, seconds: 4500, value: 12, sessions: [short, long] })
  assert.deepEqual(weeks[2], { week: dates[2], distance: 0, seconds: 0, value: null, sessions: [] })
  assert.equal(sessionRate(short, "m"), 20)
  assert.equal(sessionRate(long, "yd"), 10)
  assert.deepEqual(omitted, [])
  assert.equal(trend, null)
})

test("swim pace recovers whole pool lengths before combining yards and meters in either unit", () => {
  const meters = swim("2026-03-09", 400, "m", 380)
  const yards = swim(today, 500, "yd", 600)
  const sessions = [yards, meters]
  assert.equal(sessionRate(meters, "m"), 95)
  assert.equal(sessionRate(yards, "yd"), 120)
  close(sessionRate(yards, "m"), 120 / 0.9144)
  close(sessionRate(meters, "yd"), 95 * 0.9144)
  for (const unit of ["m", "yd"]) {
    const result = enduranceTrend(sessions, "swimming", 4, today, unit)
    const distance = unit === "m" ? 400 + 500 * 0.9144 : 500 + 400 / 0.9144
    assert.equal(result.unit, unit)
    const week = result.weeks[3]
    close(week.distance, distance)
    close(week.value, 98000 / distance)
    assert.equal(week.seconds, 980)
    assert.deepEqual(week.sessions, sessions)
  }
})

test("the latest eligible swim chooses the chart unit with creation time breaking date ties", () => {
  const meters = swim(dates[2], 400, "m", 380, today + "T16:00:00Z")
  const first = swim(dates[3], 200, "m", 195)
  const second = swim(dates[3], 600, "yd", 690, dates[3] + "T11:00:00Z")
  const invalid = swim(today, 0, "m", 600)
  const sessions = [meters, second, first, invalid, swim("2026-03-12", 200, "m", 180), ride(today, 10, 2000)]
  for (const rows of [sessions, sessions.toReversed()]) {
    const result = enduranceTrend(rows, "swimming", 4, today)
    assert.equal(result.unit, "yd")
    close(result.weeks[2].value, 95 * 0.9144)
    assert.deepEqual(result.omitted, [invalid])
  }
  assert.equal(enduranceTrend([invalid], "swimming", 4, today).unit, "m")
  assert.equal(enduranceTrend([], "swimming", 4, today, "yd").unit, "yd")
})

test("legacy miles use yards by default and can be viewed as meters without trimming fractional length", () => {
  const legacy = swim(today, 1.25, null, null)
  const result = enduranceTrend([legacy], "swimming", 4, today)
  assert.equal(result.unit, "yd")
  assert.equal(result.weeks[3].distance, 2200)
  close(result.weeks[3].value, 3600 / 22)
  close(sessionRate(legacy, "m"), 360000 / (1.25 * 1609.344))
})

test("only relevant missing or invalid measurements are omitted, without applying a guessed pace range", () => {
  const missing = [
    ride(today, null, 60), ride(today, 0, 900), ride(today, -1, 600), ride(today, NaN, 900),
    ride(today, 1, null, 0), ride(today, 1, 0), ride(today, 1, -1), ride(today, 1, Infinity),
  ]
  const fast = ride(today, 2, 30), slow = ride(today, 0.1, 3600)
  const result = enduranceTrend([...missing, fast, slow, ride("2026-02-15", null, 1), ride("2026-03-12", null, 1),
    swim(today, 0, "m", 600)], "cycling", 4, today)
  assert.deepEqual(result.omitted, missing)
  assert.deepEqual(result.weeks[3].sessions, [fast, slow])
  assert.equal(result.weeks[3].seconds, 3630)
  for (const entry of missing) assert.equal(sessionRate(entry, "m"), null)
  assert.equal(sessionRate({ ...fast, activityType: "rowing" }, "m"), null)
})

test("endurance weeks retain gaps and local Sunday/Monday boundaries around clock changes", () => {
  for (const [sunday, monday] of [["2026-03-08", "2026-03-09"], ["2026-04-05", "2026-04-06"]]) {
    const { weeks } = enduranceTrend([ride(sunday, 8, 3600), ride(monday, 4, 1200)], "cycling", 4, monday)
    assert.deepEqual(weeks.map(w => w.value), [null, null, 8, 12])
    assert.equal(weeks[3].week, monday)
  }
})

test("bike and swim trends compare weighted totals with opposite directions and distinct thresholds", () => {
  const bike = [ride(dates[0], 20, 3600), ride(dates[1], 5, 1800), ride(dates[2], 36, 7200), ride(dates[3], 9, 1800)]
  const { trend } = enduranceTrend(bike, "cycling", 4, today)
  assert.equal(trend.weeks, 2)
  assert.equal(trend.change, "faster")
  close(trend.first, 25 / 1.5)
  close(trend.latest, 18)
  close(trend.difference, 18 - 25 / 1.5)
  for (const [delta, expected] of [[0.09, "same"], [0.1, "faster"], [-0.1, "slower"]]) {
    const sessions = dates.map((d, i) => ride(d, 15 + (i < 2 ? 0 : delta), 3600))
    assert.equal(enduranceTrend(sessions, "cycling", 4, today).trend.change, expected)
  }
  const pool = [swim(dates[0], 100, "m", 120), swim(dates[1], 400, "m", 380),
    swim(dates[2], 200, "m", 198), swim(dates[3], 300, "m", 297)]
  assert.deepEqual(enduranceTrend(pool, "swimming", 4, today).trend,
    { first: 100, latest: 99, weeks: 2, change: "faster", difference: 1 })
  assert.equal(enduranceTrend(pool, "swimming", 4, today, "yd").trend.change, "same")
  const slower = [...pool.slice(0, 2), swim(dates[2], 200, "m", 202), swim(dates[3], 300, "m", 303)]
  assert.equal(enduranceTrend(slower, "swimming", 4, today).trend.change, "slower")
})

test("comparison windows are anchored on the first usable session and today and require two sessions per side", () => {
  const rides = [ride("2026-02-02", 12, 3600), ride("2026-02-09", 14, 3600),
    ride("2026-02-23", 15, 3600), ride("2026-03-02", 13, 3600)]
  const omitted = ride("2026-01-05", null, 60)
  const { trend } = enduranceTrend([omitted, ...rides], "cycling", 52, today)
  assert.deepEqual(trend, { first: 13, latest: 14, weeks: 3, change: "faster", difference: 1 })
  assert.equal(enduranceTrend(rides.slice(0, 3), "cycling", 52, today).trend, null)
  assert.equal(enduranceTrend(rides, "cycling", 4, today).trend, null)
})

test("axes use round ticks, pad isolated or closely grouped data and accommodate unusual valid rates", () => {
  for (const [sport, span, increment] of [["cycling", 2, 0.5], ["swimming", 20, 5]]) {
    for (const values of [[], [null], [0.5], [16.25, 16.3], [99, null, 100], [3.4, 12.7, 54], [0.1, 28800]]) {
      const { min, max, ticks } = enduranceAxis(values.map(value => ({ value })), sport)
      assert.ok(min >= 0)
      assert.ok(max - min >= span)
      assert.ok(ticks.length >= 4 && ticks.length <= 7)
      assert.equal(ticks[0], min)
      assert.equal(ticks.at(-1), max)
      const step = ticks[1] - ticks[0]
      assert.equal(step % increment, 0)
      ticks.forEach((tick, i) => assert.equal(tick, min + step * i))
      for (const v of values) if (v != null) assert.ok(v > min && v < max)
    }
  }
})
