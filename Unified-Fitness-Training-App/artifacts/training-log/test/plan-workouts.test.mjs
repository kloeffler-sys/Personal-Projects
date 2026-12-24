import assert from "node:assert/strict"
import test from "node:test"
import { chooseWorkout, changeSessionSport, duplicateSession, copyWeek } from "../src/lib/plan-days.ts"

const strength = { id: crypto.randomUUID(), title: "Strength", sport: "strength", date: "2027-01-04" }
const legs = { id: 9, name: "  Legs  " }
const push = { id: 10, name: "Push" }
test("choosing, switching and removing a template only updates automatic names", () => {
  const day = chooseWorkout(strength, legs)
  assert.deepEqual(day, { ...strength, title: "Legs", templateId: 9 })
  assert.deepEqual(chooseWorkout(day, null, false, legs.name), strength)
  assert.equal(chooseWorkout(day, push, false, legs.name).title, "Push")
  assert.equal(chooseWorkout(day, push, true, legs.name).title, "Legs")
  assert.equal(chooseWorkout({ ...day, title: "Race week" }, push, false, legs.name).title, "Race week")
  assert.equal(chooseWorkout(strength, { ...legs, name: " " }).title, "Strength")
  assert.equal(chooseWorkout(strength, { ...legs, name: "x".repeat(170) }).title.length, 150)
  for (const edited of [true, false]) {
    const run = changeSessionSport(day, "run", edited, legs.name)
    assert.equal("templateId" in run, false)
    assert.equal(run.title, edited ? "Legs" : "Run")
    assert.equal(chooseWorkout(run, legs), run)
  }
})

test("duplicates and week copies keep a live reference and no exercise snapshot", () => {
  const day = chooseWorkout(strength, legs)
  const copy = duplicateSession([day], day.id, crypto.randomUUID())[1]
  assert.equal(copy.templateId, 9)
  const week = copyWeek([day], { sourceMonday: day.date, mode: "add", weeks: 1, newId: () => crypto.randomUUID(),
    window: { from: day.date, to: "2027-01-17" }, planEnd: "2027-01-17" })
  assert.deepEqual(week.sessions[1], { ...day, id: week.sessions[1].id, date: "2027-01-11" })
})
