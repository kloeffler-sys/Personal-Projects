import test from "node:test"
import assert from "node:assert/strict"
import {
  exerciseTargets, templateCounts, templateDeleteWarning, templateExercises,
  templateSetCount, templateSummary, upcomingTemplateDays,
} from "../src/lib/workout-templates.ts"

function exercise(orderIndex, exerciseName, defaultSets = 3, defaultWeightLbs = null) {
  return { exerciseName, orderIndex, defaultSets, defaultReps: 8, defaultWeightLbs }
}

test("template summaries follow exercise order, count all sets and leave cached rows unchanged", () => {
  const legs = { exercises: [exercise(2, "Leg press"), exercise(0, "Squat", 3, 185), exercise(1, " RDL ")] }
  assert.equal(templateSummary(legs), "Squat, RDL, Leg press · 9 sets")
  assert.equal(templateCounts(legs), "3 exercises · 9 sets")
  assert.equal(templateSetCount(legs), 9)
  assert.equal(templateExercises(legs)[0].exerciseName, "Squat")
  assert.equal(legs.exercises[0].exerciseName, "Leg press")
  assert.equal(exerciseTargets(legs.exercises[0]), "3 × 8")
  assert.equal(exerciseTargets(legs.exercises[1]), "3 × 8 @ 185 lbs")
  assert.equal(exerciseTargets(exercise(0, "Balance", 1, 0)), "1 × 8 @ 0 lbs")
  legs.exercises.push(exercise(3, "Lunge", 2))
  assert.equal(templateSummary(legs), "Squat, RDL, Leg press + 1 more · 11 sets")
  assert.equal(templateCounts({ exercises: [exercise(0, "Squat", 1)] }), "1 exercise · 1 set")
})

test("deleting a template counts unique planned dates from today across plans", () => {
  const plan = (...sessions) => ({ programming: { sessions } })
  const scheduled = (date, status = "planned", templateId = 6) => ({ date, sport: "strength", status, templateId })
  const plans = [
    plan(scheduled("2026-12-22"), scheduled("2026-12-23"), scheduled("2026-12-23"), scheduled("2026-12-24")),
    plan(scheduled("2026-12-24"), scheduled("2026-12-25", "skipped"), scheduled("2026-12-26", "completed"),
      scheduled("2026-12-27", "planned", 7), scheduled("2026-12-28")),
  ]
  const days = upcomingTemplateDays(plans, 6, "2026-12-23")
  assert.equal(days, 3)
  assert.equal(templateDeleteWarning("Legs", days), "Legs is on 3 upcoming days. They'll stay on your schedule without exercises.")
  assert.equal(templateDeleteWarning("Push", upcomingTemplateDays(plans, 7, "2026-12-23")),
    "Push is on 1 upcoming day. It'll stay on your schedule without exercises.")
  assert.equal(templateDeleteWarning("Legs", upcomingTemplateDays(plans, 6, "2026-12-29")), "")
})
