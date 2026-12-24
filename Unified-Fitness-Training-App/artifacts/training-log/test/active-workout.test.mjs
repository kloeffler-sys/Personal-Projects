import assert from "node:assert/strict"
import test from "node:test"
import {
  changeWorkoutRace, changeWorkoutSportDetails, clock, draftSchema, elapsedMs, finishDurationSeconds,
  finishIssue, finishPayload, isRaceWorkout, keyFor, newExercise, newSet, previousRows, setIssue,
  startWorkout, toggleTimer, totals,
} from "../src/workout/model.ts"

const start = new Date(2026, 11, 15, 23, 59, 45).getTime()
const restore = workout => draftSchema.parse(JSON.parse(JSON.stringify(workout)))
const checked = (weight, reps, rpe = "") => ({ ...newSet(weight, reps), done: true, rpe })

test("a StairMaster draft from before climbing counts keeps its timer and distance", () => {
  const old = { ...startWorkout({ sport: "stairmaster" }, start), distance: "0.75" }
  delete old.floorsClimbed
  delete old.stepsClimbed
  const restored = restore(old)
  assert.deepEqual(restored, { ...old, floorsClimbed: "", stepsClimbed: "" })
  const { body } = finishPayload(restored, start + 50_000)
  assert.equal(body.durationSeconds, 50)
  assert.equal(body.distanceMiles, 0.75)
  assert.equal(body.floorsClimbed, null)
  assert.equal(body.stepsClimbed, null)
})

test("floors and steps are independent whole numbers sent only for StairMaster", () => {
  const workout = startWorkout({ sport: "stairmaster" }, start)
  for (const [field, limit, message] of [
    ["floorsClimbed", 9999, /floors climbed.*whole number.*9,999/],
    ["stepsClimbed", 200000, /steps climbed.*whole number.*200,000/],
  ]) {
    for (const invalid of ["0", "-1", "1.2", "1e2", " ", String(limit + 1)]) {
      const draft = restore({ ...workout, [field]: invalid })
      assert.match(finishIssue(draft), message)
      assert.throws(() => finishPayload(draft), message)
    }
    for (const count of [1, limit]) {
      const { body } = finishPayload({ ...workout, [field]: String(count) })
      assert.equal(body[field], count)
      assert.equal(field === "floorsClimbed" ? body.stepsClimbed : body.floorsClimbed, null)
    }
  }
  const both = restore({ ...workout, floorsClimbed: "64", stepsClimbed: "1024", distance: "0.6" })
  const { body } = finishPayload(both)
  assert.equal(body.floorsClimbed, 64)
  assert.equal(body.stepsClimbed, 1024)
  assert.equal(body.distanceMiles, 0.6)
  const ride = finishPayload({ ...both, sport: "cycling" }).body
  assert.ok(!("floorsClimbed" in ride || "stepsClimbed" in ride))
})

test("a repeated StairMaster shows past counts as reference and planned starts leave them blank", () => {
  const activity = { activityType: "stairmaster", durationMinutes: 25, distanceMiles: 0.6, floorsClimbed: 64, stepsClimbed: 1024 }
  const repeat = startWorkout({ activity }, start)
  assert.equal(repeat.reference, "64 floors · 1,024 steps · 0.6 mi · 00:25:00")
  const plan = { planId: 3, sessionId: crypto.randomUUID(), title: "Climb", durationMinutes: 25 }
  const planned = startWorkout({ sport: "stairmaster", plan }, start)
  assert.equal(planned.reference, "Planned 25 min")
  for (const workout of [repeat, planned]) {
    assert.equal(workout.floorsClimbed, "")
    assert.equal(workout.stepsClimbed, "")
    assert.equal(workout.distance, "")
  }
})

test("pre-Sports drafts restore with empty sport details and keep the running timer", () => {
  const workout = startWorkout({ sport: "cycling" }, start)
  delete workout.sportType
  delete workout.sportName
  delete workout.sportSession
  const saved = restore(workout)
  assert.deepEqual(saved, { ...workout, sportType: null, sportName: null, sportSession: null })
  assert.equal(elapsedMs(saved, start + 25_000), 25_000)
  assert.ok(!("sportType" in finishPayload(saved).body))
})

test("Sports starts immediately, requires a sport to finish and keeps game separate from competition", () => {
  const fresh = startWorkout({ sport: "sports" }, start)
  assert.equal(fresh.startedAt, start)
  assert.equal(finishIssue(fresh), "Choose which sport you played.")
  assert.throws(() => finishPayload(fresh), /Choose which sport you played/)
  const game = restore(changeWorkoutSportDetails(fresh, { sportType: "soccer", sportSession: "game" }))
  assert.equal(game.name, "Soccer game")
  const result = finishPayload({ ...game, distance: "5.23", rpe: "8" }, start + 5_400_000)
  assert.equal(result.kind, "activity")
  assert.deepEqual(result.body, {
    clientSessionId: fresh.id, date: fresh.date, activityType: "sports", sportType: "soccer",
    sportSession: "game", sportName: null, competition: false, notes: undefined, distanceMiles: 5.23,
    durationSeconds: 5400, durationMinutes: 90, rpe: 8,
  })
  const other = changeWorkoutSportDetails(game, { sportType: "other", sportName: "  Spikeball  " })
  assert.equal(other.name, "Spikeball")
  assert.equal(finishPayload(other).body.sportName, "Spikeball")
  assert.equal(finishPayload(other).body.sportSession, null)
  assert.equal(finishPayload({ ...other, sportName: "  " }).body.sportName, null)
  assert.equal(changeWorkoutSportDetails(other, { sportType: "rugby" }).sportName, null)
})

test("a Sports plan and a repeat copy the choice without distance, effort, elapsed time or notes", () => {
  const details = { sportType: "other", sportName: "Spikeball", sportSession: "practice" }
  const source = { ...details, competition: true, durationMinutes: 60, notes: "With a friend" }
  const plan = { ...source, planId: 2, sessionId: crypto.randomUUID(), title: "Tournament warmup" }
  const planned = restore(startWorkout({ sport: "sports", plan }, start))
  const activity = { ...source, activityType: "sports", distanceMiles: 1.4, rpe: 7 }
  const repeat = restore(startWorkout({ activity }, start))
  for (const workout of [planned, repeat]) {
    for (const [key, value] of Object.entries(details)) assert.equal(workout[key], value)
    assert.equal(workout.distance, "")
    assert.equal(workout.rpe, "")
    assert.equal(workout.notes, "")
    assert.equal(elapsedMs(workout, start), 0)
  }
  assert.equal(planned.name, plan.title)
  assert.equal(planned.competition, true)
  assert.equal(planned.sessionId, plan.sessionId)
  assert.equal(repeat.name, "Spikeball practice")
  assert.equal(repeat.competition, false)
  assert.equal(repeat.reference, "1.4 mi · 01:00:00")
})

test("competitions survive a draft reload and can be changed before finishing", () => {
  const plan = { planId: 12, sessionId: crypto.randomUUID(), title: "Meet", competition: true }
  for (const sport of ["strength", "cycling", "swimming", "elliptical", "stairmaster", "sauna"]) {
    const fresh = startWorkout({ sport }, start)
    assert.equal(fresh.competition, false)
    delete fresh.competition
    assert.equal(restore(fresh).competition, false, "older drafts default to a normal workout")
    const workout = restore(startWorkout({ sport, plan }, start))
    if (sport === "strength") workout.exercises = [newExercise("Squat", [checked(200, 1)])]
    assert.equal(finishPayload(workout, start).body.competition, true)
    assert.equal(finishPayload({ ...workout, competition: false }, start).body.competition, false)
  }
})

test("planned settings carry into a run while target mileage stays out of the actual distance", () => {
  const plan = { planId: 3, sessionId: crypto.randomUUID(), title: "Tempo run", runType: "Tempo",
    durationMinutes: 45, distanceMiles: 5, treadmill: true, inclinePercent: 2 }
  const workout = restore(startWorkout({ sport: "run", plan }, start))
  assert.equal(workout.name, plan.title)
  assert.equal(workout.runType, "Tempo")
  assert.equal(workout.treadmill, true)
  assert.equal(workout.incline, "2")
  assert.equal(workout.reference, "Planned 5 mi · 45 min")
  assert.equal(workout.distance, "")
  assert.ok(finishIssue(workout))
  const { body } = finishPayload({ ...workout, distance: "5.2" }, start + 2_650_000)
  assert.equal(body.distanceMiles, 5.2)
  assert.equal(body.durationSeconds, 2650)
  assert.equal(body.inclinePercent, 2)
  assert.equal(startWorkout({ sport: "run", plan: { ...plan, inclinePercent: 0 } }).incline, "0")
})

test("a bike mileage target never replaces the distance actually ridden", () => {
  const plan = { planId: 3, sessionId: crypto.randomUUID(), title: "Endurance", distanceMiles: 20 }
  const workout = startWorkout({ sport: "cycling", plan }, start)
  assert.equal(workout.reference, "Planned 20 mi")
  assert.equal(workout.distance, "")
  assert.equal(finishPayload(workout, start).body.distanceMiles, null)
})

test("a planned race uses the editable run type and never posts a second flag", () => {
  const plan = { planId: 3, sessionId: crypto.randomUUID(), title: "Race day", competition: true, runType: "Tempo" }
  const workout = restore(startWorkout({ sport: "run", plan }, start))
  assert.equal(workout.runType, "Race")
  workout.distance = "3.1"
  const { body } = finishPayload(workout, start)
  assert.equal(body.type, "Race")
  assert.ok(!("competition" in body))
  assert.equal(finishPayload({ ...workout, runType: "Easy" }, start).body.type, "Easy")
})

test("a timed race keeps the optional event, planned session and retry ID across midnight and reload", () => {
  const plan = { planId: 3, sessionId: crypto.randomUUID(), title: "5K", competition: true }
  const original = { ...startWorkout({ sport: "run", plan }, start), distance: "3.107" }
  assert.equal(isRaceWorkout(original), true)
  assert.ok(!("eventId" in finishPayload(restore(original), start).body), "draft without an event")
  const paused = toggleTimer({ ...original, eventId: 47 }, start + 1_300_999)
  const first = finishPayload(paused)
  const retry = restore(paused)
  assert.deepEqual(finishPayload(retry), first)
  assert.equal(retry.planId, plan.planId)
  assert.equal(retry.sessionId, plan.sessionId)
  assert.equal(first.body.date, "2026-12-15")
  assert.equal(first.body.durationSeconds, 1300)
  assert.equal(finishDurationSeconds(retry), first.body.durationSeconds)
  assert.equal(first.body.eventId, 47)
  assert.equal(first.body.clientSessionId, original.id)
  const edited = finishPayload({ ...retry, eventId: 48 })
  assert.equal(edited.body.eventId, 48)
  assert.equal(edited.body.clientSessionId, original.id)
  assert.ok(!("eventId" in finishPayload(restore({ ...retry, eventId: null })).body))
  const easy = changeWorkoutRace(retry, { runType: "Easy" })
  assert.equal(easy.eventId, null)
  assert.equal(isRaceWorkout(easy), false)
  assert.ok(!("eventId" in finishPayload({ ...easy, competition: true, eventId: 47 }).body))
  assert.ok(!("eventId" in finishPayload(changeWorkoutRace(easy, { runType: "Race" })).body))
})

test("competition events follow the active flag for both strength and timed activities", () => {
  for (const sport of ["strength", "swimming"]) {
    const workout = startWorkout({ sport }, start)
    if (sport === "strength") workout.exercises = [newExercise("Squat", [checked(200, 1)])]
    else workout.distance = "1500"
    assert.equal(isRaceWorkout(workout), false)
    const linked = restore({ ...changeWorkoutRace(workout, { competition: true }), eventId: 62 })
    assert.equal(isRaceWorkout(linked), true)
    const saved = finishPayload(linked, start + 1_200_000)
    assert.equal(saved.body.eventId, 62)
    assert.equal(saved.body.competition, true)
    assert.equal(saved.body.clientSessionId, workout.id)
    if (sport === "swimming") assert.equal(saved.body.distanceMiles, 0.93206)
    const ordinary = changeWorkoutRace(linked, { competition: false })
    assert.equal(ordinary.eventId, null)
    assert.ok(!("eventId" in finishPayload({ ...ordinary, eventId: 62, runType: "Race" }).body))
    assert.ok(!("eventId" in finishPayload(changeWorkoutRace(restore(ordinary), { competition: true })).body))
  }
})

test("repeating a logged race never claims its event or reuses its retry ID", () => {
  const race = { eventId: 44, clientSessionId: crypto.randomUUID(), durationSeconds: 600 }
  for (const source of [
    { run: { ...race, type: "Race", distanceMiles: 1 } },
    { lift: { ...race, competition: true, exercises: [] } },
    { activity: { ...race, competition: true, activityType: "cycling" } },
  ]) {
    const fresh = restore(startWorkout(source, start))
    assert.equal(fresh.eventId ?? null, null)
    assert.notEqual(fresh.id, race.clientSessionId)
  }
})

test("a phone on HTTP can create valid, distinct workout and row IDs without crypto.randomUUID", t => {
  const getRandomValues = crypto.getRandomValues.bind(crypto)
  t.mock.getter(globalThis, "crypto", () => ({ getRandomValues }))
  const workout = startWorkout({ sport: "strength" }, start)
  workout.exercises = [newExercise("Squat")]
  const saved = restore(workout)
  const ids = [saved.id, saved.exercises[0].id, saved.exercises[0].sets[0].id]
  assert.equal(new Set(ids).size, 3)
  for (const id of ids) assert.match(id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
})

test("pause and resume count only active time, including across a reload and midnight", () => {
  const workout = startWorkout({ sport: "run" }, start)
  assert.equal(workout.date, "2026-12-15")
  assert.equal(elapsedMs(workout, start - 500), 0)
  const paused = restore(toggleTimer(workout, start + 12_750))
  assert.equal(paused.startedAt, null)
  assert.equal(elapsedMs(paused, start + 60_000), 12_750)
  const resumed = restore(toggleTimer(paused, start + 60_000))
  assert.equal(elapsedMs(resumed, start + 75_500), 28_250)
  const stopped = toggleTimer(resumed, start + 75_500)
  assert.equal(finishPayload({ ...stopped, distance: "0.1" }, start + 150_000).body.durationSeconds, 28)
  assert.equal(stopped.date, workout.date)
  assert.equal(stopped.id, workout.id)
  assert.equal(clock(3_661.9), "01:01:01")
})

test("a saved draft keeps checked and unfinished rows, notes, and the original retry ID", () => {
  const workout = startWorkout({ sport: "strength" }, start)
  workout.notes = "  Keep the same weight next week.  "
  workout.exercises = [newExercise("Squat", [checked(185, 5, "8"), newSet("187.", "")])]
  const saved = restore(workout)
  assert.deepEqual(saved, workout)
  const { body } = finishPayload(saved, start + 20_000)
  assert.equal(body.clientSessionId, workout.id)
  assert.equal(body.notes, "Keep the same weight next week.")
  assert.equal(draftSchema.safeParse({ ...saved, id: "not-a-uuid" }).success, false)
  assert.equal(draftSchema.safeParse({ ...saved, accumulatedMs: -1 }).success, false)
  saved.exercises[0].sets[0].done = "false"
  assert.equal(draftSchema.safeParse(saved).success, false)
})

test("starting a template sorts blocks without altering it or sharing set objects", () => {
  const template = {
    name: "Pull day",
    exercises: [
      { orderIndex: 1, exerciseName: "Row", defaultSets: 2, defaultWeightLbs: 82.5, defaultReps: 8 },
      { orderIndex: 0, exerciseName: "Pull-up", defaultSets: 1, defaultWeightLbs: null, defaultReps: 4 },
    ],
  }
  const workout = startWorkout({ template }, start)
  const [pullUp, row] = workout.exercises
  assert.equal(workout.sport, "strength")
  assert.equal(workout.name, template.name)
  assert.deepEqual(workout.exercises.map(ex => ex.name), ["Pull-up", "Row"])
  assert.equal(pullUp.sets[0].weight, "")
  assert.deepEqual(totals(workout), { completed: 0, planned: 3, volume: 0 })
  assert.notEqual(row.sets[0].id, row.sets[1].id)
  row.sets[0].weight = "90"
  assert.equal(row.sets[1].weight, "82.5")
  assert.equal(row.sets[1].reps, "8")
  assert.equal(template.exercises[0].defaultWeightLbs, 82.5)
  assert.notEqual(startWorkout({ template }, start).id, workout.id)
})

test("repeating a lift copies working numbers without prior effort, notes, or completion", () => {
  const lift = {
    name: "Accessories", notes: "Last week", durationSeconds: 500,
    exercises: [
      { exerciseName: "Dip", sets: [{ weightLbs: 0, reps: 12, rpe: 9 }, { weightLbs: 10, reps: 8, rpe: 8 }] },
      { exerciseName: "Curl", sets: [] },
    ],
  }
  const workout = startWorkout({ lift }, start)
  assert.equal(workout.name, lift.name)
  assert.equal(workout.notes, "")
  assert.equal(elapsedMs(workout, start), 0)
  assert.deepEqual(workout.exercises.flatMap(ex => ex.sets.map(({ id, ...set }) => set)), [
    { weight: "0", reps: "12", rpe: "", done: false },
    { weight: "10", reps: "8", rpe: "", done: false },
    { weight: "", reps: "", rpe: "", done: false },
  ])
  workout.exercises[0].sets[0].reps = "14"
  assert.equal(lift.exercises[0].sets[0].reps, 12)
  assert.equal(startWorkout({ lift: { ...lift, name: null } }, start).name, "Strength")
})

test("duplicate exercise blocks continue at the correct previous set after normalization", () => {
  const bench = {
    exerciseName: " BENCH   press ", sessionId: 8, date: "2026-12-10",
    sets: [95, 105, 110, 115].map(weightLbs => ({ weightLbs, reps: 6, rpe: 8 })),
  }
  const exercises = [
    newExercise("Bench press", [newSet(), newSet()]),
    newExercise("Row"), newExercise("bench\tPress"), newExercise("BENCH PRESS"),
  ]
  assert.equal(keyFor("  Bench\n Press  "), "bench press")
  const rows = previousRows(exercises, [bench])
  assert.deepEqual(rows.map(row => row.offset), [0, 0, 2, 3])
  assert.equal(rows[1].history, undefined)
  assert.deepEqual(rows.map(row => row.history?.sets[row.offset]?.weightLbs), [95, undefined, 110, 115])
})

test("progress, volume, and saving only count checked sets and restart numbering per exercise", () => {
  const workout = startWorkout({ sport: "strength" }, start)
  workout.exercises = [
    newExercise("Squat", [newSet(), checked(125.5, 4, "7"), newSet(300, 6), checked(135, 3)]),
    newExercise("Curl"), newExercise("Push-up", [newSet(), checked(0, 10)]),
  ]
  assert.deepEqual(totals(workout), { completed: 3, planned: 7, volume: 907 })
  const result = finishPayload(workout, start + 3_661_999)
  assert.equal(result.kind, "strength")
  assert.equal(result.body.durationSeconds, 3661)
  assert.deepEqual(result.body.exercises, [
    { exerciseName: "Squat", sets: [
      { setNumber: 1, weightLbs: 125.5, reps: 4, rpe: 7 },
      { setNumber: 2, weightLbs: 135, reps: 3, rpe: undefined },
    ] },
    { exerciseName: "Push-up", sets: [{ setNumber: 1, weightLbs: 0, reps: 10, rpe: undefined }] },
  ])
})

test("bodyweight is explicit, and invalid checked rows or empty sessions cannot be saved", () => {
  const workout = startWorkout({ sport: "strength" }, start)
  assert.throws(() => finishPayload(workout, start), /completed set/i)
  assert.equal(setIssue(checked(0, 1, "10")), null)
  assert.equal(setIssue(checked("999999.99", 10, "1")), null)
  for (const invalid of [
    checked("", 5), checked(-1, 5), checked("1.234", 5), checked(1_000_000, 5),
    checked(0, 0), checked(0, "1.5"), checked(0, "1e2"), checked(0, 2_147_483_648),
    checked(0, 5, "0"), checked(0, 5, "11"), checked(0, 5, "7.5"),
  ]) {
    workout.exercises = [newExercise("Squat", [checked(50, 3), invalid])]
    assert.ok(setIssue(invalid))
    assert.throws(() => finishPayload(workout, start))
  }
})

test("a repeated run shows the old effort, but requires a fresh distance and starts a new clock", () => {
  const run = { type: "Tempo", distanceMiles: 6.22, durationSeconds: 3681, treadmill: true, inclinePercent: 1.5, rpe: 8 }
  const workout = startWorkout({ run }, start)
  assert.equal(workout.reference, "6.22 mi · 01:01:21")
  assert.equal(workout.distance, "")
  assert.equal(workout.rpe, "")
  assert.ok(finishIssue(workout))
  const result = finishPayload({ ...workout, distance: "5.125", rpe: "6" }, start + 1_234_500)
  assert.equal(result.kind, "run")
  assert.deepEqual(result.body, {
    clientSessionId: workout.id, date: workout.date, durationSeconds: 1234, notes: undefined,
    type: "Tempo", distanceMiles: 5.125, treadmill: true, inclinePercent: 1.5, rpe: 6,
  })
  assert.equal(finishPayload({ ...workout, distance: "2", treadmill: false }, start).body.inclinePercent, null)
})

test("run distance and treadmill incline respect precision and range", () => {
  const run = startWorkout({ sport: "run" }, start)
  for (const distance of ["", "-1", "0", "1.1234", "100000", "NaN"]) assert.ok(finishIssue({ ...run, distance }))
  for (const incline of ["-1", "30.1", "1.25"]) {
    assert.ok(finishIssue({ ...run, distance: "1", treadmill: true, incline }))
  }
  assert.equal(finishIssue({ ...run, distance: "0.001", treadmill: true, incline: "30" }), null)
})

test("cross-training uses activity payloads with exact seconds and compatible whole minutes", () => {
  for (const sport of ["cycling", "swimming", "elliptical", "stairmaster", "sauna"]) {
    const workout = startWorkout({ sport }, start)
    const result = finishPayload({ ...workout, distanceUnit: null, distance: "1.25", rpe: "5" }, start + 98_000)
    assert.equal(result.kind, "activity")
    assert.equal(result.body.activityType, sport)
    assert.equal(result.body.durationSeconds, 98)
    assert.equal(result.body.durationMinutes, 2)
    assert.equal(result.body.distanceMiles, sport === "sauna" ? null : 1.25)
    assert.equal(result.body.rpe, 5)
    assert.equal(finishPayload(workout, start).body.durationSeconds, 1)
    assert.equal(finishPayload(workout, start).body.durationMinutes, 1)
  }
  assert.ok(finishIssue({ ...startWorkout({ sport: "cycling" }, start), distance: "1.234" }))
})

test("repeated activities prefer exact time and fall back to minutes for old entries", () => {
  const activity = { activityType: "cycling", distanceMiles: 15, durationSeconds: 3567, durationMinutes: 59, rpe: 7 }
  const workout = startWorkout({ activity }, start)
  assert.equal(workout.sport, "cycling")
  assert.equal(workout.reference, "15 mi · 00:59:27")
  assert.equal(workout.distance, "")
  assert.equal(workout.rpe, "")
  const legacy = startWorkout({ activity: { ...activity, distanceMiles: null, durationSeconds: null } }, start)
  assert.equal(legacy.reference, "00:59:00")
})
