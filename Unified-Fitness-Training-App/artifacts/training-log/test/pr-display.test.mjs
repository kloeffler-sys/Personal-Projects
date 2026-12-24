import assert from "node:assert/strict"
import test from "node:test"
import { fastestSession, goalDeadline, goalNumbers, liftGoal, recordRows, sortedGoals } from "../src/lib/pr-display.ts"
import { measureTitle } from "../src/lib/goal-format.ts"

const today = "2026-12-23"
const run = { sport: "run", metric: "time", distanceMeters: 5000, targetValue: 1200 }
const lift = { sport: "strength", exerciseName: "Bench Press", metric: "weight", reps: 1, targetValue: 225 }

test("dated goals come first and reached goals have a separate recent-first order", () => {
  const make = (id, targetDate, reached) => ({
    ...run, id, createdAt: "2026-12-0" + id, targetDate, reached: reached && { date: reached },
  })
  const rows = [make(1), make(2, "2027-03-10"), make(3, today), make(4, today),
    make(5), make(6, null, "2026-11-02"), make(7, null, "2026-12-01")]
  const { open, reached } = sortedGoals(rows)
  assert.deepEqual(open.map(g => g.id), [4, 3, 2, 5, 1])
  assert.deepEqual(reached.map(g => g.id), [7, 6])
  assert.equal(rows[0].id, 1)
})

test("target dates use calendar days across DST and neutral wording for passed dates", () => {
  assert.equal(goalDeadline("2027-03-10", today), "By Mar 10 · 11 weeks left")
  assert.equal(goalDeadline("2026-03-09", "2026-03-08"), "By Mar 9 · 1 day left")
  assert.equal(goalDeadline("2026-11-04", "2026-10-28"), "By Nov 4 · 7 days left")
  assert.equal(goalDeadline(today, today), "By today")
  assert.match(goalDeadline("2026-12-22", today), /Target date passed/)
})

test("time goals show only the gap, while progress bars compare the relevant unit", () => {
  assert.deepEqual(goalNumbers({ ...run, best: { value: 1290 } }), { target: 1200, gap: 90, percent: null })
  assert.deepEqual(goalNumbers({ ...run, best: null }), { target: 1200, gap: null, percent: null })
  assert.equal(goalNumbers({ ...lift, best: { value: 205 } }).gap, 20)
  assert.deepEqual(goalNumbers({ ...lift, reps: 20, targetValue: 0, best: { value: 15 } }),
    { target: 20, gap: 5, percent: 75 })
  assert.deepEqual(goalNumbers({ metric: "floors", targetValue: 100, best: null }),
    { target: 100, gap: null, percent: 0 })
})

test("a lift row finds an open goal through spelling changes, preferring the same reps", () => {
  const five = { ...lift, reps: 5 }
  assert.equal(liftGoal([lift, five], "  bench  PRESS ", 5), five)
  assert.equal(liftGoal([lift], "bench PRESS", 3), lift)
  assert.equal(liftGoal([{ ...lift, reached: { value: 230 } }], "bench press", 1), undefined)
})

test("Run is ready for the first entry, other sports show only matched or targeted distances", () => {
  const empty = recordRows("run", [], [], [], today)
  assert.deepEqual(empty.general.map(row => measureTitle(row.measure)), ["Longest run"])
  assert.deepEqual(empty.timed.map(row => measureTitle(row.measure)), ["1 Mile", "2 Mile", "5K", "10K", "Half Marathon", "Marathon"])
  assert.ok([...empty.general, ...empty.timed].every(row => !row.match))
  assert.deepEqual(recordRows("swimming", [], [], [], today).timed, [])
  const target = { ...run, sport: "swimming", distanceMeters: 400 }
  const result = { ...target, source: "result", sourceId: 9, date: today, value: 120, distanceMeters: 375 }
  const { timed } = recordRows("swimming", [target], [result], [result], today)
  assert.deepEqual(timed.map(row => measureTitle(row.measure)), ["400 m", "375 m"])
  assert.equal(timed[0].goal, target)
  assert.equal(timed[1].match.sourceId, 9)
})

test("SkiErg and Ruck labels stay distinct, and swim pace uses the best session's unit", () => {
  const ski = { sport: "skiing", activityDetail: "ski-erg", distanceMeters: 500, duration: 130,
    source: "activity", sourceId: 1, date: today }
  const ruck = { ...ski, sport: "hiking", activityDetail: "ruck", distanceMeters: 9656.06, duration: 6000 }
  const swim = { ...ski, sport: "swimming", activityDetail: null, distanceMeters: 400, duration: 380, distanceUnit: "m" }
  const entries = [ski, ruck, swim]
  assert.equal(measureTitle(recordRows("skiing", [], [], entries, today).timed[0].measure), "SkiErg 500 m")
  assert.equal(measureTitle(recordRows("hiking", [], [], entries, today).timed[0].measure), "Ruck 6 mi")
  assert.equal(fastestSession(entries, "skiing", today), null)
  assert.equal(fastestSession(entries, "swimming", today).value, "1:35 /100 m")
  const yards = { ...swim, distanceUnit: "yd", distanceMeters: 365.76, duration: 320 }
  assert.equal(fastestSession([...entries, yards], "swimming", today).value, "1:20 /100 yd")
})
