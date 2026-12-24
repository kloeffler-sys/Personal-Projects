import test from "node:test"
import assert from "node:assert/strict"
import { addDays } from "@workspace/planning"
import { dashboardEvents, planOffer } from "../src/lib/event-plan.ts"
import { matchesScheduledRace, upcomingRaces } from "../src/lib/upcoming-races.ts"

const today = "2026-12-31"
const day = n => addDays(today, n)
const event = { id: 1, name: "City 10K", date: day(1), startTime: "09:00", sport: "run", goal: "Even splits" }
const session = { id: "race", title: "Hill climb", date: day(1), sport: "bike", competition: true, status: "planned" }
const plan = (sessions, extra = {}) => ({
  id: 1, name: "Winter", startDate: today, totalWeeks: 10, programming: { sessions }, ...extra,
})

test("Calendar includes today and the dashboard starts tomorrow, merging all months and both plan slots", () => {
  const events = [event, { ...event, id: 2, date: day(-1) }, { ...event, id: 3, date: today }]
  const plans = [
    plan([{ ...session, id: "today", date: today }, session]),
    plan([{ ...session, time: "08:30" }], { id: 2, name: "Team", following: { creatorName: "Sam" } }),
    plan([{ ...session, date: day(90) }], { id: 3, startDate: day(80), forGroup: true }),
  ]
  const calendar = upcomingRaces(events, plans, today)
  assert.deepEqual(calendar.map(r => r.key), [
    "event-3", "session-1-today", "session-2-race", "event-1", "session-1-race", "session-3-race",
  ])
  const dashboard = dashboardEvents(events, today)
  assert.deepEqual(dashboard.today, [events[2]])
  const future = upcomingRaces(dashboard.future, plans, day(1))
  assert.deepEqual(future, calendar.slice(2))
  assert.equal(future[0].planName, "Team")
  assert.equal(future[0].startTime, "08:30")
  assert.equal(future[0].event, undefined)
  assert.equal(upcomingRaces([], plans, day(1))[0].key, "session-2-race")
  assert.equal(upcomingRaces(events, [], day(1))[0].event, event)
})

test("ordinary, past, completed, skipped and ended plan sessions never count as upcoming", () => {
  const plans = [
    plan([{ ...session, competition: false }, { ...session, date: day(-1) },
      { ...session, status: "completed" }, { ...session, status: "skipped" }]),
    plan([session], { endedOn: today }),
    plan([session], { startDate: day(-14), totalWeeks: 1 }),
  ]
  assert.deepEqual(upcomingRaces([], plans, today), [])
})

test("a scheduled copy keeps the private goal and calendar time while distinct races on the same day survive", () => {
  const copy = { ...session, title: "  CITY   10k ", sport: "run", time: "08:00" }
  const other = { ...copy, id: "bike", sport: "bike", time: "08:30" }
  const relay = { ...copy, id: "relay", title: "Relay", time: "17:00" }
  const plans = [plan([copy, other, relay])]
  const rows = upcomingRaces([event], plans, today)
  assert.deepEqual(rows.map(r => r.key), ["session-1-bike", "event-1", "session-1-relay"])
  assert.equal(rows[1].startTime, event.startTime)
  assert.equal(rows[1].event, event)
  assert.equal(rows[1].planName, "Winter")
  assert.equal(rows[0].event, undefined)
  const untimed = { ...event, startTime: null }
  assert.equal(upcomingRaces([untimed], plans, today)[0].startTime, copy.time)
  assert.equal(untimed.startTime, null)
  assert.equal(matchesScheduledRace({ ...event, sport: null }, { ...copy, sport: "sports" }), true)
  assert.equal(matchesScheduledRace(event, { ...copy, competition: false }), false)
  assert.equal(matchesScheduledRace(event, { ...copy, date: day(2) }), false)
})

test("a logged event also removes its scheduled copy without hiding another start or suggesting a plan", () => {
  const logged = { ...event, date: today, result: { kind: "run", id: 3 } }
  const later = { ...logged, id: 2, startTime: "15:00", result: null }
  const copy = { ...session, title: event.name, date: today, sport: "run", time: logged.startTime }
  const races = upcomingRaces([later, logged], [plan([copy])], today)
  assert.deepEqual(races.map(r => r.event), [later])
  assert.equal(races[0].planName, undefined)
  const untimed = upcomingRaces([logged, { ...later, startTime: null }], [plan([{ ...copy, time: undefined }])], today)
  assert.equal(untimed[0].planName, "Winter")
  assert.equal(dashboardEvents([logged], today).today[0], logged)
  const future = { ...later, date: day(30) }
  assert.equal(planOffer([{ ...logged, date: day(15) }, future], [], today), future)
})
