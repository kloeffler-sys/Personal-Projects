import assert from "node:assert/strict"
import test from "node:test"
import { addDays, weeksBetween } from "@workspace/planning"
import { startConflict, suggestedStart } from "../src/lib/plan-start.ts"

const today = "2026-12-28"
const day = offset => addDays(today, offset)
const base = { id: 1, name: "Base", startDate: day(-7), totalWeeks: 2 }
const build = { id: 2, name: "Build", startDate: day(14), totalWeeks: 2 }

test("an event plan starts today or the day after the last plan ending before race day", () => {
  const event = day(28)
  assert.equal(suggestedStart([], false, today, event).date, today)
  assert.deepEqual(suggestedStart([base], false, today, event), { previous: base, date: day(7) })
  const later = { ...build, id: 3, startDate: day(30) }
  assert.deepEqual(suggestedStart([later, build, base], false, today, event), { previous: build, date: event })
  assert.equal(suggestedStart([later, build, base], false, today).date, day(44))
  assert.equal(suggestedStart([{ ...base, endedOn: today }, later], false, today, event).date, today)
})

test("plans running through the event still trigger the builder overlap warning", () => {
  for (const event of [day(20), day(27)]) {
    const plans = [base, build]
    const { date } = suggestedStart(plans, false, today, event)
    assert.equal(date, day(7))
    const candidate = { startDate: date, targetDate: event, totalWeeks: weeksBetween(date, event) }
    assert.equal(startConflict(candidate, plans, today).other, build)
    assert.equal(suggestedStart([build], false, today, event).date, today)
  }
})

test("group plans and joined plans use the shared dates when switching slots", () => {
  const group = { ...build, forGroup: true }
  const joined = { ...build, id: 3, startDate: day(32), following: { creatorName: "Club" } }
  const plans = [group, joined, base]
  assert.equal(suggestedStart(plans, false, today, day(50)).date, day(7))
  assert.equal(suggestedStart(plans, true, today, day(50)).date, day(46))
  assert.equal(suggestedStart(plans, true, today, day(31)).date, day(28))
})

test("a distant event keeps its date and fits 104 inclusive weeks, including leap days", () => {
  assert.equal(suggestedStart([], false, today, day(727)).date, today)
  assert.equal(suggestedStart([], false, today, day(728)).date, day(1))
  const race = day(850)
  const suggestion = suggestedStart([base], false, today, race)
  assert.equal(suggestion.date, day(123))
  assert.equal(suggestion.previous, undefined)
  assert.equal(weeksBetween(suggestion.date, race), 104)
  assert.equal(weeksBetween(day(122), race), 105)
})
