import assert from "node:assert/strict"
import test from "node:test"
import { addDays } from "@workspace/planning"
import { axisDate, shortDate, weekDot } from "../src/lib/progress-plot.ts"
import { volumeSeries } from "../src/lib/plan-volume.ts"

test("long graph labels retain the year and exact tooltip day over New Year", () => {
  assert.equal(axisDate("2026-12-28", false), "Dec 28")
  assert.equal(axisDate("2026-12-28", true), "Dec '26")
  assert.equal(axisDate("2027-01-04", true), "Jan '27")
  assert.equal(shortDate("2027-01-04", true), "Jan 4 '27")
  assert.equal(shortDate("2027-01-11", true), "Jan 11 '27")
})

test("long lines suppress connected dots but retain isolated values, even when zero", () => {
  const dots = values => values.flatMap((_, i) => weekDot(values, i) ? [i] : [])
  const row = [1, null, 0, 1, null, 0, null, 5, 6, 7]
  const padded = length => [...row, ...Array(length - row.length - 1).fill(null), 0]
  assert.deepEqual(dots(padded(52)), [0, 2, 3, 5, 7, 8, 9, 51])
  assert.deepEqual(dots(padded(53)), [0, 5, 52])
  assert.deepEqual(dots(padded(260)), [0, 5, 259])
})

test("five years of actuals retain past targets and upcoming weeks without counting scheduled miles", () => {
  const today = "2026-12-21"
  const actuals = Array.from({ length: 260 }, (_, i) => ({ week: addDays(today, (i - 259) * 7), miles: 2 }))
  const plan = (startDate, value, sessions = []) => ({
    startDate, totalWeeks: 3, programming: { sessions },
    phases: [{ weekStart: 1, weekEnd: 3, volumeTargets: [{ sport: "run", metric: "miles", value }] }],
  })
  const plans = [plan(actuals[0].week, 10), plan(addDays(today, 7), 18, [
    { date: addDays(today, 8), status: "planned", sport: "run", distanceMiles: 8 },
  ])]
  const points = volumeSeries(actuals, plans, "run", "miles", today, true)
  assert.equal(points.length, 263)
  assert.equal(points[0].target, 10)
  assert.equal(points.at(-1).target, 18)
  assert.equal(points.reduce((sum, row) => sum + row.actual, 0), 520)
  assert.equal(points[260].scheduled, 8)
  assert.equal(weekDot(points.map(p => p.projected), 260), true)
  assert.deepEqual(volumeSeries(actuals, plans, "run", "miles", today, false), points.slice(0, 260))
})
