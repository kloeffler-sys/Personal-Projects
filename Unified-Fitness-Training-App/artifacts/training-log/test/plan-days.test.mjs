import test from "node:test"
import assert from "node:assert/strict"
import { addDays, eventFields, programmingWindow, sessionSchema, weekOf, workoutTypes } from "../../../lib/planning/src/index.ts"
import {
  addSessionToDay, changeRunType, changeSessionSport, copyWeek, duplicateSession, firstInvalidSession, plannedDetails,
  canAddEvent, eventSession, nextUnscheduledDay, scheduleCells, scheduleEvents, selectedDay, sessionErrors, sessionsForDay, toggleRestDay, weekHeaders,
} from "../src/lib/plan-days.ts"
import { weekTotals } from "../src/lib/plan-volume.ts"

const windowFor = (today, interval = "weeks", weeks = 1) =>
  programmingWindow("2026-03-04", "2026-05-31", today, { interval, weeks })

const marathon = Object.freeze({
  id: 42, date: "2026-03-08", name: "Spring Marathon", sport: "run", startTime: "07:15",
  distanceMeters: 42195, distanceUnit: "km", goalTimeSeconds: 12601, goal: "Finish strong",
  location: "City park", notes: "Private notes",
})

test("the event grid follows both window edges, the local day, cadence and calendar edits", () => {
  const date = "2026-03-04"
  const range = windowFor(date)
  const races = ["2026-03-03", date, range.to, "2026-03-11", "2026-03-29"].map((date, id) => ({ ...marathon, date, id }))
  const days = window => [...scheduleEvents(window, races).keys()]
  assert.deepEqual(days(range), [date, "2026-03-10"])
  assert.deepEqual(days(windowFor("2026-03-05")), ["2026-03-10", "2026-03-11"])
  assert.deepEqual(days(windowFor(date, "weeks", 2)), [date, "2026-03-10", "2026-03-11"])
  assert.deepEqual(days(windowFor(date, "month")), [date, "2026-03-10", "2026-03-11", "2026-03-29"])
  const moved = { ...marathon, date: range.to }
  assert.deepEqual([...scheduleEvents(range, [moved])], [[range.to, [moved]]])
  assert.equal(scheduleEvents(range, []).size, 0)
})

test("Save day skips races without creating a session or disturbing a saved rest day", () => {
  const range = windowFor("2026-03-04")
  const sessions = Object.freeze([])
  const rest = Object.freeze(["2026-03-09"])
  const events = scheduleEvents(range, [marathon, { ...marathon, date: rest[0] }])
  assert.equal(nextUnscheduledDay(range, sessions, "2026-03-07", rest, events.keys()), range.to)
  assert.equal(nextUnscheduledDay(range, sessions, "2026-03-07", [], events.keys()), range.to)
  assert.equal(nextUnscheduledDay(range, sessions, "2026-03-07", rest), marathon.date)
  assert.deepEqual(toggleRestDay(rest, rest[0], sessions), [])
  assert.deepEqual(rest, ["2026-03-09"])
  assert.deepEqual(sessions, [])
})

test("two events on one day match race sessions by name, a single event accepts a renamed race", () => {
  const second = { ...marathon, id: 43, name: "Relay" }
  const events = scheduleEvents(windowFor("2026-03-04"), [marathon, second]).get(marathon.date)
  assert.deepEqual(events, [marathon, second])
  const session = eventSession(marathon, false).session
  assert.equal(canAddEvent(marathon, events, [{ ...session, competition: false }]), true)
  assert.equal(canAddEvent(marathon, events, [{ ...session, date: "2026-03-10" }]), true)
  assert.equal(canAddEvent(marathon, events, [session]), false)
  assert.equal(canAddEvent(second, events, [session]), true)
  assert.equal(canAddEvent(second, [second], [session]), false)
})

test("only adding a race includes its distance and rounded-up minutes in the week's plan", () => {
  const totals = sessions => ["miles", "minutes", "sessions"].map(m =>
    weekTotals(sessions, "run", m, "2026-03-02").total)
  const draft = []
  const { session } = eventSession(marathon, false)
  assert.deepEqual(totals(draft), [0, 0, 0])
  assert.deepEqual(session, {
    title: marathon.name, date: marathon.date, sport: "run", competition: true,
    time: "07:15", distanceMiles: 26.22, durationMinutes: 211,
  })
  draft.push({ ...session, id: crypto.randomUUID() })
  assert.deepEqual(totals(draft), [26.22, 211, 1])
  for (const [group, followers] of [[true, 0], [false, 3], [true, 2]]) {
    const race = eventSession(marathon, group, followers)
    assert.equal(race.shared, true)
    assert.deepEqual(Object.keys(race.session).sort(), ["competition", "date", "distanceMiles", "sport", "time", "title"])
    assert.deepEqual(totals([race.session]), [26.22, 0, 1])
  }
})

test("event activities become editable competition sessions with supported fields only", () => {
  for (const sport of [...workoutTypes, null]) {
    const fields = eventFields(sport)
    const race = { ...marathon, sport, distanceMeters: fields.distance ? 5000 : null, goalTimeSeconds: fields.time ? 61 : null }
    const { session } = eventSession(race, false)
    assert.equal(session.sport, sport ?? "sports")
    assert.equal(session.competition, true)
    assert.equal(session.durationMinutes, fields.time ? 2 : undefined)
    assert.equal(session.distanceMiles, ["run", "cycling", "swimming", "hiking", "skiing"].includes(sport) ? 3.11 : undefined)
    if (!sport) assert.deepEqual([session.sportType, session.sportName], ["other", "Multi-sport"])
    const draft = { ...session, id: crypto.randomUUID() }
    assert.deepEqual(sessionSchema.parse(draft), draft)
  }
  const empty = { name: marathon.name, date: marathon.date, sport: "run" }
  assert.deepEqual(eventSession(empty, false).session, {
    title: marathon.name, date: marathon.date, sport: "run", competition: true,
  })
})

test("multi-day race goals fit on competition sessions without changing ordinary limits", () => {
  const { session } = eventSession({ ...marathon, distanceMeters: 99999999.99, goalTimeSeconds: 359999 }, false)
  const race = { ...session, id: crypto.randomUUID() }
  assert.deepEqual([race.distanceMiles, race.durationMinutes], [62137.12, 6000])
  assert.deepEqual(sessionSchema.parse(race), race)
  assert.equal(firstInvalidSession([race]), undefined)
  for (const invalid of [
    { ...race, durationMinutes: 6001 }, { ...race, distanceMiles: 62137.13 },
    { ...race, durationMinutes: 1441, distanceMiles: 1, competition: false },
    { ...race, durationMinutes: 1, distanceMiles: 1000, competition: false },
  ]) {
    assert.equal(sessionSchema.safeParse(invalid).success, false)
    assert.ok(firstInvalidSession([invalid]))
  }
  const tiny = eventSession({ ...marathon, distanceMeters: 1 }, false)
  assert.equal(tiny.session.distanceMiles, undefined)
  assert.match(tiny.notice, /rounds to 0/)
})

test("Schedule opens on the later of the start and today, retaining the choice only while in range", () => {
  const future = windowFor("2026-02-15")
  assert.equal(selectedDay(future), "2026-03-04")
  const progress = windowFor("2026-03-09")
  assert.equal(selectedDay(progress), "2026-03-09")
  assert.equal(selectedDay(progress, future.from), progress.from)
  assert.equal(selectedDay(progress, progress.to), progress.to)
  assert.equal(selectedDay(windowFor("2026-03-09", "month"), progress.to), progress.to)
  assert.equal(selectedDay(windowFor("2026-03-09", "day"), progress.to), progress.from)
})

test("Save day skips every occupied date, including completed and skipped sessions, without wrapping", () => {
  const range = windowFor("2026-03-04")
  const sessions = [
    { date: "2026-03-08", status: "skipped" },
    { date: "2026-03-06", status: "planned" },
    { date: "2026-03-07", status: "completed" },
    { date: "2026-03-06" },
    { date: "2026-03-10" },
  ]
  assert.equal(nextUnscheduledDay(range, sessions, "2026-03-04"), "2026-03-05")
  assert.equal(nextUnscheduledDay(range, sessions, "2026-03-05"), "2026-03-09")
  assert.equal(nextUnscheduledDay(range, sessions, "2026-03-09"), undefined)
  assert.equal(nextUnscheduledDay(range, [], "2026-03-09"), range.to)
  assert.equal(nextUnscheduledDay(range, [], range.to), undefined)
})

test("Save day stays within the window even when dates change or the plan has ended", () => {
  const range = windowFor("2026-03-05", "day")
  assert.equal(nextUnscheduledDay(range, [], "2026-03-01"), range.from)
  assert.equal(nextUnscheduledDay(range, [], range.from), undefined)
  assert.equal(nextUnscheduledDay(range, [], "2026-03-07"), undefined)
  assert.equal(nextUnscheduledDay(windowFor("2026-06-01"), [], "2026-05-20"), undefined)
})

test("Save day advances calendar dates across month ends and DST changes", () => {
  for (const [from, to] of [
    ["2026-03-31", "2026-04-01"], ["2026-04-05", "2026-04-06"],
    ["2026-09-27", "2026-09-28"], ["2026-11-01", "2026-11-02"],
  ]) assert.equal(nextUnscheduledDay({ from, to }, [], from), to)
})

test("grid and Copy week headers rotate together across New Year and clock changes", () => {
  const dates = ["2026-03-04", "2026-04-01", "2026-09-23", "2026-10-28", "2026-12-30"]
  for (const [firstDay, labels, leading] of [
    [1, "Mon Tue Wed Thu Fri Sat Sun", 2],
    [0, "Sun Mon Tue Wed Thu Fri Sat", 3],
    [6, "Sat Sun Mon Tue Wed Thu Fri", 4],
  ]) {
    for (const from of dates) {
      const first = weekOf(from, firstDay)
      assert.equal(weekHeaders(first).join(" "), labels)
      const cells = scheduleCells({ from, to: addDays(from, 13) }, firstDay)
      assert.deepEqual(cells.slice(0, leading), Array(leading).fill(null))
      for (let i = 0; i < 14; i++) {
        assert.equal(cells[leading + i], addDays(from, i))
        assert.equal(weekOf(cells[leading + i], firstDay), addDays(first, Math.floor((leading + i) / 7) * 7))
      }
    }
  }
})

test("calendar cells start on Monday and align weekday columns across DST, month and year boundaries", () => {
  const cells = scheduleCells(windowFor("2026-03-04"))
  assert.deepEqual(cells, [null, null, "2026-03-04", "2026-03-05", "2026-03-06", "2026-03-07", "2026-03-08", "2026-03-09", "2026-03-10"])
  assert.deepEqual(scheduleCells(windowFor("2026-03-08", "day")), [...Array(6).fill(null), "2026-03-08"])
  assert.deepEqual(scheduleCells(windowFor("2026-03-09", "day")), ["2026-03-09"])
  assert.equal(scheduleCells({ from: "2026-12-30", to: "2027-01-04" })[7], "2027-01-04")
  assert.deepEqual(scheduleCells(windowFor("2026-06-01")), [])
})

test("selecting dates creates nothing and three additions stay on that day without replacing existing entries", () => {
  const range = windowFor("2026-03-04")
  const previous = Object.freeze({ date: "2026-03-02", title: "Prior", sport: "strength", id: crypto.randomUUID() })
  const original = Object.freeze([previous])
  for (const day of [range.from, range.to, "2026-03-07"]) {
    assert.deepEqual(sessionsForDay(original, selectedDay(range, day)), [])
  }
  assert.deepEqual(original, [previous])
  const date = selectedDay(range, "2026-03-06")
  let sessions = original
  for (let count = 1; count <= 3; count++) {
    sessions = addSessionToDay(sessions, date, "run", crypto.randomUUID())
    assert.equal(sessionsForDay(sessions, date).length, count)
    assert.equal(sessionsForDay(sessions, range.from).length, 0)
    assert.equal(sessions[0], previous)
    assert.equal(sessions.at(-1).title, "Run")
    assert.equal(sessionSchema.safeParse(sessions.at(-1)).success, true)
  }
  const moved = sessions.map((s, index) => index === 1 ? { ...s, date: range.to } : s)
  assert.equal(selectedDay(range, date), date)
  assert.equal(sessionsForDay(moved, date).length, 2)
  assert.equal(sessionsForDay(moved, range.to).length, 1)
})

test("changing activity updates a default session name and respects custom or intentionally cleared names", () => {
  const [session] = addSessionToDay([], "2026-03-08", "swimming", crypto.randomUUID())
  assert.equal(session.title, "Swim")
  const ride = changeSessionSport(session, "cycling")
  assert.equal(ride.title, "Bike")
  assert.equal(ride.sport, "cycling")
  assert.equal(ride.id, session.id)
  for (const title of ["Recovery intervals", ""]) {
    assert.equal(changeSessionSport({ ...ride, title }, "strength").title, title)
  }
})

const [newRun] = addSessionToDay([], "2026-03-04", "run", crypto.randomUUID())
const tempo = { ...changeRunType(newRun, "Tempo"), time: "07:30", durationMinutes: 45,
  notes: "Warm up first", distanceMiles: 5, treadmill: true, inclinePercent: 2, competition: true }

test("the automatic name follows type changes until the athlete names the session", () => {
  assert.equal(newRun.runType, "Easy")
  assert.equal(tempo.title, "Tempo run")
  assert.equal(changeRunType(tempo, "Long Run").title, "Long run")
  assert.equal(changeRunType(tempo, "Trail", true).title, "Tempo run")
  for (const title of ["Hill repeats", ""]) {
    assert.equal(changeRunType({ ...tempo, title }, "Interval").title, title)
  }
})

test("the editor clears incompatible fields without dropping competition or other details", () => {
  assert.equal(plannedDetails(tempo), "Run · Tempo · Treadmill 2% · 5 mi · 45 min")
  assert.equal(plannedDetails({ ...tempo, inclinePercent: 0 }, false), "Run · Tempo · Treadmill 0%")
  const bike = changeSessionSport(tempo, "cycling")
  assert.equal(plannedDetails(bike), "Bike · 5 mi · 45 min")
  for (const sport of ["strength", "cycling", "swimming", "elliptical", "stairmaster", "sauna"]) {
    const next = changeSessionSport(tempo, sport)
    for (const field of ["runType", "treadmill", "inclinePercent"]) assert.ok(!(field in next))
    assert.equal("distanceMiles" in next, sport !== "strength" && sport !== "sauna")
    assert.equal(next.competition, true)
    assert.equal(next.notes, tempo.notes)
    assert.equal(changeSessionSport(next, "run").runType, "Easy")
  }
})

test("duplicate inserts a fresh schedule entry and leaves completed, skipped and out-of-window originals intact", () => {
  for (const status of ["planned", "completed", "skipped"]) {
    const source = Object.freeze({ ...tempo, id: crypto.randomUUID(), status, workout: { workoutId: 7 }, skipReason: "Rest", planId: 10 })
    const before = Object.freeze([newRun, source, { ...newRun, id: crypto.randomUUID() }])
    const id = crypto.randomUUID()
    const copy = duplicateSession(before, source.id, id)
    assert.deepEqual(copy, [newRun, source, { ...tempo, id }, before[2]])
    assert.equal(copy[1], source)
    assert.equal(copy[3], before[2])
    assert.deepEqual(sessionSchema.parse(copy[2]), copy[2])
    const selected = "2026-04-05"
    assert.deepEqual(duplicateSession(before, source.id, id, selected)[2], { ...tempo, id, date: selected })
    assert.equal(duplicateSession(before, "missing", id), before)
  }
})

const weekOptions = {
  sourceStart: "2026-03-02", weeks: 1, mode: "add", window: windowFor("2026-03-09", "weeks", 4),
  planEnd: "2026-05-31", newId: () => crypto.randomUUID(),
}
const mixedWeek = [
  { ...tempo, date: "2026-03-02", competition: false },
  { id: crypto.randomUUID(), date: "2026-03-04", sport: "strength", title: "Legs", time: "18:00" },
  { id: crypto.randomUUID(), date: "2026-03-06", sport: "cycling", title: "Hills", distanceMiles: 20 },
  { ...newRun, id: crypto.randomUUID(), date: "2026-03-08", title: "Spring 10K", competition: true },
].map(Object.freeze)

test("Copy previous week, rest days and totals use the chosen seven days", () => {
  for (const firstDay of [0, 1, 6]) {
    const from = weekOf("2026-03-10", firstDay)
    const sourceStart = weekOf(from, firstDay, 1)
    const sessions = [-1, 0, 6, 7, 14].map(offset => ({
      ...newRun, id: crypto.randomUUID(), date: addDays(sourceStart, offset), distanceMiles: offset + 2,
    }))
    const result = copyWeek(sessions, {
      ...weekOptions, mode: "replace", sourceStart, window: { from, to: addDays(from, 13) },
      restDays: [addDays(sourceStart, 1), addDays(from, 2)],
    })
    assert.equal(result.copied, 2)
    assert.deepEqual(result.sessions.slice(-2).map(s => s.date), [from, addDays(from, 6)])
    assert.deepEqual(result.restDays, [addDays(sourceStart, 1), addDays(from, 1)])
    assert.equal(weekTotals(result.sessions, "run", "miles", from).total, 10)
    assert.equal(weekTotals(result.sessions, "run", "miles", addDays(from, 7)).total, 16)
  }
})

test("copy week repeats all fields and weekdays across Chicago DST, including sessions before the window", () => {
  const previousSunday = { ...newRun, id: crypto.randomUUID(), date: "2026-03-01" }
  const nextMonday = { ...newRun, id: crypto.randomUUID(), date: "2026-03-09" }
  const before = Object.freeze([previousSunday, ...mixedWeek, nextMonday])
  const { sessions, copied, skipped } = copyWeek(before, weekOptions)
  assert.equal(copied, 4)
  assert.equal(skipped, 0)
  assert.equal(sessions.length, before.length + 4)
  before.forEach((s, i) => assert.equal(sessions[i], s))
  assert.equal(new Set(sessions.map(s => s.id)).size, sessions.length)
  const dates = ["2026-03-09", "2026-03-11", "2026-03-13", "2026-03-15"]
  sessions.slice(before.length).forEach((s, i) => {
    assert.deepEqual(s, { ...mixedWeek[i], id: s.id, date: dates[i] })
    assert.deepEqual(sessionSchema.parse(s), s)
  })
})

test("three weeks of fresh planned sessions carry no outcomes, links or skip reasons across Auckland DST", () => {
  const before = [
    { ...tempo, date: "2026-03-30", status: "completed", workout: { workoutId: 7 }, planId: 3 },
    { ...newRun, id: crypto.randomUUID(), date: "2026-04-05", status: "skipped", skipReason: "Rest" },
  ]
  const { sessions, copied, skipped } = copyWeek(before, {
    ...weekOptions, sourceStart: "2026-03-30", weeks: 3, window: windowFor("2026-04-06", "weeks", 3),
  })
  assert.equal(copied, 6)
  assert.equal(skipped, 0)
  assert.equal(new Set(sessions.map(s => s.id)).size, 8)
  const dates = ["2026-04-06", "2026-04-12", "2026-04-13", "2026-04-19", "2026-04-20", "2026-04-26"]
  sessions.slice(2).forEach((s, i) => {
    assert.deepEqual(s, { ...(i % 2 ? newRun : tempo), id: s.id, date: dates[i] })
  })
})

test("copy week counts dates before and after the window and after the plan end, issuing IDs only for copies", () => {
  for (const limits of [{ window: windowFor("2026-03-11", "weeks", 1), planEnd: "2026-03-13" },
    { window: { from: "2026-03-11", to: "2026-03-13" } }]) {
    const issuedFor = []
    const result = copyWeek(mixedWeek, {
      ...weekOptions, ...limits, newId: source => { issuedFor.push(source.id); return crypto.randomUUID() },
    })
    assert.equal(result.copied, 2)
    assert.equal(result.skipped, 2)
    assert.deepEqual(issuedFor, [mixedWeek[1].id, mixedWeek[2].id])
    assert.deepEqual(result.sessions.slice(-2).map(s => s.date), ["2026-03-11", "2026-03-13"])
  }
})

test("replace edits only planned sessions in writable destination weeks and preserves saved outcomes by identity", () => {
  const entry = (date, fields = {}) => Object.freeze({ ...newRun, date, id: crypto.randomUUID(), ...fields })
  const savedLift = Object.freeze(changeSessionSport(entry("2026-03-11"), "strength"))
  const savedSkip = entry("2026-03-12")
  const kept = [
    ...mixedWeek, entry("2026-03-09"), entry("2026-03-10", { status: "completed" }),
    savedLift, savedSkip, entry("2026-03-13", { status: "skipped" }),
    entry("2026-03-14", { workout: { workoutId: 4 } }), entry("2026-03-15"), entry("2026-03-16"),
  ]
  const before = Object.freeze([...kept, entry("2026-03-10", { status: "planned" }), entry("2026-03-14")])
  const saved = new Map([
    [savedLift.id, { ...savedLift, status: "completed", workout: { workoutId: 2 } }],
    [savedSkip.id, { ...savedSkip, status: "skipped" }],
  ])
  const result = copyWeek(before, { ...weekOptions, mode: "replace", saved,
    window: { from: "2026-03-10", to: "2026-03-16" }, planEnd: "2026-03-14" })
  assert.equal(result.copied, 2)
  assert.equal(result.skipped, 2)
  assert.equal(result.sessions.length, kept.length + 2)
  kept.forEach((s, i) => assert.equal(result.sessions[i], s))
})

test("replace leaves an existing week intact if no source sessions fit that week", () => {
  const monday = { ...newRun, id: crypto.randomUUID(), date: "2026-03-16" }
  const sunday = mixedWeek[3]
  const options = { ...weekOptions, mode: "replace", weeks: 2, window: windowFor("2026-03-10", "weeks", 1) }
  const result = copyWeek([sunday, monday], options)
  assert.equal(result.copied, 1)
  assert.equal(result.skipped, 1)
  assert.equal(result.sessions[1], monday)
  assert.equal(result.sessions[2].date, "2026-03-15")
  assert.deepEqual(copyWeek([monday], options), { sessions: [monday], restDays: [], copied: 0, skipped: 0 })
})

test("replace across four weeks preserves planned sessions after the last destination", () => {
  const source = mixedWeek[0]
  const destinations = ["2026-03-09", "2026-03-16", "2026-03-23", "2026-03-30"]
  const planned = [...destinations, "2026-04-06"].map(date => ({ ...newRun, id: crypto.randomUUID(), date }))
  const result = copyWeek([source, ...planned], {
    ...weekOptions, weeks: 4, mode: "replace", window: windowFor("2026-03-09", "month"),
  })
  assert.equal(result.copied, 4)
  assert.equal(result.skipped, 0)
  assert.deepEqual(result.sessions.slice(0, 2), [source, planned.at(-1)])
  assert.deepEqual(result.sessions.slice(2).map(s => s.date), destinations)
})

test("save recovery finds the first bad session and field, including a session on a different day", () => {
  const [session] = addSessionToDay([], "2026-03-04", "run", crypto.randomUUID())
  const invalid = { ...session, id: crypto.randomUUID(), date: "2026-03-09", title: "  ", durationMinutes: -1 }
  assert.deepEqual(firstInvalidSession([session, invalid]), { session: invalid, field: "title" })
  for (const field of ["distanceMiles", "inclinePercent"]) {
    const bad = { ...tempo, [field]: -1 }
    assert.deepEqual(firstInvalidSession([session, bad]), { session: bad, field })
  }
  for (const durationMinutes of [0, -1, 0.5, 1800]) {
    const bad = { ...invalid, title: "Run", durationMinutes }
    assert.ok(sessionErrors(bad).durationMinutes)
    assert.deepEqual(firstInvalidSession([session, bad]), { session: bad, field: "durationMinutes" })
  }
  for (const durationMinutes of [undefined, 1, 1440]) {
    assert.equal(firstInvalidSession([{ ...session, durationMinutes }]), undefined)
  }
})
