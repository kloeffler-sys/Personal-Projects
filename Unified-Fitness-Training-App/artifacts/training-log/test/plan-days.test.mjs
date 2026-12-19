import test from "node:test"
import assert from "node:assert/strict"
import { programmingWindow, sessionSchema } from "../../../lib/planning/src/index.ts"
import {
  addSessionToDay, changeRunType, changeSessionSport, duplicateSession, firstInvalidSession, plannedDetails,
  scheduleCells, selectedDay, sessionErrors, sessionsForDay,
} from "../src/lib/plan-days.ts"

const windowFor = (today, interval = "weeks", weeks = 1) =>
  programmingWindow("2026-03-04", "2026-05-31", today, { interval, weeks })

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
