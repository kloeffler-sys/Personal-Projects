import test from "node:test"
import assert from "node:assert/strict"
import {
  activityPayload, activityValues, importInfo, liftPayload, liftValues,
  runPayload, runValues, splitDuration, timedDuration,
} from "../src/lib/edit-session.ts"
import {
  confirmEditNavigation, discardConfirmation, guardEditNavigation, handleEditNavigation,
} from "../src/lib/edit-navigation.ts"
import { reviewSessions } from "../src/lib/device-review.ts"

const date = "2026-05-12"

test("exact seconds take precedence over rounded minutes and older entries use legacy minutes", () => {
  assert.deepEqual(splitDuration(null), { minutes: "", seconds: "" })
  assert.deepEqual(splitDuration(null, 18), { minutes: 18, seconds: 0 })
  for (const [total, rounded] of [[1, 1], [29, 1], [89, 1], [90, 2], [119, 2], [120, 2], [3630, 61]]) {
    const { minutes, seconds } = splitDuration(total, 999)
    assert.deepEqual(timedDuration(minutes, seconds), { durationSeconds: total, durationMinutes: rounded })
  }
})

test("all timed sports preserve date, distance, effort and notes and can clear optional fields", () => {
  for (const activityType of ["cycling", "swimming", "elliptical", "stairmaster", "sauna"]) {
    const session = {
      date, activityType, durationSeconds: 1854, durationMinutes: 31, competition: true,
      distanceMiles: activityType === "sauna" ? null : 4.82, notes: "Felt good", rpe: 6,
    }
    const values = activityValues(session)
    assert.deepEqual(activityPayload(activityType, values), activityType === "stairmaster"
      ? { ...session, floorsClimbed: null, stepsClimbed: null } : session)
    assert.equal(activityPayload(activityType, { ...values, competition: false }).competition, false)
    assert.deepEqual(activityPayload("elliptical", { ...values, distance: "", rpe: "", notes: "" }), {
      ...session, activityType: "elliptical", distanceMiles: null, rpe: null, notes: null,
    })
  }
})

test("editing a StairMaster entry can add or clear counts without changing distance", () => {
  const session = {
    date, activityType: "stairmaster", durationSeconds: 1500, durationMinutes: 25, competition: false,
    distanceMiles: 0.5, notes: null, rpe: 6, floorsClimbed: 64, stepsClimbed: 1024,
  }
  const values = activityValues(session)
  assert.equal(values.floorsClimbed, "64")
  assert.equal(values.stepsClimbed, "1024")
  assert.deepEqual(activityPayload("stairmaster", values), session)
  assert.deepEqual(activityPayload("stairmaster", { ...values, floorsClimbed: "", stepsClimbed: "" }), {
    ...session, floorsClimbed: null, stepsClimbed: null,
  })
  const bike = activityPayload("cycling", values)
  assert.ok(!("floorsClimbed" in bike || "stepsClimbed" in bike))
  for (const provider of ["Garmin", "COROS"]) {
    const imported = activityValues({ ...bike, activityType: "stairmaster", notes: "Imported from " + provider + " · 2026-05-12" })
    assert.equal(imported.floorsClimbed, "")
    assert.equal(imported.stepsClimbed, "")
    assert.deepEqual(activityPayload("stairmaster", { ...imported, floorsClimbed: "64", stepsClimbed: "1024" }), session)
  }
})

test("editing Sports preserves the sport and explicitly clears optional fields on PATCH", () => {
  const session = {
    date, activityType: "sports", sportType: "other", sportName: "Spikeball", sportSession: "practice",
    durationSeconds: 5400, durationMinutes: 90, competition: false, distanceMiles: 1.5, notes: null, rpe: 6,
  }
  const values = activityValues(session)
  assert.deepEqual(activityPayload("sports", values), session)
  assert.equal(activityPayload("sports", { ...values, sportName: "   Spikeball   " }).sportName, "Spikeball")
  assert.deepEqual(activityPayload("sports", { ...values, sportType: "rugby", sportSession: undefined }), {
    ...session, sportType: "rugby", sportName: null, sportSession: null,
  })
  const ride = activityPayload("cycling", values)
  assert.ok(!("sportName" in ride || "sportType" in ride || "sportSession" in ride))
  assert.deepEqual(activityPayload("sports", { ...activityValues(ride), sportType: "soccer", sportSession: "game" }), {
    ...session, sportType: "soccer", sportName: null, sportSession: "game",
  })
})

test("running preserves three-decimal distances, incline, exact seconds, heart rates and zero elevation", () => {
  const session = {
    date, type: "Trail", distanceMiles: 4.521, durationSeconds: 1827, avgHr: 141, maxHr: 167,
    treadmill: true, inclinePercent: 4.5, elevationGainFeet: 0, notes: "Good effort", rpe: 7,
  }
  const values = runValues({ ...session, clientSessionId: "retry-key", stravaId: "activity-id" })
  assert.deepEqual(runPayload(values), session)
  assert.deepEqual(runPayload({ ...values, treadmill: false, avgHr: "", maxHr: "", elevationGainFeet: "", rpe: "", notes: "" }), {
    ...session, treadmill: false, inclinePercent: null, avgHr: null, maxHr: null, elevationGainFeet: null, rpe: null, notes: null,
  })
})

test("strength replacements renumber moved exercises and sets and retain per-set RPE and notes", () => {
  const values = liftValues({
    date, name: "Upper", durationSeconds: 3622, notes: "Work sets", competition: true,
    exercises: [
      { exerciseName: "Row", notes: "Cable", sets: [{ weightLbs: 90, reps: 10, rpe: 7 }] },
      { exerciseName: "Bench", sets: [{ weightLbs: 122.25, reps: 6 }, { weightLbs: 125, reps: 5, rpe: 9 }] },
    ],
  })
  values.exercises.reverse()
  values.exercises[0].sets.reverse()
  assert.equal(liftPayload({ ...values, competition: false }).competition, false)
  assert.deepEqual(liftPayload(values), {
    date, name: "Upper", durationSeconds: 3622, notes: "Work sets", competition: true,
    exercises: [
      { orderIndex: 0, exerciseName: "Bench", notes: null, sets: [
        { setNumber: 1, weightLbs: 125, reps: 5, rpe: 9 }, { setNumber: 2, weightLbs: 122.25, reps: 6, rpe: null },
      ] },
      { orderIndex: 1, exerciseName: "Row", notes: "Cable", sets: [{ setNumber: 1, weightLbs: 90, reps: 10, rpe: 7 }] },
    ],
  })
})

test("editing an imported strength summary requires no invented exercise or duration", () => {
  const session = { date, name: null, durationSeconds: null, exercises: [], notes: "Imported from COROS · 2026-05-12T16:00:00Z" }
  assert.deepEqual(liftPayload(liftValues(session)), { ...session, notes: null, competition: false })
  assert.deepEqual(importInfo(session), { provider: "COROS", notes: "" })
  assert.deepEqual(importInfo({ stravaId: "source", notes: "Tempo" }), { provider: "Strava", notes: "Tempo" })
})

test("the read-only device marker still matches a new file after editing date, sport, duration and notes", async () => {
  const start = "2026-05-12T16:00:00Z"
  const history = { date: "2026-06-06", sport: "cycling", durationSeconds: 123, notes: "Imported from Garmin · " + start + "\nNew name" }
  assert.deepEqual(importInfo(history), { provider: "Garmin", notes: "New name" })
  const [result] = await reviewSessions("garmin", [{ date, sport: "run", durationSeconds: 124, startTime: start }], [history])
  assert.equal(result.duplicate, "Already in your log")
  assert.equal(result.selected, false)
})

test("declining Back restores the editor before the router can discard it", () => {
  const events = new EventTarget()
  const editUrl = "/activities/lift/2/edit?from=lift"
  const location = { href: editUrl }
  const history = {
    state: { view: "edit" },
    pushState(state, _title, url) { this.state = state; location.href = url },
  }
  let routed = 0
  let allow = false
  events.addEventListener("popstate", handleEditNavigation)
  events.addEventListener("popstate", () => { routed++ })
  const detach = guardEditNavigation({ location, history }, () => allow)
  function back() {
    location.href = "/lifts/2"
    history.state = null
    events.dispatchEvent(new Event("popstate"))
  }
  back()
  assert.equal(routed, 0)
  assert.equal(location.href, editUrl)
  assert.deepEqual(history.state, { view: "edit" })
  allow = true
  back()
  assert.equal(routed, 1)
  assert.equal(location.href, "/lifts/2")
  detach()
  allow = false
  back()
  assert.equal(routed, 2)
})

test("direct navigation and Back use the current editor's message and replacement URL", t => {
  const create = "/progress?tab=plans&new=1"
  const edit = "/progress?tab=plans&edit=42"
  const prompts = []
  const browser = {
    location: { href: create },
    history: {
      state: null,
      pushState(state, _title, url) { this.state = state; browser.location.href = url },
    },
    confirm(message) { prompts.push(message); return false },
  }
  const dirty = { current: false }
  const first = "Leave without saving this plan?"
  const saved = "Leave without saving your latest changes? Days you already saved will stay in your plan."
  const detach = guardEditNavigation(browser, discardConfirmation(browser, dirty, first))
  assert.equal(confirmEditNavigation(), true)
  dirty.current = true
  assert.equal(confirmEditNavigation(), false)
  assert.deepEqual(prompts, [first])
  detach()

  browser.location.href = edit
  browser.history.state = { plan: 42 }
  const remove = guardEditNavigation(browser, discardConfirmation(browser, dirty, saved))
  t.after(remove)
  browser.location.href = "/progress?tab=plans"
  browser.history.state = null
  handleEditNavigation(new Event("popstate"))
  assert.equal(browser.location.href, edit)
  assert.deepEqual(browser.history.state, { plan: 42 })
  assert.equal(confirmEditNavigation(), false)
  assert.deepEqual(prompts, [first, saved, saved])
  remove()
  assert.equal(confirmEditNavigation(), true)
})
