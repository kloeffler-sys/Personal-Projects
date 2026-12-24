import test from "node:test"
import assert from "node:assert/strict"
import { editRaceUrl, filterRaceHistory, raceFilters, raceHistory, raceHistoryUrl } from "../src/lib/race-history.ts"

const today = "2026-01-02"
const all = { sport: "all", year: "" }
const base = { id: 1, date: today, createdAt: "2026-01-02T06:00:00Z", durationSeconds: 3600 }
const run = { ...base, eventId: 20, type: "Race", distanceMiles: 6.22 }
const lift = { ...base, eventId: 21, competition: true, date: "2025-12-31", name: "Lift", exerciseNames: [], setCount: 0, totalTonnage: 0 }
const swim = { ...base, eventId: 22, competition: true, date: "2026-01-01", activityType: "swimming",
  distanceMiles: 0.56818, distanceUnit: "yd", durationSeconds: null, durationMinutes: 18 }
const events = [
  { id: 20, name: "New Year 10K", date: "2025-12-31", sport: "run", goalTimeSeconds: 3650, result: { kind: "run", id: 1 } },
  { id: 21, name: "Winter championship", date: lift.date, sport: "strength", goal: "Make nine lifts", result: { kind: "lift", id: 1 } },
  { id: 22, name: "Pool meet", date: swim.date, sport: "swimming", goalTimeSeconds: 1080, result: { kind: "activity", id: 1 } },
]

test("history matches same-numbered workouts across sports by explicit link, orders and filters on the logged date", () => {
  const history = raceHistory(today, events, [run], [lift], [swim])
  assert.deepEqual(history.races.map(r => r.event.name), ["New Year 10K", "Pool meet", "Winter championship"])
  const filtered = filterRaceHistory(history, { ...all, year: "2026" })
  assert.equal(filtered.races.length, 2)
  assert.equal(filtered.races[0].difference, "0:50 under goal")
  assert.equal(filtered.races[1].difference, "Right on goal")
  assert.equal(filtered.races[1].pace, "1:48 /100 yd")
  assert.equal(filtered.races[1].distance, "1,000 yd")
  assert.equal(filterRaceHistory(history, { sport: "run", year: "2025" }).races.length, 0)
  assert.equal(filterRaceHistory(history, { sport: "strength", year: "2025" }).races[0].event.goal, "Make nine lifts")
  assert.equal(history.missing.length, 0)
})

test("count only timed goals with a finish, including ties, and reflect edits without assuming a written goal was met", () => {
  const edited = { ...run, durationSeconds: 3665 }
  const history = raceHistory(today, events, [edited], [lift], [swim])
  const { races, met, timed } = filterRaceHistory(history, all)
  assert.equal(races.length, 3)
  assert.equal(met, 1)
  assert.equal(timed, 2)
  assert.equal(races[0].difference, "0:15 over goal")
  assert.equal(races[2].difference, "")
  const untimed = raceHistory(today, events, [], [], [{ ...swim, durationMinutes: 0 }])
  assert.equal(filterRaceHistory(untimed, all).timed, 0)
})

test("unlinked races stay visible without guessed goals, missing past events stay separate, future and ordinary sessions stay out", () => {
  const future = "2026-01-03"
  const past = { date: "2025-12-31", sport: "run", id: 9, goalTimeSeconds: 3600 }
  const history = raceHistory(today, [...events, past, { ...past, date: today }, { ...past, date: future }],
    [{ ...run, eventId: null }, { ...run, id: 7, date: future }, { ...run, id: 2, type: "Easy" }],
    [{ ...lift, competition: false }, { ...lift, date: future }],
    [{ ...swim, competition: false }, { ...swim, date: future }])
  assert.equal(history.races.length, 1)
  assert.equal(history.races[0].event, undefined)
  assert.equal(history.races[0].difference, "")
  assert.deepEqual(history.missing, [past])
  assert.equal(filterRaceHistory(history, { ...all, sport: "strength" }).missing.length, 0)
  assert.equal(filterRaceHistory(history, all).timed, 0)
  assert.deepEqual(raceHistory(today, [], [], [], []), { races: [], missing: [] })
})

test("full history includes older races, repeated races on one day and a track meet with no session time", () => {
  const runs = Array.from({ length: 75 }, (_, i) => ({ ...run, eventId: null, id: i + 1, date: "2018-11-04" }))
  const meet = { ...base, activityType: "track", competition: true, results: [{ event: "100m", value: 11.92, timing: "gates" }],
    durationSeconds: null, durationMinutes: 0 }
  const history = raceHistory(today, [], runs, [], [meet])
  assert.equal(new Set(history.races.map(row => row.key)).size, 76)
  assert.match(history.races[0].workout.summary, /11\.92/)
  assert.equal(history.races[0].finish, "")
  assert.equal(filterRaceHistory(history, { sport: "run", year: "2018" }).races.length, 75)
})

test("editing a result returns to the same filters and ignores unrecognized URL values", () => {
  const filters = { sport: "swimming", year: "2026" }
  const url = editRaceUrl({ kind: "activity", id: 99 }, filters)
  assert.equal(url, "/activities/activity/99/edit?from=races&sport=swimming&year=2026")
  assert.equal(raceHistoryUrl(raceFilters(new URLSearchParams(url.split("?")[1]))), "/prs?tab=races&sport=swimming&year=2026")
  assert.equal(raceHistoryUrl(raceFilters(new URLSearchParams("year=24&sport=bad&next=/elsewhere"))), "/prs?tab=races")
})

test("an untimed competition keeps its result and goal without scoring the missing finish", () => {
  const event = { ...events[1], sport: null, goalTimeSeconds: 7200 }
  const untimed = { ...lift, durationSeconds: null }
  const history = raceHistory(today, [event, events[0]], [run], [untimed], [])
  const { races, timed, met } = filterRaceHistory(history, all)
  assert.equal(timed, 1)
  assert.equal(met, 1)
  assert.equal(races[0].status, "0:50 under goal")
  assert.equal(races[1].event.goalTimeSeconds, 7200)
  assert.equal(races[1].status, "No finish time")
  assert.equal(races[1].delta, null)
  assert.equal(raceHistory(today, events, [], [untimed], []).races[0].status, "Written goal")
  assert.equal(raceHistory(today, [{ ...event, goalTimeSeconds: null, goal: null }], [], [untimed], []).races[0].status, "No time goal")
  assert.equal(raceHistory(today, [], [], [untimed], []).races[0].status, "No event linked")
})
