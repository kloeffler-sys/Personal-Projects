import assert from "node:assert/strict"
import test from "node:test"
import { raceChoices, raceComparison, raceEventError } from "../src/lib/race-result.ts"
import { unitMeters } from "../src/lib/goal-format.ts"

const race = { id: 7, date: "2026-03-08", name: "City Marathon", sport: "run", distanceUnit: "km", distanceMeters: 42195, goalTimeSeconds: 12600 }

test("events nearest the workout come first including on a clock change, preserving same-day time order", () => {
  const other = { ...race, id: 8, startTime: "16:00" }
  const events = [
    { ...race, id: 1, date: "2025-08-23" }, { ...race, id: 2, date: "2026-03-07", sport: null },
    { ...race, startTime: "09:00" }, other, { ...race, id: 4, sport: "cycling" },
    { ...race, id: 5, result: { id: 1, kind: "run" } }, { ...race, id: 6, date: "2026-03-09" },
  ]
  const ids = rows => rows.map(e => e.id)
  assert.deepEqual(ids(raceChoices(events, "run", race.date)), [7, 8, 2, 6, 1])
  assert.deepEqual(ids(raceChoices(events, "cycling", race.date)), [4, 2])
  assert.deepEqual(ids(raceChoices(events, "run", race.date, 5)), [7, 8, 5, 2, 6, 1])
  assert.deepEqual(ids(raceChoices(events, "run", "")), [1, 2, 7, 8, 6])
  assert.equal(events[0].id, 1)
})

test("elapsed time comparisons are exact on either side of the goal, including sub-minute gaps", () => {
  const finish = delta => raceComparison(race, { durationSeconds: 12600 + delta, distanceMiles: 26.22 })
  assert.deepEqual(finish(-85), { finish: "3:28:35", delta: -85, difference: "1:25 under goal", distance: "42.197 km", pace: "7:57 /mi" })
  assert.equal(finish(0).difference, "Right on goal")
  assert.equal(finish(1).difference, "0:01 over goal")
  assert.equal(finish(3600).difference, "1:00:00 over goal")
  const tri = raceComparison({ sport: null, goalTimeSeconds: 5400 }, { durationSeconds: 5399 })
  assert.equal(tri.difference, "0:01 under goal")
  assert.equal(tri.pace, "")
})

test("actual pace and speed use logged distance, never the planned distance", () => {
  const pool = raceComparison({ sport: "swimming", distanceUnit: "yd", distanceMeters: 914.4, goalTimeSeconds: 1080 },
    { durationSeconds: 1070, distanceMiles: 1000 * unitMeters.yd / unitMeters.mi })
  assert.equal(pool.distance, "1,000 yd")
  assert.equal(pool.pace, "1:47 /100 yd")
  const ride = raceComparison({ sport: "cycling", distanceUnit: "mi", distanceMeters: 16093.44 },
    { durationSeconds: 3600, distanceMiles: 23.7 })
  assert.equal(ride.pace, "23.7 mph")
  assert.equal(ride.difference, "")
})

test("no guessed finish or achievement for a written goal, missing duration or blank preview", () => {
  const result = raceComparison({ sport: "strength", goal: "Make nine lifts" }, { durationSeconds: null })
  assert.deepEqual(result, { finish: "", delta: null, difference: "", distance: "", pace: "" })
  assert.equal(raceComparison(race, { durationSeconds: 0 }).difference, "")
  assert.equal(raceComparison({ sport: "run", goal: "Even effort" }, { durationSeconds: 900 }).difference, "")
})

test("link conflicts have specific recovery messages distinct from version conflicts", () => {
  for (const code of ["event_taken", "event_unavailable", "event_mismatch"]) {
    assert.match(raceEventError({ data: { code } }), /event/)
  }
  assert.equal(raceEventError({ status: 409, data: { code: "linked_sport" } }), undefined)
  assert.equal(raceEventError(new Error()), undefined)
})
