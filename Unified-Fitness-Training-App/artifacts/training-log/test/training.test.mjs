import assert from "node:assert/strict"
import test from "node:test"
import { liftingVolume, localDateInput, trainingDate } from "../src/lib/training.ts"

test("the form defaults to the local day, even near midnight", () => {
  assert.equal(localDateInput(new Date(2026, 0, 1, 0, 15)), "2026-01-01")
  assert.equal(localDateInput(new Date(2026, 11, 31, 23, 45)), "2026-12-31")
})

test("a saved day survives display in the local timezone", () => {
  for (const day of ["2026-03-08", "2026-11-01", "2026-12-15"]) {
    assert.equal(localDateInput(trainingDate(day)), day)
  }
})

test("volume follows nested edits, blank inputs, and removed sets", () => {
  const squats = Array.from({ length: 3 }, () => ({ weightLbs: 135, reps: 5 }))
  const hinges = Array.from({ length: 2 }, () => ({ weightLbs: 115, reps: 8 }))
  const exercises = [{ sets: squats }, { sets: hinges }]
  assert.equal(liftingVolume(exercises), 3865)
  squats[2].weightLbs = "145"
  assert.equal(liftingVolume(exercises), 3915)
  squats[2].reps = ""
  assert.equal(liftingVolume(exercises), 3190)
  hinges.pop()
  assert.equal(liftingVolume(exercises), 2270)
})
