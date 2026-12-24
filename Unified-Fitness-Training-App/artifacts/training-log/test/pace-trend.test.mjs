import assert from "node:assert/strict"
import test from "node:test"
import { paceAxis, paceTrend } from "../src/lib/pace-trend.ts"
import { formatPace } from "../src/lib/utils.ts"

const today = "2026-03-11"
const dates = ["2026-02-16", "2026-02-23", "2026-03-02", "2026-03-09"]
const run = (date, distanceMiles, durationSeconds, type = "Easy", treadmill = false) =>
  ({ date, distanceMiles, durationSeconds, type, treadmill })
const series = (runs, type = null, treadmill = true) => paceTrend(runs, 4, today, type, treadmill)

test("weekly pace weights by miles, keeps precision and includes the current week only through today", () => {
  const short = run("2026-03-09", 3, 27 * 60)
  const long = run(today, 10, 100 * 60, "Long Run")
  const runs = Object.freeze([
    run("2026-02-15", 2, 900), short, long, run("2026-03-12", 4, 1800, "Trail", true),
  ])
  const { weeks, total, types, hasTreadmill, trend } = series(runs)
  assert.deepEqual(weeks.map(w => w.week), dates)
  assert.deepEqual(weeks[0], { week: dates[0], pace: null, miles: 0, seconds: 0, runs: [] })
  assert.deepEqual(weeks[3], { week: dates[3], miles: 13, seconds: 7620, pace: 127 / 13, runs: [short, long] })
  assert.equal(formatPace(weeks[3].pace), "9:46 /mi")
  assert.equal(total, 2)
  assert.deepEqual(types, [{ type: "Easy", count: 1 }, { type: "Long Run", count: 1 }])
  assert.equal(hasTreadmill, false)
  assert.equal(trend, null)
})

test("Sunday and Monday fall in different local weeks across US and New Zealand clock changes", () => {
  for (const [sunday, monday, earlierMonday] of [
    ["2026-03-08", "2026-03-09", "2026-03-02"],
    ["2026-04-05", "2026-04-06", "2026-03-30"],
    ["2026-09-27", "2026-09-28", "2026-09-21"],
    ["2026-11-01", "2026-11-02", "2026-10-26"],
  ]) {
    const a = run(sunday, 2, 960), b = run(monday, 1, 570)
    const { weeks } = paceTrend([b, a], 4, monday, "Easy", true)
    assert.deepEqual(weeks.map(w => w.pace), [null, null, 8, 9.5])
    assert.deepEqual(weeks[2], { week: earlierMonday, miles: 2, seconds: 960, pace: 8, runs: [a] })
    assert.deepEqual(weeks[3].runs, [b])
  }
})

test("all windows include every Monday and do not fabricate a pace, trend or type when empty", () => {
  for (const width of [4, 12, 26, 52]) {
    const empty = paceTrend([], width, today, "Easy", true)
    assert.equal(empty.weeks.length, width)
    assert.ok(empty.weeks.every(w => w.pace === null && w.runs.length === 0))
    assert.equal(empty.trend, null)
    assert.deepEqual(empty.types, [])
    assert.equal(empty.total, 0)
    assert.deepEqual(empty.omitted, [])
    assert.equal(empty.hasTreadmill, false)
  }
})

test("type counts follow the form, retain custom types and Other, and ignore filter changes", () => {
  const order = ["Easy", "Tempo", "Interval", "Long Run", "Race", "Trail", "Other", "Hill reps", "Recovery"]
  const runs = order.map(type => run(today, 1, 480, type)).reverse()
  const indoor = run(today, 1, 540, "Easy", true)
  runs.push(indoor)
  const menu = order.map(type => ({ type, count: type === "Easy" ? 2 : 1 }))
  for (const type of [null, ...order, "No longer logged"]) {
    for (const include of [true, false]) {
      const result = series(runs, type, include)
      assert.equal(result.total, runs.length)
      assert.deepEqual(result.types, menu)
      assert.equal(result.hasTreadmill, type === "Easy" || type === null)
      assert.deepEqual(result.weeks[3].runs,
        runs.filter(r => (!type || r.type === type) && (include || !r.treadmill)))
    }
  }
  assert.equal(series(runs, "Easy").weeks[3].pace, 8.5)
  assert.equal(series(runs, "Easy", false).weeks[3].pace, 8)
  assert.equal(series([indoor], "Easy", false).weeks[3].pace, null)
})

test("All time keeps every run in the type counts but limits pace points to the visible weeks", () => {
  const recent = run("2024-01-05", 3, 1800)
  const older = run("2018-06-01", 5, 2400, "Tempo")
  const future = run("2026-03-12", 4, 1800)
  const all = paceTrend([older, recent, future], 260, today, null, true, true)
  assert.equal(all.total, 2)
  assert.equal(all.truncated, true)
  assert.deepEqual(all.types, [{ type: "Easy", count: 1 }, { type: "Tempo", count: 1 }])
  assert.deepEqual(all.weeks.flatMap(w => w.runs), [recent])
  assert.equal(paceTrend([older, recent], 52, today, null, true).total, 0)
})

test("only matching typos are reported, and both pace boundaries are inclusive", () => {
  const fast = run(today, 3, 180)
  const slow = run(today, 1, 1801, "Other")
  const indoor = run(today, 1, 179, "Easy", true)
  const valid = [run(today, 3, 540), run(today, 1, 1800), run(today, 0.55, 99)]
  const logs = [...valid, fast, slow, indoor, run("2026-02-15", 1, 120), run("2026-03-12", 1, 120)]
  const all = series(logs)
  assert.deepEqual(all.omitted, [fast, slow, indoor])
  assert.deepEqual(all.weeks[3].runs, valid)
  assert.equal(all.total, 6)
  assert.deepEqual(all.types, [{ type: "Easy", count: 5 }, { type: "Other", count: 1 }])
  assert.deepEqual(series(logs, "Easy", false).omitted, [fast])
  assert.deepEqual(series(logs, "Other").omitted, [slow])
  assert.equal(series(logs, "Other").weeks[3].pace, null)
})

test("four weeks compares two against two, using the unrounded three-second boundary", () => {
  for (const [delta, change] of [[-14, "faster"], [6, "slower"], [3, "slower"], [-3, "faster"],
    [2.9, "same"], [0, "same"], [-2.9, "same"]]) {
    const { trend } = series(dates.map((day, index) => run(day, 10, 5520 + (index < 2 ? 0 : delta * 10))))
    assert.deepEqual(trend, {
      first: 552 / 60, latest: (552 + delta) / 60, weeks: 2, change, seconds: Math.round(Math.abs(delta)),
    })
  }
})

test("a six-week history in a full year uses three-week windows, weighted totals and calendar gaps", () => {
  const logs = [
    run("2025-12-30", 2, 10), run("2026-01-05", 4, 2000, "Trail"), run("2026-01-22", 2, 960, "Easy", true),
    run("2026-02-02", 1, 480), run("2026-02-09", 3, 1800),
    run("2026-02-23", 2, 960), run("2026-03-02", 8, 4080),
  ]
  const { weeks, trend } = paceTrend(logs, 52, today, "Easy", false)
  assert.deepEqual(weeks.slice(-6).map(w => w.pace), [8, 10, null, 8, 8.5, null])
  assert.deepEqual(trend, { first: 9.5, latest: 8.4, weeks: 3, change: "faster", seconds: 66 })
})

test("comparisons exclude middle weeks, cap each side at four and require two runs on each side", () => {
  const four = dates.map(day => run(day, 1, 600))
  assert.equal(series(four.filter((_, i) => i !== 1)).trend, null)
  assert.equal(series(four.slice(0, 3)).trend, null)
  assert.equal(series([...four.slice(1), ...four.slice(1)]).trend, null)
  const five = [run("2026-02-09", 1, 600), ...four]
  five[2] = run("2026-02-23", 12, 5760)
  assert.deepEqual(paceTrend(five, 12, today, null, true).trend,
    { first: 10, latest: 10, weeks: 2, change: "same", seconds: 0 })
  const year = [run("2025-03-17", 1, 540), run("2025-04-07", 1, 540), run("2025-04-14", 20, 8400), ...five]
  assert.deepEqual(paceTrend(year, 52, today, null, true).trend,
    { first: 9, latest: 8.4, weeks: 4, change: "faster", seconds: 36 })
})

test("pace axis uses evenly spaced clock steps, padding and at least one minute without a zero origin", () => {
  for (const values of [[], [null], [9], [9, 9.05], [3], [30], [3, null, 30], [8.95, 10.01], [4.19, 8.57, 12.7]]) {
    const { min, max, ticks } = paceAxis(values.map(pace => ({ pace })))
    assert.ok(min > 0)
    assert.ok(max - min >= 1)
    assert.ok(ticks.length >= 4 && ticks.length <= 7)
    assert.equal(ticks[0], min)
    assert.equal(ticks.at(-1), max)
    const step = (ticks[1] - ticks[0]) * 60
    assert.equal(step % 15, 0)
    for (const pace of values) if (pace != null) assert.ok(min < pace && pace < max)
    ticks.forEach((tick, i) => {
      assert.equal(tick * 60, min * 60 + i * step)
      assert.match(formatPace(tick), /^\d+:[0-5]\d \/mi$/)
    })
  }
  assert.equal(formatPace(9 + 59.99 / 60), "10:00 /mi")
})
