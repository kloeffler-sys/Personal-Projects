import assert from "node:assert/strict"
import test from "node:test"
import {
  activityDetails, activityLabel, allowedMetrics, allowsDistance, formatActivityDistance,
  metersToMiles, programmingSchema, sessionSchema, sportMatches, sportNames,
} from "@workspace/planning"
import { addSessionToDay, changeActivityDetail, changeSessionSport, copyWeek, duplicateSession } from "../src/lib/plan-days.ts"
import { parsePlanText } from "../src/lib/plan-scan.ts"
import { planComparison } from "../src/lib/plan-links.ts"
import { dashboardProgress } from "../src/lib/dashboard-activities.ts"
import { summaryText } from "../src/lib/glance-stats.ts"

const date = "2028-01-03"
const session = sport => addSessionToDay([], date, sport, crypto.randomUUID())[0]
test("every activity detail has a name, a parent fallback and the right training units", () => {
  for (const [sport, options] of Object.entries(activityDetails)) {
    assert.equal(activityLabel(sport), sportNames[sport])
    for (const { value, label } of options) {
      assert.equal(activityLabel(sport, { activityDetail: value }), label)
      assert.equal(activityLabel("cycling", { activityDetail: value }), "Bike")
    }
  }
  assert.equal(activityLabel("sports", { sportType: "soccer", sportSession: "practice" }), "Soccer practice")
  assert.deepEqual(allowedMetrics("rowing"), ["minutes", "sessions"])
  assert.deepEqual(allowedMetrics("skiing"), ["minutes", "miles", "sessions"])
  assert.deepEqual(allowedMetrics("hiking"), ["miles", "minutes", "sessions"])
  for (const sport of ["mobility", "conditioning"]) assert.deepEqual(allowedMetrics(sport), ["sessions", "minutes"])
  assert.ok(!allowsDistance("rowing") && !allowsDistance("skiing", "ski-erg"))
  assert.ok(allowsDistance("skiing", "cross-country-ski") && allowsDistance("hiking"))
})

test("automatic names follow the detail, edited titles stay, and copies keep the detail", () => {
  const old = { interval: "weeks", weeks: 1, sessions: [session("cycling")] }
  assert.deepEqual(programmingSchema.parse(old), old)
  const yoga = changeActivityDetail(session("mobility"), "yoga")
  assert.equal(yoga.title, "Yoga")
  assert.equal(changeActivityDetail(yoga, "pilates").title, "Pilates")
  assert.equal(changeActivityDetail(yoga, null).title, "Mobility")
  assert.equal(changeActivityDetail(yoga, "pilates", true).title, "Yoga")
  assert.equal(changeActivityDetail({ ...yoga, title: "Morning" }, "pilates").title, "Morning")
  assert.equal(changeSessionSport(yoga, "cycling").activityDetail, undefined)
  assert.equal(sessionSchema.parse({ ...yoga, sport: "cycling" }).activityDetail, undefined)
  assert.equal(duplicateSession([yoga], yoga.id, crypto.randomUUID())[1].activityDetail, "yoga")
  const copied = copyWeek([yoga], { sourceMonday: date, weeks: 1, mode: "add", window: { from: date, to: "2028-01-31" },
    planEnd: "2028-01-31", newId: () => crypto.randomUUID() })
  assert.equal(copied.sessions.at(-1).activityDetail, "yoga")
  const ski = { ...session("skiing"), distanceMiles: 3.5 }
  assert.equal(changeActivityDetail(ski, "ski-erg").distanceMiles, undefined)
  assert.equal(sessionSchema.parse({ ...ski, activityDetail: "ski-erg" }).distanceMiles, undefined)
  assert.ok(sportMatches("hiking", "activity", "hiking"))
})

test("meters round trip and linked workout comparisons use the actual activity and type", () => {
  for (const m of [500, 2000, 5000, 21097]) {
    const miles = metersToMiles(m)
    const expected = m.toLocaleString("en-US") + " m"
    assert.equal(formatActivityDistance(miles, "rowing"), expected)
    assert.equal(formatActivityDistance(miles, "skiing", "ski-erg"), expected)
    const comparison = planComparison(30, { activityType: "skiing", activityDetail: "ski-erg", distanceMiles: miles, durationSeconds: 480 }, 5)
    assert.equal(comparison, "Planned 5 mi · 30 min · Did " + expected + " in 8:00")
  }
  for (const sport of ["cycling", "swimming", "elliptical", "stairmaster", "hiking", "skiing"])
    assert.equal(formatActivityDistance(3.25, sport), "3.25 mi")
})

test("At a glance shows rowing meters, mixed skiing miles and no running or lifting totals", () => {
  const entry = (activityType, activityDetail, distanceMiles) => ({ activityType, activityDetail, date, distanceMiles, durationSeconds: 480 })
  const { byType, longestRun, avgPace, workouts } = dashboardProgress({ runs: [], lifts: [], activities: [
    entry("rowing", "indoor-row", metersToMiles(2000)), entry("skiing", "ski-erg", metersToMiles(2000)),
    entry("skiing", "downhill-ski", 4), entry("hiking", "ruck", 5), entry("mobility", "yoga"), entry("conditioning", "hiit"),
  ] }, date)
  assert.equal(workouts, 6)
  assert.equal(longestRun, null)
  assert.equal(avgPace, null)
  assert.equal(byType.strength.total.volume, 0)
  assert.equal(byType.running.total.miles, 0)
  assert.deepEqual(summaryText("rowing", byType.rowing.total), { value: "2,000 m", detail: "8:00 · 1 session" })
  assert.deepEqual(summaryText("skiing", byType.skiing.total), { value: "5.24 mi", detail: "16:00 · 2 sessions" })
})

test("scanning prioritizes established activities, identifies cross-training and skips ambiguous entries", () => {
  const scan = title => parsePlanText(date + " " + title)
  for (const [title, sport, detail] of [
    ["rowing", "rowing"], ["rower", "rowing", "indoor-row"], ["row erg", "rowing", "indoor-row"],
    ["skiing", "skiing"], ["ski erg", "skiing", "ski-erg"], ["hike", "hiking", "hike"], ["hiking", "hiking", "hike"],
    ["ruck", "hiking", "ruck"], ["rucking", "hiking", "ruck"], ["walk", "hiking", "walk"],
    ...["yoga", "mobility", "Pilates", "stretching"].map(t => [t, "mobility", t.toLowerCase()]),
    ...["CrossFit", "Hyrox", "HIIT"].map(t => [t, "conditioning", t.toLowerCase()]),
    ["Barbell row 4x8", "strength"], ["Walking lunges", "strength"], ["Farmer's walk", "strength"], ["Easy run then yoga", "run"],
  ]) {
    const [row] = scan(title).sessions
    assert.equal(row?.sport, sport, title)
    assert.equal(row.activityDetail, detail, title)
  }
  for (const title of ["row", "rows", "Yoga and rowing", "HIIT and basketball"]) assert.equal(scan(title).skipped, 1)
})
