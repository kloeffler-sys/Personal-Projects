import assert from "node:assert/strict"
import test from "node:test"
import { calendarEntries, restDay, workoutTitle } from "../src/lib/calendar-entries.ts"
import { eventColors } from "../src/lib/calendar-categories.ts"
import { calendarSessions } from "../src/lib/today.ts"

const date = "2027-01-01"
const today = "2026-12-29"
const plan = {
  id: 4, name: "Winter training", startDate: "2026-12-01", targetDate: "2027-01-08",
  programming: {
    sessions: [
      { id: "evening", title: "Easy spin", date, time: "18:30", sport: "cycling", status: "skipped" },
      { id: "flex", title: "Stretch", date, sport: "mobility", status: "planned", durationMinutes: 20 },
      {
        id: "race", title: "Race", date, sport: "run", time: "10:00", competition: true, status: "completed",
        workout: { kind: "run", workoutId: 1, durationSeconds: 1420, distanceMiles: 3.1, date },
      },
      {
        id: "warmup", title: "Easy jog", date, sport: "run", time: "09:00", status: "completed", runType: "Easy",
        durationMinutes: 10, distanceMiles: 1,
        workout: { kind: "run", workoutId: 2, durationSeconds: 595, distanceMiles: 1, date },
      },
      { id: "next", title: "Restorative yoga", date: "2027-01-08", sport: "mobility", status: "planned" },
    ],
    restDays: [today, "2027-01-03"],
  },
}
const logged = {
  runs: [{ id: 1, type: "Race", distanceMiles: 3.1 }, { id: 2, type: "Easy", distanceMiles: 1 }],
  lifts: [{ id: 2, name: "Core", exerciseNames: ["Crunch"] }], activities: [],
}
const race = { id: 19, name: "New Year 5K", date, startTime: "10:00", result: { kind: "run", id: 1 } }

test("Month and Week render the same ordered entries across a year boundary", () => {
  const month = calendarEntries({ [date]: logged }, calendarSessions([plan], "2027-01"), [race], today)
  const week = calendarEntries(
    { [date]: logged, [today]: { runs: [{ id: 70, type: "Easy", distanceMiles: 3 }], lifts: [], activities: [] } },
    [...calendarSessions([plan], date)].reverse(),
    [{ ...race, id: 5, date: today }, race],
    today,
  )
  const entries = week.filter(entry => entry.date === date)
  assert.deepEqual(entries, month.filter(entry => entry.date === date))
  assert.deepEqual(entries.map(e => e.id), [
    "event-19", "planned-4-warmup", "planned-4-race", "planned-4-evening", "planned-4-flex", "run-1", "lift-2",
  ])
  assert.deepEqual(entries.map(e => e.extendedProps.order), [1, 2, 3, 4, 5, 6, 7])
  const [event, warmup, scheduledRace, skipped, untimed, result, lift] = entries
  assert.equal(event.extendedProps.remaining, "Finished")
  assert.equal(event.extendedProps.time, "10:00")
  assert.equal(warmup.extendedProps.status, "completed")
  assert.match(warmup.extendedProps.comparison, /Planned 1 mi · 10 min · Did 1 mi in 9:55/)
  assert.equal(scheduledRace.extendedProps.category, "competition")
  assert.equal(skipped.extendedProps.status, "skipped")
  assert.equal(untimed.extendedProps.details, "Mobility · 20 min")
  assert.equal(result.backgroundColor, eventColors("competition").backgroundColor)
  assert.equal(lift.title, "Core")
  assert.equal(lift.extendedProps.category, "lift")
})

test("a different-day result stays visible and a different plan can reuse a session ID", () => {
  const previous = { ...plan.programming.sessions[3], date: today, planId: 5 }
  const other = { ...previous, planId: 6, title: "Shared warmup", workout: null, status: "planned" }
  const entries = calendarEntries({ [date]: logged }, [previous, other], [{ ...race, result: null }], today)
  assert.deepEqual(entries.filter(e => e.date === today).map(e => e.id), ["planned-5-warmup", "planned-6-warmup"])
  assert.ok(entries.some(e => e.id === "run-2"))
  assert.equal(entries.find(e => e.id === "event-19").extendedProps.remaining, "3 days left")
})

test("only an explicit rest day covered by a plan can label an empty day", () => {
  assert.equal(restDay([], today), false)
  assert.equal(restDay([plan], today), true)
  assert.equal(restDay([plan], "2026-12-30"), false)
  assert.equal(restDay([{ ...plan, startDate: date }], today), false)
  assert.equal(restDay([{ ...plan, targetDate: date }], "2027-01-03"), false)
  const ended = { ...plan, endedOn: "2027-01-03" }
  assert.equal(restDay([ended], "2027-01-03"), false)
  assert.equal(restDay([ended], today), true)
  assert.equal(restDay([ended, plan], "2027-01-03"), true)
  assert.deepEqual(calendarEntries({}, [], [], today), [])
})

test("the entry and panel share descriptive labels for every kind of logged workout", () => {
  const day = {
    ...logged,
    lifts: [{ id: 1, name: "", exerciseNames: ["Bench press", "Row"] }],
    activities: [{ id: 2, activityType: "cycling", durationMinutes: 60 }],
  }
  const entries = calendarEntries({ [date]: day }, [], [], today)
  assert.deepEqual(entries.map(e => e.title), [...day.runs, ...day.lifts, ...day.activities].map(workoutTitle))
  assert.deepEqual(entries.map(e => e.title), ["3.1 mi • Race", "1.0 mi • Easy", "Bench press +1", "Bike · 60m"])
})
