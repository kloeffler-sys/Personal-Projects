import assert from "node:assert/strict"
import test from "node:test"
import { enteredTargets, setTarget, suggestedSports, targetRows, targetSummary } from "../src/lib/volume-draft.ts"

test("suggestions combine the primary sport and focus without double counting", () => {
  assert.deepEqual(suggestedSports(["Hypertrophy", "Strength"], "running"), ["run", "strength"])
  assert.deepEqual(suggestedSports(["Endurance"], "hybrid"), ["run", "strength"])
  assert.deepEqual(suggestedSports(["Speed"], "general"), [])
})

test("a draft keeps unset units, saves explicit zeroes and drops deselected sports", () => {
  const rows = targetRows(["run", "strength", "cycling"], [])
  assert.deepEqual(rows.map(t => t.metric), ["miles", "sessions", "minutes"])
  const target = { sport: "cycling", metric: "miles", value: 0 }
  const edited = setTarget(rows, target)
  assert.deepEqual(enteredTargets(edited), [target])
  assert.deepEqual(enteredTargets(targetRows(["strength"], edited)), [])
  assert.deepEqual(enteredTargets(setTarget(edited, { ...target, value: null })), [])
})

test("a summary collapses repeated estimates and marks a change of unit", () => {
  const values = [15, 15, 30].map(value => ({ sport: "run", metric: "miles", value }))
  assert.equal(targetSummary(values), "15 → 30 mi/wk")
  assert.equal(targetSummary([...values, { sport: "run", metric: "minutes", value: 90 }]), "15 → 30 mi → 90 min/wk")
})
