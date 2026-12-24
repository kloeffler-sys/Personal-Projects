import assert from "node:assert/strict"
import test from "node:test"
import { draftSchema, finishPayload, newExercise, newSet, startWorkout, totals } from "../src/workout/model.ts"
import { availableUndo, checkedOrder, placeSpokenSet, readSpokenSet } from "../src/workout/spoken-set.ts"

const place = (phrase, exercises, context) => placeSpokenSet(readSpokenSet(phrase), { exercises, ...context })
const ready = (...args) => {
  const result = place(...args)
  assert.equal(result.kind, "ready", args[0] + " / " + JSON.stringify(result))
  return result
}
const exercise = (name, count = 1) => newExercise(name, Array.from({ length: count }, () => newSet(135, 8)))
const done = (weight, reps) => ({ ...newSet(weight, reps), done: true })
const bench = () => exercise("Bench Press", 3)

test("equivalent set phrases accept units, commas, capitals, punctuation and dictation filler", () => {
  const one = { kind: "set", name: "", count: 1, weight: "185", reps: "5", rpe: undefined }
  for (const phrase of ["185 for 5", "5 reps at 185", "185 pounds 5 reps", "185 x 5", "185×5", "185x5",
    "UM, okay! 185 LB, 5 reps.", "one eighty five by five", "ONE HUNDRED AND EIGHTY-FIVE for FIVE"]) {
    assert.deepEqual(readSpokenSet(phrase), one, phrase)
  }
  assert.deepEqual(readSpokenSet("  Bench   Press, 185 for 5 RPE 8."), { ...one, name: "bench press", rpe: "8" })
  for (const phrase of ["3 sets of 5 at 185", "3 by 5 at 185", "three x five at one eighty five pounds"]) {
    assert.deepEqual(readSpokenSet(phrase), { ...one, count: 3 })
  }
  assert.equal(readSpokenSet("bodyweight for 12").weight, "0")
  assert.equal(readSpokenSet("pull-ups bodyweight 12 reps").reps, "12")
  assert.equal(readSpokenSet("8 reps").weight, undefined)
  assert.equal(readSpokenSet("done").kind, "set")
  assert.equal(readSpokenSet("same again").kind, "repeat")
})

test("number words from zero through 999, gym shorthand, pounds and decimals", () => {
  const small = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ")
  const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ")
  function words(n) {
    if (n < 20) return small[n]
    if (n < 100) return tens[Math.floor(n / 10) - 2] + (n % 10 ? "-" + small[n % 10] : "")
    return small[Math.floor(n / 100)] + " hundred" + (n % 100 ? " " + words(n % 100) : "")
  }
  for (let weight = 0; weight < 1000; weight++) {
    assert.equal(readSpokenSet(words(weight) + " for six").weight, String(weight), words(weight))
  }
  for (const [phrase, expected] of [["two twenty five", "225"], ["fifty two point five", "52.5"],
    ["two hundred point zero five", "200.05"], ["52.75", "52.75"], ["1,005", "1005"]]) {
    assert.equal(readSpokenSet(phrase + " for 8").weight, expected)
  }
})

test("ambiguous commands never change a row, including extra numbers, trailing words, kg and small multipliers", () => {
  const exercises = [bench()]
  const before = structuredClone(exercises)
  for (const phrase of ["185 5", "185 4 5", "185 for 5 6", "bench 185 for 5 RPE 8 9", "one two for 5"]) {
    assert.equal(place(phrase, exercises).message, "I'm not sure which number is which. Try '185 for 5'.")
  }
  for (const phrase of ["5 x 5", "10 by 3"]) assert.match(place(phrase, exercises).message, /weight/)
  assert.equal(readSpokenSet("5 lb by 5").weight, "5")
  assert.equal(readSpokenSet("10 pounds x 5").weight, "10")
  assert.equal(readSpokenSet("11 by 5").weight, "11")
  assert.equal(readSpokenSet("5 for 5").weight, "5")
  for (const phrase of ["185 kg for 5", "85 kilograms for five", "15kgs x 5"]) {
    assert.equal(place(phrase, exercises).message, "Weights are in pounds here.")
  }
  for (const phrase of ["185 for 5 bench", "five for five more", "bench 185 for 5 plus two", "0 sets of 5 at 185",
    "11 by 5 at 185", "185.123 for 5", "185 for 0", "-185 for 5", "185 for 5 RPE 11", "5.5 reps at 10"]) {
    assert.equal(place(phrase, exercises).kind, "issue", phrase)
  }
  assert.equal(readSpokenSet("10 sets of 5 at 0").count, 10)
  assert.deepEqual(exercises, before)
})

test("exact local name wins, workout precedes history, and a partial match requires every word", () => {
  const exercises = [bench(), exercise("Incline Bench Press")]
  assert.equal(ready("BENCH   press 185 for 5", exercises).preview, "Bench Press · Set 1 · 185 lb × 5")
  assert.equal(ready("bench incline 125 for 5", exercises).exercises[1].sets[0].weight, "125")
  assert.equal(ready("bench 185 for 5", [bench()], { names: ["Bench", "Barbell Bench Press"] }).newName, undefined)
  const names = ["Barbell Bench Press", "Incline Bench Press", "Bench Pull", "Bench Dip", "Wide Bench Press"]
  assert.deepEqual(place("bench 185 for 5", [], { names }), { kind: "choose", matches: names.slice(0, 4) })
  assert.equal(ready("bench 185 for 5", [], { names, choice: names[1] }).exercises[0].name, names[1])
  assert.equal(ready("bench curl 185 for 5", [], { names }).newName, "Bench curl")
})

test("matches plurals, hyphens and the four short forms without changing the stored name", () => {
  const exact = ready("pull-up bodyweight for 8", [], { names: ["Pull-Up", "Weighted Pull-Up"] })
  assert.equal(exact.exercises[0].name, "Pull-Up")
  for (const [phrase, name] of [["pull-ups bodyweight 12 reps", "Pull Up"], ["db curls 20 for 5", "Dumbbell Curl"],
    ["BB row 75 for 6", "Barbell Row"], ["ohp 65 for 6", "Overhead Press"], ["RDL 125 for 5", "Romanian Deadlift"],
    ["romanian deadlift 120 for 5", "RDL"]]) {
    const change = ready(phrase, [], { names: [name] })
    assert.equal(change.exercises[0].name, name)
    assert.equal(change.newName, undefined)
  }
})

test("known movements copy unchecked history, unknown movements require confirmation and an unnamed start needs a name", () => {
  const history = [{ exerciseName: "Reverse Lunge", sets: [{ weightLbs: 45, reps: 10 }, { weightLbs: 50, reps: 8 }] }]
  const change = ready("lunge 55 for 9", [], { history })
  assert.equal(change.newName, undefined)
  assert.deepEqual(change.exercises[0].sets.map(r => [r.done, r.weight, r.reps]), [[true, "55", "9"], [false, "50", "8"]])
  assert.equal(ready("zercher squat 90 for 5", []).newName, "Zercher squat")
  assert.match(place("185 for 5", []).message, /Name the exercise/)
})

test("done and reps-only require the existing values and preserve effort", () => {
  assert.match(place("same again", [bench()]).message, /Log a set first/)
  assert.match(place("done", [newExercise("Curl")]).message, /weight and reps/)
  assert.match(place("8 reps", [newExercise("Curl")]).message, /weight/)
  assert.match(place("done", [newExercise("Curl", [newSet(25)])]).message, /reps/)
  const exercises = [bench()]
  exercises[0].sets[0].rpe = "7"
  const checked = ready("done", exercises)
  assert.equal(checked.preview, "Bench Press · Set 1 · 135 lb × 8 · RPE 7")
  assert.equal(ready("5 reps", exercises).preview, "Bench Press · Set 1 · 135 lb × 5 · RPE 7")
  assert.equal(ready("5 reps RPE 8", exercises).preview, "Bench Press · Set 1 · 135 lb × 5 · RPE 8")
})

test("a named duplicate targets the first unfinished block or appends to the last block", () => {
  const blocks = [exercise("Curl"), exercise("CURL")]
  const one = ready("curl 20 for 5", blocks)
  assert.equal(one.exercises[0].sets[0].done, true)
  const two = ready("curl 25 for 4", one.exercises)
  const three = ready("curl 22 for 8", two.exercises)
  assert.deepEqual(three.exercises.map(e => e.sets.map(s => s.weight)), [["20"], ["25", "22"]])
})

test("three sets fill the first open row, append two, and leave checked rows and their IDs untouched", () => {
  const rows = [done(120, 5), newSet(135, 6), done(140, 3)]
  const exercises = [newExercise("Bench Press", rows)]
  const change = ready("3 sets of 5 at 185 RPE 8", exercises)
  assert.equal(change.preview, "Bench Press · Sets 2, 4, 5 · 185 lb × 5 · RPE 8")
  const sets = change.exercises[0].sets
  assert.equal(sets[0], rows[0])
  assert.equal(sets[2], rows[2])
  assert.deepEqual(sets.map(s => s.weight), ["120", "185", "140", "185", "185"])
  assert.equal(new Set(sets.map(s => s.id)).size, 5)
  assert.equal(exercises[0].sets[1].done, false)
  const different = [bench()]
  different[0].sets[1].rpe = "7"
  const saved = ready("3 sets of 4 at 195", different)
  assert.equal(saved.preview, "Bench Press · Sets 1–3 · 195 lb × 4 · RPE – / 7 / –")
  assert.deepEqual(saved.exercises[0].sets.map(set => set.rpe), ["", "7", ""])
})

test("manual check order, unchecking, reload fallback, and advancing past started exercises", () => {
  const exercises = [exercise("Curl"), exercise("Press", 2), exercise("Row")]
  exercises[1].sets[0] = done(50, 5)
  const prior = checkedOrder([], exercises)
  exercises[0].sets[0] = done(30, 10)
  const order = checkedOrder(prior, exercises)
  assert.match(ready("done", exercises, { order }).preview, /^Row · Set 1/)
  assert.match(ready("same again", exercises, { order }).preview, /^Curl · Set 2 · 30 lb × 10/)
  assert.match(ready("done", exercises).preview, /^Press · Set 2/)
  exercises[0].sets[0].done = false
  assert.deepEqual(checkedOrder(order, exercises), prior)
  assert.match(ready("80 for 5", [newExercise("Row", [done(75, 8)])]).preview, /^Row · Set 2/)
})

test("Undo restores an exact exercise snapshot, including added rows, until a manual edit", () => {
  for (const phrase of ["zercher squat 125 for 8", "3 by 8 at 135"]) {
    const before = [exercise("Squat")]
    const change = ready(phrase, before)
    const undo = { before, change }
    assert.equal(availableUndo(undo, change.exercises), before)
    const manual = change.exercises.map(ex => ({ ...ex, sets: ex.sets.map(s => ({ ...s, reps: "9" })) }))
    assert.equal(availableUndo(undo, manual), undefined)
  }
})

test("saved template workout matches manual entry after a draft round trip", () => {
  const start = startWorkout({ template: { name: "Upper body", exercises: [
    { exerciseName: "Bench Press", orderIndex: 0, defaultSets: 4, defaultWeightLbs: 175, defaultReps: 5 },
  ] } }, 1000)
  let exercises = start.exercises
  for (const phrase of ["done", "185 for 5", "same again"]) exercises = ready(phrase, exercises).exercises
  const restored = draftSchema.parse(JSON.parse(JSON.stringify({ ...start, exercises, usedSayASet: true })))
  assert.deepEqual(totals(restored), { completed: 3, planned: 4, volume: 2725 })
  const manual = { ...start, exercises: [newExercise("Bench Press", [done(175, 5), done(185, 5), done(185, 5), newSet(175, 5)])] }
  assert.deepEqual(finishPayload(restored, 50000), finishPayload(manual, 50000))
})
