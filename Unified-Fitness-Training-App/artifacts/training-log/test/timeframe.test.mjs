import test from "node:test"
import assert from "node:assert/strict"
import { addDays } from "@workspace/planning"
import { timeframe, timeframes, graphWeeks } from "../src/lib/timeframe.ts"

test("each Progress option uses its calendar weeks and matching label", () => {
  assert.deepEqual(Object.values(timeframes), ["Last 4 Weeks", "Last 12 Weeks", "Last 6 Months", "Last Year", "All time"])
  const today = "2026-12-24"
  for (const n of [4, 12, 26, 52]) {
    const span = timeframe(String(n), today, "2018-01-01")
    assert.equal(span.weeks, n)
    assert.equal(span.truncated, false)
    assert.deepEqual(span.range, { dateFrom: addDays("2026-12-21", -7 * (n - 1)), dateTo: today })
    assert.deepEqual(span.request, span.range)
  }
  assert.equal(timeframe("12", today).note, "Oct 5 – Dec 24")
  assert.equal(timeframe("4", "2027-01-03").note, "Dec 7, 2026 – Jan 3, 2027")
  assert.equal(timeframe("26", today).emptySuffix, "in the last 6 months")
  assert.equal(timeframe("52", today).emptySuffix, "in the last year")
})

test("All time starts on the first activity's Monday and shows the actual first date", () => {
  for (const first of ["2026-02-08", "2026-03-15", "2026-09-20", "2026-10-11"]) {
    const span = timeframe("all", addDays(first, 50), first)
    assert.equal(span.weeks, 9)
    assert.equal(span.range.dateFrom, addDays(first, -6))
    assert.deepEqual(span.request, { dateTo: addDays(first, 50) })
  }
  const span = timeframe("all", "2026-12-24", "2026-07-09")
  assert.equal(span.note, "Since Jul 9, 2026")
  assert.equal(span.weeks, 25)
  assert.equal(span.emptySuffix, "yet")
})

test("All time pads short histories to four weeks, without reporting padding as data", () => {
  const today = "2026-12-24"
  for (const first of [null, today, "2026-12-25"]) {
    const span = timeframe("all", today, first)
    assert.equal(span.weeks, 4)
    assert.equal(span.note, first === today ? "Since Dec 24, 2026" : "All time")
    assert.equal(span.truncated, false)
  }
  const row = { week: "2026-12-21", mileage: 4 }
  const result = graphWeeks([row], 4, today, { mileage: 0 })
  assert.deepEqual(result.map(p => p.mileage), [0, 0, 0, 4])
  assert.equal(result[0].week, "2026-11-30")
  assert.equal(result.at(-1), row)
})

test("the 260-week cap applies to the plot alone, including when using stats response length", () => {
  const today = "2026-12-24"
  const first = addDays(today, -260 * 7)
  const capped = timeframe("all", today, first)
  assert.equal(capped.weeks, 260)
  assert.equal(capped.truncated, true)
  assert.deepEqual(capped.request, { dateTo: today })
  assert.equal(timeframe("all", today, addDays(first, 7)).truncated, false)
  assert.equal(timeframe("all", today, first, 260).truncated, false)
  assert.equal(timeframe("all", today, first, 261).truncated, true)
  const rows = Array.from({ length: 261 }, (_, n) => ({ week: addDays(first, n * 7 - 3), tonnage: n }))
  assert.deepEqual(graphWeeks(rows, capped.weeks, today, { tonnage: 0 }), rows.slice(1))
})
