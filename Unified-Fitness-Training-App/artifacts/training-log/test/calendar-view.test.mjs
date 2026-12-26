import assert from "node:assert/strict"
import test from "node:test"
import { addDays } from "@workspace/planning"
import {
  calendarDate, calendarPeriod, calendarSelection, firstCalendarDay, moveCalendar, readCalendarView, saveCalendarView,
} from "../src/lib/calendar-view.ts"
import { weekOf } from "@workspace/planning"
import { weekTotals, loggedWeeks } from "../src/lib/plan-volume.ts"

const today = "2026-12-25"
const period = (day, start = 1, current = today) => calendarPeriod("week", day, start, current)

test("selection, Back, close, view switches and Today keep one calendar date", () => {
  const selected = calendarSelection("?date=2026-11-30&other=x")
  assert.equal(calendarSelection("?date=2026-11-31"), null)
  const anchor = calendarDate(selected, "2026-10-01", today)
  assert.equal(anchor, "2026-11-30")
  const week = period(anchor)
  assert.equal(week.title, "Nov 30 – Dec 6")
  assert.equal(calendarPeriod("month", anchor, 1, today).title, "November 2026")
  assert.deepEqual(period(calendarDate(null, anchor, today)).dates, week.dates)
  assert.equal(moveCalendar("week", anchor, 1, today), "2026-12-07")
  assert.equal(moveCalendar("week", anchor, -1, today), "2026-11-23")
  assert.equal(moveCalendar("month", anchor, -1, today), "2026-10-01")
  assert.equal(moveCalendar("month", "2026-12-31", 1, today), "2027-01-01")
  for (const [d, dir] of [[anchor, 1], ["2027-01-31", -1]]) {
    assert.equal(calendarDate(null, moveCalendar("month", d, dir, today), today), today)
  }
  for (const v of ["month", "week"]) assert.equal(calendarDate(null, moveCalendar(v, anchor, 0, today), today), today)
  assert.equal(period(anchor, 0).contains(anchor), true)
})

for (const [start, first] of [[1, "2026-12-21"], [0, "2026-12-27"], [6, "2026-12-26"]]) {
  test("week start " + start + " works on every weekday, with midnight rollover and matching training weeks", () => {
    assert.equal(firstCalendarDay("2026-12-27", start), first)
    for (let i = 0; i < 7; i++) assert.equal(firstCalendarDay(addDays(first, i), start), first)
    const last = addDays(first, 6), tomorrow = addDays(first, 7)
    assert.equal(period(calendarDate(null, null, last), start, last).dates[0], first)
    assert.equal(period(calendarDate(null, null, tomorrow), start, tomorrow).dates[0], tomorrow)
    assert.equal(period(calendarDate(null, last, tomorrow), start, tomorrow).current, false)
    const logs = [21, 26, 27, 28].map(d => ({ sport: "run", date: "2026-12-" + d, distanceMiles: 2 }))
    const week = weekOf("2026-12-27", start)
    assert.equal(week, first)
    const count = start === 0 ? 2 : 3
    assert.equal(weekTotals(logs, "run", "miles", week).total, count * 2)
    assert.equal(loggedWeeks(logs, "2026-12-30", start).get(week).sessions, count)
  })
}

test("titles and monthly request keys follow the visible dates", () => {
  assert.equal(period(today).title, "Dec 21 – 27")
  assert.deepEqual(period(today).months, ["2026-12"])
  assert.equal(period("2026-12-27", 0).title, "Dec 27, 2026 – Jan 2, 2027")
  assert.equal(period("2026-12-27", 6).title, "Dec 26, 2026 – Jan 1, 2027")
  const cross = period("2027-01-01")
  assert.equal(cross.title, "Dec 28, 2026 – Jan 3, 2027")
  assert.deepEqual(cross.months, ["2026-12", "2027-01"])
  assert.equal(period("2027-01-05").title, "Jan 4, 2027 – Jan 10, 2027")
  assert.deepEqual(calendarPeriod("month", "2027-01-01", 6, today).months, ["2027-01"])
  assert.equal(cross.contains("2027-01-04"), false)
})

test("leap day and both US and NZ clock changes always include seven consecutive dates", () => {
  for (const [day, first, last] of [
    ["2024-02-29", "2024-02-26", "2024-03-03"], ["2026-03-08", "2026-03-02", "2026-03-08"],
    ["2026-11-01", "2026-10-26", "2026-11-01"], ["2026-04-05", "2026-03-30", "2026-04-05"],
    ["2026-09-27", "2026-09-21", "2026-09-27"],
  ]) {
    const week = period(day)
    assert.equal(week.dates[0], first)
    assert.equal(week.dates[6], last)
    assert.equal(week.dates.length, 7)
    assert(week.contains(day))
    assert.equal(firstCalendarDay(addDays(last, 1), 1), addDays(first, 7))
  }
})

test("the calendar remembers a valid choice and tolerates blocked or damaged storage", t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original)
    else delete globalThis.localStorage
  })
  const values = new Map()
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k, v),
  } })
  assert.equal(readCalendarView(), "month")
  saveCalendarView("week")
  assert.equal(readCalendarView(), "week")
  saveCalendarView("day")
  assert.equal(readCalendarView(), "month")
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw Error("blocked") } })
  assert.equal(readCalendarView(), "month")
  assert.doesNotThrow(() => saveCalendarView("week"))
})
