import assert from "node:assert/strict"
import test from "node:test"
import { activityPayload, activityValues, hasActivityDistance } from "../src/lib/edit-session.ts"
import { blankAttempt, trackPayload, trackReferences } from "../src/lib/track-entry.ts"
import { historyItems, matchesHistory } from "../src/workout/history.ts"
import { draftSchema, finishIssue, finishPayload, quickStartTiles, startWorkout } from "../src/workout/model.ts"

const date = "2026-09-20"
const now = Date.parse(date + "T12:00:00")
const activity = {
  activityType: "track", date, competition: false, distanceMiles: null, durationMinutes: 0, durationSeconds: null,
  rpe: null, notes: null, results: [
    { event: "40yd", value: 4.79, timing: "gates" },
    { event: "vertical-jump", value: 72.39, timing: null },
    { event: "40yd", value: 4.71, timing: "hand" },
    { event: "vertical-jump", value: 71.755, timing: null },
    { event: "1500m", value: 252.36, timing: null },
    { event: "peak-power", value: 4850, timing: null },
  ],
}

test("Track & Jumps starts under More unless favored, without a type or distance", () => {
  assert.equal(quickStartTiles().more[0], "track")
  assert.deepEqual(quickStartTiles(["track", "running", "conditioning"]).primary.slice(0, 3), ["run", "track", "conditioning"])
  assert.equal(hasActivityDistance("track"), false)
  const workout = startWorkout({ sport: "track" }, now)
  assert.equal(workout.name, "Track & Jumps")
  assert.deepEqual(workout.results, [])
  const { body } = finishPayload({ ...workout, distance: "5" }, now + 60000)
  assert.equal(body.durationSeconds, 60)
  assert.equal(body.activityType, "track")
  assert.equal(body.distanceMiles, null)
  assert.ok(!("activityDetail" in body))
  assert.deepEqual(body.results, [])
})

test("draft reload keeps incomplete attempts, rejects invalid ones, and never sends empty rows", () => {
  const old = startWorkout({ sport: "run" }, now)
  delete old.results
  assert.deepEqual(draftSchema.parse(old), { ...old, results: [] })
  const plan = { planId: 7, sessionId: crypto.randomUUID(), title: "Speed day", durationMinutes: 60 }
  const workout = startWorkout({ sport: "track", plan }, now)
  workout.results.push(blankAttempt("vertical-jump"), { ...blankAttempt("800m", "gates"), major: "1" })
  const restored = draftSchema.parse(JSON.parse(JSON.stringify(workout)))
  assert.equal(restored.planId, plan.planId)
  assert.equal(restored.sessionId, plan.sessionId)
  assert.deepEqual(restored, workout)
  assert.match(finishIssue(restored), /800 m.*both/i)
  assert.throws(() => finishPayload(restored), /both/i)
  restored.results[1].minor = "60"
  assert.match(finishIssue(restored), /under 60/i)
  restored.results[1].minor = "58.42"
  assert.equal(finishIssue(restored), null)
  assert.deepEqual(finishPayload(restored, now + 14000).body.results, [{ event: "800m", value: 118.42, timing: "gates" }])
  restored.results = Array.from({ length: 101 }, () => blankAttempt("broad-jump"))
  assert.match(finishIssue(restored), /100/)
})

test("manual log and edit round-trip ordered attempts, preserve timing and can clear duration", () => {
  const values = activityValues(activity)
  assert.equal(values.minutes, "")
  assert.equal(values.seconds, "")
  assert.deepEqual(values.results.map(({major, minor}) => [major, minor]),
    [["4.79", ""], ["28.5", ""], ["4.71", ""], ["28.25", ""], ["4", "12.36"], ["4850", ""]])
  assert.deepEqual(activityPayload("track", values), activity)
  const timed = activityPayload("track", { ...values, minutes: 10, seconds: 12 })
  assert.equal(timed.durationSeconds, 612)
  assert.deepEqual(activityPayload("track", { ...activityValues(timed), minutes: "", seconds: "" }), activity)
  values.results.splice(2, 1)
  assert.deepEqual(activityPayload("track", values).results, activity.results.filter((_, i) => i !== 2))
  assert.ok(!("results" in activityPayload("cycling", values)))
})

test("repeat has one blank per event, previous bests for reference, and no invented time", () => {
  const repeat = startWorkout({ activity }, now)
  assert.deepEqual(repeat.results.map(a => a.event), ["40yd", "vertical-jump", "1500m", "peak-power"])
  assert.equal(repeat.reference, "40 yd 4.71 s · Vertical jump 28.5 in · 1500 m 4:12.36 · Peak power 4,850 W")
  assert.deepEqual(trackPayload(repeat.results), [])
  assert.deepEqual(finishPayload(repeat).body.results, [])
})

test("History summaries show two bests without a zero duration and find events beyond the summary", () => {
  const [item] = historyItems([], [], [activity])
  assert.equal(item.summary, "40 yd 4.71 s · Vertical jump 28.5 in · +2 more")
  for (const query of ["40 yd", "vertical", "1500", "power"]) assert.ok(matchesHistory(item, "track", query))
  assert.equal(matchesHistory(item, "run", "1500"), false)
  assert.equal(historyItems([], [], [{...activity, results: [], durationSeconds: 99}])[0].summary, "1:39")
})

test("entry references keep the earliest tie and the latest timing choice for each event", () => {
  const performances = [
    { sport: "track", date, activityDetail: "10m", value: 2, timing: "gates" },
    { sport: "track", date, activityDetail: "fly-10m", value: 1.1, timing: "gates" },
    { sport: "track", date, activityDetail: "10m", value: 1.87, timing: "hand" },
    { sport: "track", date: "2026-09-11", activityDetail: "10m", value: 1.87, timing: "hand" },
    { sport: "track", date: "2026-09-10", activityDetail: "rsi", value: 2.14 },
    { sport: "track", date: "2026-09-07", activityDetail: "rsi", value: 1.7 },
  ]
  const references = trackReferences(performances)
  assert.deepEqual(references.get("10m"), { date: "2026-09-11", value: 1.87, timing: "gates" })
  assert.equal(references.get("fly-10m").value, 1.1)
  assert.equal(references.get("rsi").value, 2.14)
})
