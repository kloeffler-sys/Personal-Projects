import test from "node:test"
import assert from "node:assert/strict"
import { programmingSchema } from "@workspace/planning"
import {
  addSessionToDay, clearOccupiedRestDays, copyWeek, duplicateSession, nextUnscheduledDay, toggleRestDay,
} from "../src/lib/plan-days.ts"
import { draftKey, hasEditsOutsideWindow, planRevision } from "../src/lib/plan-draft.ts"
import { todaysPlan } from "../src/lib/today.ts"

const date = d => "2027-01-" + String(d).padStart(2, "0")
const monday = date(4), tuesday = date(5), wednesday = date(6)
const schedule = { interval: "weeks", weeks: 2, sessions: [] }
const range = { from: monday, to: date(17) }
const run = d => addSessionToDay([], d, "run", crypto.randomUUID())[0]

test("Save day skips rest days and occupied dates, stops at the end and never marks an empty day", () => {
  const sessions = [run(wednesday)]
  const rest = toggleRestDay([], tuesday, sessions)
  assert.deepEqual(toggleRestDay(rest, wednesday, sessions), rest)
  assert.equal(nextUnscheduledDay(range, sessions, monday, rest), date(7))
  assert.equal(nextUnscheduledDay(range, [], monday, [tuesday, wednesday, date(7)]), date(8))
  assert.equal(nextUnscheduledDay(range, sessions, date(15), [date(16), date(17)]), undefined)
  assert.deepEqual(toggleRestDay(rest, tuesday, sessions), [])
  assert.deepEqual(rest, [tuesday])
})

test("adding, moving, duplicating and accepting scanned sessions permanently remove marks on their dates", () => {
  const source = run(monday)
  for (const next of [
    addSessionToDay([source], tuesday, "run", crypto.randomUUID()),
    [{ ...source, date: tuesday }],
    duplicateSession([source], source.id, crypto.randomUUID(), tuesday),
    [source, { id: crypto.randomUUID(), date: tuesday, sport: "mobility", title: "Yoga" }],
  ]) {
    const marks = clearOccupiedRestDays([tuesday, wednesday], next)
    assert.deepEqual(marks, [wednesday])
    assert.deepEqual(clearOccupiedRestDays(marks, []), [wednesday])
  }
})

test("copy week adds marks only on empty days and replaces marks without disturbing outcomes", () => {
  const options = { sourceMonday: monday, weeks: 1, window: range, planEnd: range.to, newId: () => crypto.randomUUID(),
    restDays: [tuesday, wednesday, date(7), date(11), date(15)] }
  const sessions = [run(monday), run(date(12)), { ...run(date(13)), status: "completed" }, { ...run(date(14)), status: "skipped" }]
  const add = copyWeek(sessions, { ...options, mode: "add" })
  assert.deepEqual(add.restDays, [tuesday, wednesday, date(7), date(15)])
  assert.equal(add.copied, 1)
  const replace = copyWeek(sessions, { ...options, mode: "replace" })
  assert.deepEqual(replace.restDays, [tuesday, wednesday, date(7), date(12)])
  assert.deepEqual(replace.sessions.map(s => s.date), [monday, date(13), date(14), date(11)])
  assert.deepEqual(copyWeek([run(monday)], { ...options, mode: "add" }).restDays,
    [tuesday, wednesday, date(7), date(12), date(13), date(14), date(15)])
  assert.deepEqual(copyWeek([], { ...options, mode: "replace" }).restDays, options.restDays)
})

test("partial weeks receive rest days even when only the following week can fit a session", () => {
  const options = { sourceMonday: monday, weeks: 2, window: { from: date(14), to: date(24) },
    planEnd: date(24), newId: () => crypto.randomUUID(), restDays: [date(8), date(9)] }
  for (const mode of ["add", "replace"]) {
    const result = copyWeek([run(monday), run(date(16))], { ...options, mode })
    assert.deepEqual(result.sessions.map(s => s.date), [monday, date(16), date(18)])
    assert.deepEqual(result.restDays, [date(8), date(9), date(15), date(22), date(23)])
    assert.equal(result.skipped, 1)
  }
})

test("rest-only edits affect the draft and window guard, with a clean baseline after saving", () => {
  const fields = { name: "Base" }
  assert.deepEqual(programmingSchema.parse(schedule), schedule)
  const initial = planRevision({ programming: schedule }, fields)
  assert.equal(initial.loadedDraft, draftKey(fields, [], []))
  assert.notEqual(initial.loadedDraft, draftKey(fields, [], [tuesday]))
  const saved = planRevision({ programming: { ...schedule, restDays: [tuesday] } }, fields)
  assert.equal(saved.loadedDraft, draftKey(fields, saved.original, saved.restDays))
  const onlyMonday = d => d === monday
  assert.equal(hasEditsOutsideWindow([], [], onlyMonday, [], [tuesday]), true)
  assert.equal(hasEditsOutsideWindow([], [], onlyMonday, saved.restDays, []), true)
  assert.equal(hasEditsOutsideWindow([], [], onlyMonday, saved.restDays, [monday, tuesday]), false)
})

test("Today recognizes marks beyond the saved window only when every active plan rests", () => {
  const plan = { startDate: monday, targetDate: range.to, programming: { ...schedule, savedOn: monday, interval: "day" } }
  const resting = { ...plan, programming: { ...plan.programming, restDays: [tuesday] } }
  assert.equal(todaysPlan([plan], monday).kind, "rest")
  assert.equal(todaysPlan([plan], tuesday).kind, "unscheduled")
  assert.equal(todaysPlan([resting], tuesday).kind, "rest")
  assert.deepEqual(todaysPlan([plan, resting], tuesday), { kind: "unscheduled", plans: [plan] })
  assert.equal(todaysPlan([resting, { ...resting, id: 2 }], tuesday).kind, "rest")
})
