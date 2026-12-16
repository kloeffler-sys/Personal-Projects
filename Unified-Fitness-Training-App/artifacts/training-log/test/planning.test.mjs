import assert from "node:assert/strict"
import test from "node:test"
import { addDays, outlineError, programmingWindow, validDate, weeksBetween } from "../../../lib/planning/src/index.ts"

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
