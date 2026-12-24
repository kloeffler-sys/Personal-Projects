import assert from "node:assert/strict"
import test from "node:test"
import { eventInputSchema, workoutTypes } from "@workspace/planning"
import { distanceDraft, eventDistances, eventGoal, eventGoalValues } from "../src/lib/event-goal.ts"
import { clockInputs } from "../src/lib/goal-format.ts"

test("race distance choices are the sport's standard benchmarks and start unset", () => {
  assert.deepEqual(eventDistances("run").map(p => p.label), ["1 Mile", "2 Mile", "5K", "10K", "Half Marathon", "Marathon"])
  for (const sport of [...workoutTypes, null]) {
    const options = eventDistances(sport)
    assert.equal(!!options.length, ["run", "cycling", "swimming", "rowing"].includes(sport))
    const blank = distanceDraft(sport)
    const { values } = eventGoalValues(sport, blank, clockInputs(), "")
    assert.deepEqual(values, { sport, distanceMeters: null, distanceUnit: null, goalTimeSeconds: null, goal: null })
    for (const { label, unit, meters } of options) {
      const draft = { ...blank, choice: String(meters) }
      const { values } = eventGoalValues(sport, draft, clockInputs(), "")
      assert.equal(values.distanceMeters, meters)
      assert.equal(values.distanceUnit, unit)
      assert.equal(eventGoal(values).summary, label)
      assert.equal(distanceDraft(sport, values).choice, draft.choice)
    }
  }
})

test("the same race summary covers complete, text only, timed only and empty goals", () => {
  const race = { sport: "run", distanceMeters: 42195, distanceUnit: "km", goal: "  Finish strong ", goalTimeSeconds: 12600 }
  assert.deepEqual(eventGoal(race), { summary: "Marathon · Goal 3:30:00", pace: "8:01 /mi", goal: "Finish strong" })
  assert.deepEqual(eventGoal({ sport: null, goalTimeSeconds: 3721 }), { summary: "Goal 1:02:01", pace: "", goal: "" })
  assert.deepEqual(eventGoal({ sport: "strength", goal: "Nine good lifts" }), { summary: "", pace: "", goal: "Nine good lifts" })
  assert.deepEqual(eventGoal({ sport: "run" }), { summary: "", pace: "", goal: "" })
})

test("custom distances keep the original unit and round-trip on unrelated edits", () => {
  for (const [sport, distance, unit, meters, summary] of [
    ["run", "15", "km", 15000, "15 km"], ["run", "50", "mi", 80467.2, "50 mi"],
    ["run", "5000", "m", 5000, "5,000 m"], ["rowing", "5", "km", 5000, "5 km"],
    ["swimming", "360", "yd", 329.18, "360 yd"], ["hiking", "8.65", "mi", 13920.83, "8.65 mi"],
    ["skiing", "14.567", "km", 14567, "14.567 km"],
  ]) {
    const draft = { choice: "custom", unit, distance }
    const { values, error } = eventGoalValues(sport, draft, clockInputs(), "")
    assert.equal(error, "")
    assert.equal(values.distanceMeters, meters)
    assert.equal(eventGoal(values).summary, summary)
    assert.deepEqual(distanceDraft(sport, values), draft)
  }
  const pool = { sport: "swimming", distanceMeters: 329.18, distanceUnit: "yd", goalTimeSeconds: 360 }
  assert.equal(eventGoal(pool).pace, "1:40 /100 yd")
  assert.equal(eventGoal({ ...pool, distanceMeters: 360, distanceUnit: "m" }).pace, "1:40 /100 m")
})

test("only allowed fields go to the event when changing sports and clearing values", () => {
  const draft = { choice: "custom", unit: "km", distance: "2" }
  const clock = clockInputs(600)
  for (const sport of [...workoutTypes, null]) {
    const { values, error } = eventGoalValues(sport, draft, clock, " Goal ")
    const hasDistance = ["run", "cycling", "swimming", "rowing", "skiing", "hiking"].includes(sport)
    assert.equal(error, "")
    assert.equal(values.distanceMeters, hasDistance ? 2000 : null)
    assert.equal(values.distanceUnit, hasDistance ? "km" : null)
    assert.equal(values.goalTimeSeconds, hasDistance || sport === "conditioning" || sport === null ? 600 : null)
    assert.equal(values.goal, "Goal")
    assert.ok(eventInputSchema.safeParse({ ...values, date: "2027-01-01", name: "Race" }).success)
  }
  const cleared = eventGoalValues("run", { ...draft, choice: "" }, clockInputs(), "  ")
  assert.deepEqual(cleared.values, { sport: "run", distanceMeters: null, distanceUnit: null, goalTimeSeconds: null, goal: null })
})

test("the optional clock accepts whole seconds through 99:59:59 and rejects overflowing fields", () => {
  const blank = distanceDraft("run")
  for (const seconds of [null, 1, 59, 60, 359999]) {
    const { values, error } = eventGoalValues("run", blank, clockInputs(seconds), "")
    assert.equal(error, "")
    assert.equal(values.goalTimeSeconds, seconds)
  }
  for (const clock of [["", "", "0"], ["100", "", ""], ["1", "60", ""], ["", "1", "60"], ["", "", "5.5"]]) {
    assert.ok(eventGoalValues("run", blank, clock, "").error)
  }
  for (const distance of ["0", "-1", "abc", "0.000001", "100000000"]) {
    assert.ok(eventGoalValues("run", { choice: "custom", unit: "m", distance }, clockInputs(), "").error)
  }
})
