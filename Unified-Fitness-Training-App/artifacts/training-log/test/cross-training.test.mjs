import assert from "node:assert/strict"
import test from "node:test"
import { activityDetails, metersToMiles, milesToMeters } from "@workspace/planning"
import { activityPayload, activityValues } from "../src/lib/edit-session.ts"
import {
  changeWorkoutDetail, draftSchema, finishIssue, finishPayload, quickStartTiles, startWorkout, types,
} from "../src/workout/model.ts"

const start = new Date(2026, 11, 23, 10).getTime()

test("Quick start puts favorites in app order and partitions all activities without duplicates", () => {
  const defaults = ["strength", "run", "cycling", "swimming", "rowing", "stairmaster", "sports"]
  for (const [favorites, expected] of [
    [undefined, defaults],
    [[], defaults],
    [["mobility", "running", "sports", "running"], ["run", "sports", "mobility", "strength", "cycling", "swimming", "rowing"]],
    [["mobility", "sauna", "hiking", "skiing", "sports", "elliptical", "conditioning", "cycling"],
      ["cycling", "skiing", "hiking", "elliptical", "conditioning", "sports", "mobility"]],
  ]) {
    const { primary, more } = quickStartTiles(favorites)
    assert.deepEqual(primary, expected)
    assert.deepEqual(more, types.filter(sport => !primary.includes(sport)))
    assert.equal(new Set([...primary, ...more]).size, 14)
  }
})

test("older drafts have empty details and carried weight, and keep their original timer", () => {
  const draft = startWorkout({ sport: "swimming" }, start)
  delete draft.activityDetail
  delete draft.carriedWeightLbs
  const restored = draftSchema.parse(draft)
  assert.deepEqual(restored, { ...draft, activityDetail: null, carriedWeightLbs: "" })
  const { body } = finishPayload(restored, start + 30_000)
  assert.equal(body.durationSeconds, 30)
  assert.ok(!("activityDetail" in body || "carriedWeightLbs" in body))
})

test("timed and manual entries use the chosen type, with no distance for time-only activities", () => {
  for (const [sport, options] of Object.entries(activityDetails)) {
    const fresh = startWorkout({ sport }, start)
    assert.equal(finishIssue(fresh), null)
    assert.equal(finishPayload(fresh).body.activityDetail, null)
    for (const { value, label } of options) {
      const changed = changeWorkoutDetail(fresh, value)
      const workout = draftSchema.parse({ ...changed, competition: true, distance: "5", carriedWeightLbs: "35.5" })
      const { body } = finishPayload(workout, start + 480_000)
      assert.equal(workout.name, label)
      assert.equal(body.activityType, sport)
      assert.equal(body.activityDetail, value)
      assert.equal(body.competition, true)
      assert.equal(body.durationSeconds, 480)
      assert.equal(body.carriedWeightLbs, value === "ruck" ? 35.5 : undefined)
      assert.equal(body.distanceMiles, ["conditioning", "mobility"].includes(sport) ? null
        : sport === "rowing" || value === "ski-erg" ? metersToMiles(5) : 5)
      const edited = activityPayload(sport, activityValues(body))
      assert.equal(edited.activityDetail, value)
      assert.equal(edited.carriedWeightLbs, body.carriedWeightLbs)
      assert.equal(edited.distanceMiles, body.distanceMiles)
      assert.equal(activityPayload(sport, { ...activityValues(body), activityDetail: null }).activityDetail, null)
    }
  }
})

test("rowing and SkiErg round-trip whole meters through saving, editing and repeating", () => {
  for (const [sport, detail] of [["rowing", "indoor-row"], ["skiing", "ski-erg"]]) {
    const workout = changeWorkoutDetail(startWorkout({ sport }, start), detail)
    for (const distance of [500, 2000, 5000, 21097]) {
      const { body } = finishPayload({ ...workout, distance: String(distance) }, start + 480_000)
      assert.equal(milesToMeters(body.distanceMiles), distance)
      const edit = activityValues(body)
      assert.equal(edit.distance, distance)
      assert.equal(activityPayload(sport, edit).distanceMiles, body.distanceMiles)
      const repeat = startWorkout({ activity: body }, start)
      assert.equal(repeat.reference, distance.toLocaleString("en-US") + " m · 00:08:00")
      assert.equal(repeat.distance, "")
      assert.equal(repeat.activityDetail, detail)
    }
    for (const distance of ["-1", "0", "1.5", "1e2"]) assert.match(finishIssue({ ...workout, distance }), /meters/)
  }
})

test("switching to and from SkiErg converts existing distance and keeps a custom planned name", () => {
  const plan = { planId: 1, sessionId: crypto.randomUUID(), title: "Intervals", activityDetail: "ski-erg" }
  const erg = startWorkout({ sport: "skiing", plan }, start)
  assert.equal(erg.activityDetail, "ski-erg")
  const outdoor = changeWorkoutDetail({ ...erg, distance: "2000" }, "cross-country-ski")
  assert.equal(outdoor.distance, "1.24274")
  assert.equal(outdoor.name, "Intervals")
  assert.equal(finishPayload(outdoor).body.distanceMiles, 1.24274)
  assert.equal(changeWorkoutDetail(outdoor, "ski-erg").distance, "2000")
  assert.equal(changeWorkoutDetail({ ...outdoor, distance: "5" }, "ski-erg").distance, "8047")
})

test("a repeated ruck keeps carried weight but requires a new distance, and switching to Hike clears weight", () => {
  const activity = { activityType: "hiking", activityDetail: "ruck", carriedWeightLbs: 35, distanceMiles: 5, durationMinutes: 70 }
  const workout = startWorkout({ activity }, start)
  assert.equal(workout.name, "Ruck")
  assert.equal(workout.reference, "5 mi · 01:10:00")
  assert.equal(workout.distance, "")
  assert.equal(workout.carriedWeightLbs, "35")
  for (const value of ["0", "-1", "20.12", "500.1", "1e2"]) {
    assert.throws(() => finishPayload({ ...workout, carriedWeightLbs: value }), /weight carried/)
  }
  assert.equal(finishPayload({ ...workout, carriedWeightLbs: "500" }).body.carriedWeightLbs, 500)
  assert.equal(finishPayload({ ...workout, carriedWeightLbs: "" }).body.carriedWeightLbs, null)
  const hike = changeWorkoutDetail(workout, "hike")
  assert.equal(hike.carriedWeightLbs, "")
  assert.equal(hike.name, "Hike")
  assert.ok(!("carriedWeightLbs" in finishPayload(hike).body))
  assert.equal(activityPayload("hiking", { ...activityValues(activity), carriedWeightLbs: "" }).carriedWeightLbs, null)
})
