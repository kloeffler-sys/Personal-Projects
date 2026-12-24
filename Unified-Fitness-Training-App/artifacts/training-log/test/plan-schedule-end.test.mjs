import assert from "node:assert/strict"
import test from "node:test"
import { addDays } from "@workspace/planning"
import { lastScheduledDay, volumeSeries } from "../src/lib/plan-volume.ts"

const today = "2027-01-04" // Monday
const date = offset => addDays(today, offset)
const run = (day, distanceMiles = 5, status = "planned") => ({ sport: "run", date: date(day), distanceMiles, status })
function plan(sessions, restDays = [], start = 0, totalWeeks = 12) {
  return {
    startDate: date(start), totalWeeks, programming: { sessions, restDays, interval: "day" },
    phases: [{ weekStart: 1, weekEnd: totalWeeks, volumeTargets: [{ sport: "run", metric: "miles", value: 20 }] }],
  }
}
const points = (source, sport = "run", metric = "miles") =>
  volumeSeries([{ week: today }], source, sport, metric, today, true)

test("a four-week schedule keeps eight more weekly targets and grows only when another day is saved", () => {
  const base = plan([run(0), run(7), run(14), run(23, 3)])
  for (const interval of ["day", "weeks", "month"]) {
    const rows = points({ ...base, programming: { ...base.programming, interval } })
    assert.equal(rows.length, 12)
    assert.ok(rows.every(row => row.target === 20))
    assert.deepEqual(rows.slice(0, 4).map(p => p.scheduled), [5, 5, 5, 3])
    assert.equal(rows[3].scheduledThrough, date(23))
    for (const row of rows.slice(4)) {
      assert.deepEqual([row.scheduled, row.projected, row.missing], [null, null, null])
      assert.equal(row.scheduledThrough, undefined)
    }
  }
  const grown = points(plan([...base.programming.sessions, run(28)]))
  assert.equal(grown[3].scheduledThrough, undefined)
  assert.equal(grown[4].scheduled, 5)
  assert.equal(grown[5].scheduled, null)
})

test("an internal gap and a final lift, rest day, skipped or completed session keep a real zero", () => {
  const first = [run(0), run(14)]
  for (const source of [
    plan([...first, { date: date(23), sport: "strength", status: "planned" }]),
    plan(first, [date(23)]), plan([...first, run(23, 8, "skipped")]), plan([...first, run(23, 8, "completed")]),
  ]) {
    const rows = points(source)
    assert.deepEqual(rows.slice(0, 5).map(p => p.scheduled), [5, 0, 5, 0, null])
    assert.equal(rows[3].scheduledThrough, date(23))
  }
})

test("Sunday closes a full week, Monday starts another, and a plan ending midweek needs no partial label", () => {
  const untargeted = (last, targetDate = null) => points({ ...plan([run(last)]), targetDate, phases: [] })
  const sunday = untargeted(6)
  const monday = untargeted(7)
  assert.deepEqual(sunday.map(p => p.scheduled), [5])
  assert.equal(sunday[0].scheduledThrough, undefined)
  assert.deepEqual(monday.map(p => p.scheduled), [0, 5])
  assert.equal(monday[1].scheduledThrough, date(7))
  assert.equal(untargeted(9, date(9))[1].scheduledThrough, undefined)
  const targets = points(plan([]))
  assert.equal(targets.length, 12)
  assert.ok(targets.every(row => row.scheduled === null && row.target === 20))
})

test("each plan has its own schedule, with gaps and no extension from ended or displaced sessions", () => {
  const base = plan([run(0), run(7)], [], 0, 4)
  const next = plan([run(28), run(35)], [], 28, 4)
  assert.deepEqual(points([base, next]).map(p => p.projected), [5, 5, null, null, 5, 5, null, null])
  const shortened = { ...base, endedOn: date(5), programming: { sessions: [run(0), run(7)], restDays: [date(20)] } }
  assert.deepEqual(points([shortened, next]).map(p => p.projected), [5, null, null, null, 5, 5, null, null])
  const overlap = { ...plan([], [], 7, 3), updatedAt: "2027-01-02" }
  const sources = [{ ...base, updatedAt: "2027-01-01" }, overlap]
  const shown = points(sources)
  assert.deepEqual(shown.map(p => p.scheduled), [5, null, null, null])
  assert.equal(shown[0].scheduledThrough, today)
  assert.deepEqual(volumeSeries([{ week: today }], sources, "run", "miles", today, false), shown.slice(0, 1))
  assert.equal(lastScheduledDay(shortened, day => day <= date(4)), today)
})

test("shared plans use the same cutoff for cycling minutes and strength sessions", () => {
  const sessions = [
    { sport: "cycling", date: today, status: "planned", durationMinutes: 45 },
    { sport: "strength", date: date(8), status: "planned" },
  ]
  const shared = { ...plan(sessions, [date(19)]), following: { creatorName: "Coach" }, phases: [] }
  assert.deepEqual(points(shared, "cycling", "minutes").map(p => p.scheduled), [45, 0, 0])
  assert.deepEqual(points(shared, "strength", "sessions").map(p => p.scheduled), [0, 1, 0])
  assert.deepEqual(points(shared).map(p => p.scheduled), [null])
})
