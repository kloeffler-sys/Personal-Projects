import assert from "node:assert/strict"
import test from "node:test"
import { programmingSchema, sportMatches } from "../../../lib/planning/src/index.ts"
import { canLink, matchingDates, planComparison, sessionStatus } from "../src/lib/plan-links.ts"
import { draftSchema, finishPayload, startWorkout, types } from "../src/workout/model.ts"

const ride = { sport: "cycling", title: "Easy spin", date: "2026-03-08", id: crypto.randomUUID(), durationMinutes: 45 }
const actual = { kind: "activity", workoutId: 8, date: ride.date, durationSeconds: 38 * 60 }
const plan = { planId: 12, sessionId: ride.id, title: ride.title, date: ride.date, durationMinutes: 45 }

test("only a result with a workout is completed and a skip needs no reason", () => {
  assert.equal(sessionStatus(), "planned")
  assert.equal(sessionStatus({ status: "completed", workout: null }), "planned")
  assert.equal(sessionStatus({ status: "completed", workout: actual }), "completed")
  assert.equal(sessionStatus({ status: "skipped" }), "skipped")
})

test("links require the right table and segment of timed activities", () => {
  for (const sport of types) {
    assert.equal(sportMatches(sport, "run"), sport === "run")
    assert.equal(sportMatches(sport, "lift"), sport === "strength")
    for (const type of types) assert.equal(sportMatches(sport, "activity", type),
      !["run", "strength"].includes(sport) && sport === type)
  }
})

test("matching dates include the two days either side across DST, capped at today", () => {
  assert.deepEqual(matchingDates(ride.date, "2026-03-09"), { dateFrom: "2026-03-06", dateTo: "2026-03-09" })
  const match = (date, sport = "cycling", today = "2026-03-12") => canLink(ride, { ...actual, sport, date }, today)
  for (const date of ["2026-03-06", "2026-03-08", "2026-03-10"]) assert.ok(match(date))
  for (const date of ["2026-03-05", "2026-03-11"]) assert.ok(!match(date))
  assert.ok(!match("2026-03-09", "cycling", "2026-03-08"))
  assert.ok(!match(ride.date, "swimming"))
  assert.deepEqual(matchingDates("2026-01-01", "2026-01-05"), { dateFrom: "2025-12-30", dateTo: "2026-01-03" })
})

test("actual metrics retain seconds, distance, and strength volume independent of the target", () => {
  assert.equal(planComparison(45, { ...actual, durationSeconds: 2650, distanceMiles: 5.2 }, 5),
    "Planned 5 mi · 45 min · Did 5.2 mi in 44:10")
  assert.equal(planComparison(undefined, { ...actual, durationSeconds: null, distanceMiles: 20.5 }, 20),
    "Planned 20 mi · Did 20.5 mi")
  assert.equal(planComparison(45, actual, 5), "Planned 5 mi · 45 min · Did 38 min")
  assert.equal(planComparison(45, actual), "Planned 45 min · Did 38 min")
  assert.equal(planComparison(undefined, { ...actual, durationSeconds: 3615, distanceMiles: 15 }), "Did 1:00:15 · 15 mi")
  assert.equal(planComparison(30, { ...actual, kind: "lift", durationSeconds: null, tonnage: 800 }), "Planned 30 min · Did 800 lb")
  assert.equal(planComparison(30, { ...actual, durationSeconds: null }), "Planned 30 min · Completed")
})

test("draft round trip keeps both plan IDs and the workout ID, without turning a target into actual time", () => {
  const started = startWorkout({ sport: ride.sport, plan }, 0)
  const restored = draftSchema.parse(JSON.parse(JSON.stringify(started)))
  assert.equal(restored.planId, plan.planId)
  assert.equal(restored.sessionId, plan.sessionId)
  assert.equal(restored.name, plan.title)
  const { body } = finishPayload(restored, 38 * 60 * 1000)
  assert.equal(body.clientSessionId, started.id)
  assert.equal(body.durationSeconds, actual.durationSeconds)
  assert.ok(!("planId" in body))
  assert.ok(!draftSchema.safeParse({ ...restored, sessionId: undefined }).success)
  assert.ok(draftSchema.safeParse(startWorkout({ sport: "run" })).success)
})

test("planned strength snapshots the chosen template and retains the plan title and link", () => {
  const source = { ...plan, title: "Lower body" }
  const empty = startWorkout({ sport: "strength", plan: source })
  assert.equal(empty.name, source.title)
  assert.equal(empty.exercises.length, 0)
  const template = { id: 43, name: "Legs", exercises: [
    { orderIndex: 1, exerciseName: "RDL", defaultSets: 1, defaultReps: 8, defaultWeightLbs: 75 },
    { orderIndex: 0, exerciseName: "Squat", defaultSets: 2, defaultReps: 5, defaultWeightLbs: 100 },
  ] }
  const scheduled = { ...source, templateId: template.id }
  const started = startWorkout({ plan: scheduled, template })
  template.exercises[1].defaultWeightLbs = 120
  template.exercises.pop()
  const restored = draftSchema.parse(started)
  assert.equal(restored.name, source.title)
  assert.equal(restored.planId, source.planId)
  assert.equal(restored.sessionId, source.sessionId)
  assert.deepEqual(restored.exercises.map(ex => [ex.name, ex.sets.map(s => [s.weight, s.reps, s.done])]), [
    ["Squat", [["100", "5", false], ["100", "5", false]]],
    ["RDL", [["75", "8", false]]],
  ])
  restored.exercises[0].sets[0].done = true
  assert.equal(finishPayload(restored).body.name, source.title)
  assert.equal(startWorkout({ plan: scheduled, sport: "strength" }).exercises.length, 0)
  assert.equal(startWorkout({ plan: scheduled, template: { ...template, id: 44 } }).exercises[0].name, "RDL")
  assert.equal(scheduled.templateId, 43)
})

test("session IDs cannot differ only by case and outcomes never persist in the JSON schedule", () => {
  const lower = { ...ride, id: "aaaaaaaa-1111-4444-8888-000000000000" }
  const schedule = { interval: "day", weeks: 1 }
  assert.equal(programmingSchema.safeParse({ ...schedule, sessions: [lower, { ...lower, id: lower.id.toUpperCase() }] }).success, false)
  const parsed = programmingSchema.parse({ ...schedule, sessions: [{ ...lower, status: "completed", workout: actual }] })
  assert.deepEqual(parsed.sessions, [lower])
})
