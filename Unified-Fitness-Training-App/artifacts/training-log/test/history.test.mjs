import test from "node:test"
import assert from "node:assert/strict"
import { metersToMiles } from "@workspace/planning"
import { formatPace } from "../src/lib/utils.ts"
import { activityHref, historyItems, historySelection, historyUrl, legacyWorkout, matchesHistory } from "../src/workout/history.ts"

const session = { id: 1, date: "2026-12-15", createdAt: "2026-12-15T12:00:00Z" }
const items = historyItems(
  [{ ...session, name: "Pull", exerciseNames: ["Lat pulldown"], setCount: 3, exerciseCount: 1, totalTonnage: 500 }],
  [{ ...session, type: "Long Run", durationSeconds: 1799, distanceMiles: 3, paceMinsPerMile: 1799 / 180,
    createdAt: "2026-12-15T14:00:00Z", treadmill: true, inclinePercent: 0, rpe: 7 }],
  [{ ...session, date: "2026-12-14", activityType: "swimming", durationMinutes: 60, durationSeconds: 3611, notes: "Drills" },
    { ...session, id: 2, date: "2026-12-13", activityType: "cycling", durationMinutes: 40 }],
)

test("combined history sorts by workout day, then creation time, and preserves saved metrics", () => {
  const [run, lift, swim, ride] = items
  assert.deepEqual(items.map(item => item.sport), ["run", "strength", "swimming", "cycling"])
  assert.equal(run.name, "Long Run")
  assert.match(run.summary, /10:00 \/mi/)
  assert.equal(formatPace(1799 / 180), "10:00 /mi")
  assert.match(run.details, /Treadmill · 0% incline · RPE 7\/10/)
  assert.equal(lift.summary, "3 sets · 500 lbs")
  assert.equal(swim.summary, "1:00:11")
  assert.equal(ride.summary, "40:00")
})

test("history filters search exercises, dates, notes and activity names within the selected sport", () => {
  assert.deepEqual(items.filter(item => matchesHistory(item, "strength", " PULLDOWN ")), [items[1]])
  assert.deepEqual(items.filter(item => matchesHistory(item, "all", "drills")), [items[2]])
  assert.deepEqual(items.filter(item => matchesHistory(item, "run", "2026-12-15")), [items[0]])
  assert.deepEqual(items.filter(item => matchesHistory(item, "all", "bike")), [items[3]])
  assert.deepEqual(items.filter(item => matchesHistory(item, "all", "lifting")), [items[1]])
  assert.equal(items.some(item => matchesHistory(item, "cycling", "drills")), false)
})

test("Sports history can be filtered by category or searched by sport, session and custom name", () => {
  const game = { ...session, activityType: "sports", durationMinutes: 90, sportSession: "game" }
  const sports = historyItems([], [], [
    { ...game, sportType: "soccer" },
    { ...game, id: 2, sportType: "rugby", sportSession: "practice" },
    { ...game, id: 3, sportType: "other", sportName: "Spikeball" },
  ])
  assert.deepEqual(sports.map(item => item.name), ["Soccer game", "Rugby practice", "Spikeball game"])
  const list = [...sports, ...items]
  assert.deepEqual(list.filter(item => matchesHistory(item, "all", "sports")), sports)
  assert.deepEqual(list.filter(item => matchesHistory(item, "sports", "")), sports)
  assert.deepEqual(list.filter(item => matchesHistory(item, "sports", "RUGBY")), [sports[1]])
  assert.deepEqual(list.filter(item => matchesHistory(item, "all", "spikeball")), [sports[2]])
  assert.equal(historySelection(new URLSearchParams("sport=sports")).sport, "sports")
})

test("History and Done today show each recorded StairMaster measure and keep distance and time", () => {
  const climb = { ...session, activityType: "stairmaster", durationMinutes: 25 }
  const summary = details => historyItems([], [], [{ ...climb, ...details }])[0].summary
  assert.equal(summary({ floorsClimbed: 64, stepsClimbed: 1024 }), "64 floors · 1,024 steps · 25:00")
  assert.equal(summary({ floorsClimbed: 1, stepsClimbed: 1 }), "1 floor · 1 step · 25:00")
  assert.equal(summary({ floorsClimbed: 64, distanceMiles: 1.2 }), "64 floors · 1.2 mi · 25:00")
  assert.equal(summary({ stepsClimbed: 350, durationSeconds: 1508 }), "350 steps · 25:08")
  assert.equal(summary({}), "25:00")
  assert.equal(summary({ activityType: "cycling", floorsClimbed: 64, stepsClimbed: 1024 }), "25:00")
})

test("history filters and searches by category or specific type while keeping each activity's units", () => {
  const log = (activityType, activityDetail, distanceMiles, carriedWeightLbs) =>
    ({ ...session, activityType, activityDetail, distanceMiles, carriedWeightLbs, durationMinutes: 8 })
  const list = historyItems([], [], [
    log("rowing", "indoor-row", metersToMiles(2000)), log("skiing", "ski-erg", metersToMiles(500)),
    log("skiing", "cross-country-ski", 3.25), log("hiking", "ruck", 5, 35), log("hiking", "walk"),
    log("mobility", "yoga"), log("mobility", "stretching"), log("conditioning", "hyrox"),
  ])
  assert.deepEqual(list.slice(0, 4).map(item => item.summary),
    ["2,000 m · 8:00", "500 m · 8:00", "3.25 mi · 8:00", "5 mi · 35 lb · 8:00"])
  const matches = (search, sport = "all", detail) => list.filter(item => matchesHistory(item, sport, search, detail)).map(item => item.name)
  assert.deepEqual(matches("rowing"), ["Indoor row"])
  assert.deepEqual(matches("skiing"), ["SkiErg", "Cross-country ski"])
  assert.deepEqual(matches("ruck"), ["Ruck"])
  assert.deepEqual(matches("hiking"), ["Ruck", "Walk"])
  assert.deepEqual(matches("YOGA"), ["Yoga"])
  assert.deepEqual(matches("mobility"), ["Yoga", "Stretching"])
  assert.deepEqual(matches("", "mobility", "stretching"), ["Stretching"])
  assert.deepEqual(matches("yoga", "mobility", "stretching"), [])
  assert.deepEqual(matches("", "conditioning"), ["Hyrox"])
})

test("deep links distinguish identical workout IDs and fall back to all sports", () => {
  for (const kind of ["run","lift","activity"]) {
    const url = kind === "lift" ? "/lifts/1" : "/workouts/" + kind + "/1"
    assert.equal(activityHref(kind, 1), url)
    assert.equal(legacyWorkout(new URLSearchParams("tab=history&sport=run&" + kind + "=1")), url)
    assert.equal(legacyWorkout(new URLSearchParams(kind + "=1")), undefined)
  }
  assert.equal(historyUrl("run"), "/workout?tab=history&sport=run")
  assert.equal(legacyWorkout(new URLSearchParams("tab=history&run=bad")), undefined)
  assert.equal(historySelection(new URLSearchParams("sport=invalid")).sport, "all")
  assert.equal(historySelection(new URLSearchParams("sport=strength")).sport, "strength")
})
