import assert from "node:assert/strict"
import test from "node:test"
import { addDays } from "@workspace/planning"
import { calendarSessions, completedToday, coversToday, todaysPlan } from "../src/lib/today.ts"
import { historyItems } from "../src/workout/history.ts"

const today = "2026-03-08"
const first = {
  id: 1, name: "Base", startDate: "2026-03-02", targetDate: "2026-04-12", totalWeeks: 6,
  createdAt: new Date(2026, 1, 27, 23, 55).toISOString(),
  programming: { interval: "weeks", weeks: 1, sessions: [] },
}
const second = { ...first, id: 2, name: "Build", programming: { interval: "day", weeks: 1, sessions: [] } }
const session = (id, time, date = today) => ({ id, date, time, title: "Run", status: "planned" })
const schedule = (plan, ...sessions) => ({ ...plan, programming: { ...plan.programming, sessions } })

test("sessions across plans keep their source, with times first and untimed sessions last", () => {
  const a = schedule(first, session("A"), session("B", "23:59"), session("C", "09:00", "2026-03-07"))
  const b = schedule(second, session("D", "06:30"), session("E", "08:30", "2026-03-09"))
  const result = todaysPlan([a, b], today)
  assert.equal(result.kind, "sessions")
  assert.deepEqual(result.sessions.map(s => [s.id, s.planId, s.planName]),
    [["D", 2, "Build"], ["B", 1, "Base"], ["A", 1, "Base"]])
  assert.deepEqual(a.programming.sessions.map(s => s.id), ["A", "B", "C"])
})

test("completed and skipped sessions still appear even when nothing remains to start", () => {
  const workout = { kind: "run", workoutId: 7 }
  const plan = schedule(first, { ...session("A"), status: "skipped" },
    { ...session("B", "12:00"), status: "completed", workout })
  const result = todaysPlan([plan], today)
  assert.equal(result.kind, "sessions")
  assert.deepEqual(result.sessions.map(s => s.status), ["completed", "skipped"])
  assert.deepEqual(result.sessions[0].workout, workout)
})

test("rest lasts through the final programmed day, then the plan needs scheduling", () => {
  assert.deepEqual(todaysPlan([first], today), { kind: "rest", plans: [first] })
  assert.deepEqual(todaysPlan([first], "2026-03-09"), { kind: "unscheduled", plans: [first] })
  assert.deepEqual(todaysPlan([second], first.startDate), { kind: "rest", plans: [second] })
  assert.deepEqual(todaysPlan([second], first.targetDate), { kind: "unscheduled", plans: [second] })
})

test("free days in week eight are rest through the last scheduled day, even beyond the saved window", () => {
  const repeat = { ...first, totalWeeks: 8, targetDate: "2026-04-26", programming: {
    interval: "month", weeks: 1, savedOn: first.startDate,
    sessions: Array.from({ length: 8 }, (_, i) => session(String(i), "08:00", addDays(first.startDate, 7 * i + 5))),
    restDays: ["2026-04-26"],
  } }
  assert.equal(todaysPlan([repeat], "2026-04-24").kind, "rest")
  assert.equal(todaysPlan([repeat], "2026-04-25").kind, "sessions")
  assert.equal(todaysPlan([repeat], "2026-04-26").kind, "rest")
  assert.deepEqual(calendarSessions([repeat], "2026-04").map(s => s.date),
    ["2026-04-04", "2026-04-11", "2026-04-18", "2026-04-25"])

  const partial = { ...repeat, programming: { ...repeat.programming, restDays: ["2026-04-22"],
    sessions: repeat.programming.sessions.slice(0, -1) } }
  assert.equal(todaysPlan([partial], "2026-04-21").kind, "rest")
  assert.equal(todaysPlan([partial], "2026-04-23").kind, "unscheduled")
  const followed = { ...partial, following: { creatorName: "Sam", shareProgress: false } }
  assert.equal(todaysPlan([followed], "2026-04-21").kind, "rest")
  assert.equal(todaysPlan([followed], "2026-04-23").kind, "waiting")
})

test("a saved window moves on schedule edits but stays put on later note changes", () => {
  const plan = { ...second, updatedAt: new Date(2026, 2, 8, 23, 55).toISOString() }
  assert.equal(todaysPlan([plan], today).kind, "rest") // legacy revision
  const month = { ...plan, programming: { ...plan.programming, interval: "month", savedOn: today } }
  const edited = { ...month, updatedAt: new Date(2026, 3, 8, 0, 5).toISOString() }
  assert.equal(todaysPlan([edited], "2026-04-07").kind, "rest")
  assert.equal(todaysPlan([edited], "2026-04-08").kind, "unscheduled")
})

test("rest requires all active plans to agree and only unscheduled plans need editing", () => {
  for (const plans of [[first, second], [second, first]]) {
    assert.deepEqual(todaysPlan(plans, today), { kind: "unscheduled", plans: [second] })
    assert.deepEqual(todaysPlan(plans, first.startDate), { kind: "rest", plans })
  }
})

test("no current plan before the start, after the target or with no plans", () => {
  assert.deepEqual(todaysPlan([], today), { kind: "none" })
  assert.deepEqual(todaysPlan([first], "2026-03-01"), { kind: "none" })
  assert.deepEqual(todaysPlan([first], "2026-04-13"), { kind: "none" })
})

test("undated plans use the local creation day and full inclusive weeks across a clock change", () => {
  const plan = { ...first, startDate: null, targetDate: null, totalWeeks: 1,
    createdAt: new Date(2026, 2, 8, 0, 5).toISOString() }
  assert.equal(coversToday(plan, "2026-03-07"), false)
  assert.deepEqual(todaysPlan([plan], today), { kind: "rest", plans: [plan] })
  assert.equal(coversToday(plan, "2026-03-14"), true)
  assert.equal(coversToday(plan, "2026-03-15"), false)
})

test("completedToday filters by logged day then sorts newest first, breaking ties by ID", () => {
  const row = { date: today, createdAt: "2026-03-09T01:30:00Z", durationSeconds: 300 }
  const items = historyItems(
    [{ ...row, id: 4, setCount: 1, totalTonnage: 60, exerciseNames: ["Row"] }],
    [{ ...row, id: 8, type: "Easy", distanceMiles: 1 }],
    [{ ...row, id: 1, activityType: "cycling", createdAt: "2026-03-08T21:00:00-05:00" },
      { ...row, id: 2, activityType: "cycling", date: "2026-03-07" },
      { ...row, id: 3, activityType: "cycling", date: "2026-03-09" }],
  )
  assert.deepEqual(completedToday(items, today).map(item => item.id), [1, 8, 4])
  assert.deepEqual(completedToday(items, "2026-03-10"), [])
  assert.equal(items.length, 5)
})

test("a followed plan credits the creator and never sends the athlete to schedule it", () => {
  const copy = {...second, following:{creatorName:"Sam",shareProgress:false}}
  assert.deepEqual(todaysPlan([copy],today),{kind:"waiting",creators:["Sam"]})
  assert.deepEqual(todaysPlan([copy, {...second,id:3}],today),{kind:"unscheduled",plans:[{...second,id:3}]})
  const scheduled = todaysPlan([schedule(copy,session("S","10:00"))],today)
  assert.equal(scheduled.sessions[0].creatorName,"Sam")
  assert.equal(scheduled.sessions[0].planId,copy.id)
  assert.equal(todaysPlan([{...copy,programming:{...copy.programming,restDays:[today]}}],today).kind,"rest")
})
