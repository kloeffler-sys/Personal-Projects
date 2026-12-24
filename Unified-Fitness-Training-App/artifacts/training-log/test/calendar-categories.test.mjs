import assert from "node:assert/strict"
import test from "node:test"
import { activityDetails, sportTypes, timedActivityNames, workoutTypes } from "@workspace/planning"
import {
  CATEGORIES, activityCategory, calendarActivityLabel, calendarLegend, categoryColor, categoryDetails, categoryFor, categoryStyle, eventColors,
  sameDayResults, sportColor, sportStyle,
} from "../src/lib/calendar-categories.ts"

test("every run subtype shares the Run swatch except Race", () => {
  for (const type of ["Easy", "Tempo", "Interval", "Long Run", "Long", "Trail", "Recovery", "Other", "Imported"]) {
    assert.equal(categoryFor({ type }), "run", type)
  }
  assert.equal(categoryFor({ type: "Race" }), "competition")
})

test("competitions override sport colors for lifts, timed activities and plans", () => {
  for (const competition of [false, true]) {
    assert.equal(categoryFor({ exerciseNames: [], competition }), competition ? "competition" : "lift")
    assert.equal(categoryFor({ sport: "strength", competition }), competition ? "competition" : "lift")
    assert.equal(categoryFor({ sport: "run", competition }), competition ? "competition" : "run")
    for (const sport of Object.keys(timedActivityNames)) {
      assert.equal(categoryFor({ activityType: sport, competition }), competition ? "competition" : sport)
      assert.equal(categoryFor({ sport, competition }), competition ? "competition" : sport)
    }
  }
  assert.equal(categoryFor({ sport: "cycling" }), "cycling")
  assert.equal(activityCategory("cycling").label, "Bike")
})

test("all Sports games share one color and only an explicit competition changes it", () => {
  assert.equal(categoryDetails("sports").color, "#C257A8")
  for (const { value, label } of sportTypes) {
    const details = { sportType: value, sportSession: "game", sportName: value === "other" ? "Spikeball" : null }
    const logged = { activityType: "sports", ...details }
    const planned = { sport: "sports", ...details }
    for (const entry of [logged, planned]) {
      assert.equal(categoryFor(entry), "sports")
      assert.equal(categoryFor({ ...entry, competition: true }), "competition")
    }
    const name = (details.sportName ?? label) + " game"
    assert.equal(calendarActivityLabel(logged), name)
    assert.equal(calendarActivityLabel({ ...logged, competition: true }), name)
  }
})

test("unknown timed activities keep their names and gray fallback", () => {
  assert.equal(calendarActivityLabel({ activityType: "moonwalking" }), "moonwalking")
  assert.equal(categoryDetails(categoryFor({ activityType: "moonwalking" })).color, "#7A7A7A")
  assert.equal(categoryFor({ activityType: "moonwalking", competition: true }), "competition")
})

test("each new type keeps its specific label and shares one activity color until marked as a competition", () => {
  const colors = { rowing: "#397EAC", skiing: "#858DAD", hiking: "#7B9B4B", conditioning: "#AF6B5A", mobility: "#EAA29A" }
  for (const [sport, options] of Object.entries(activityDetails)) {
    assert.equal(categoryDetails(sport).color, colors[sport])
    assert.equal(calendarActivityLabel({ activityType: sport }), timedActivityNames[sport])
    for (const { value: activityDetail, label } of options) {
      const log = { activityType: sport, activityDetail }
      assert.equal(calendarActivityLabel(log), label)
      for (const entry of [log, { sport, activityDetail }]) {
        assert.equal(categoryFor(entry), sport)
        assert.equal(categoryFor({ ...entry, competition: true }), "competition")
      }
    }
  }
})

test("legend includes logged and planned categories once, in workout order, and leaves empty months blank", () => {
  assert.deepEqual(CATEGORIES.filter(c => c.key !== "competition").map(c => c.key === "lift" ? "strength" : c.key), workoutTypes)
  for (const item of CATEGORIES) assert.equal(categoryDetails(item.key), item)
  const days = {
    "2026-12-20": { runs: [{ type: "Easy" }], lifts: [], activities: [{ activityType: "hiking" }, { activityType: "rowing" }] },
    "2026-12-21": { runs: [], lifts: [], activities: [{ activityType: "rowing" }, { activityType: "conditioning", competition: true }] },
  }
  const planned = [{ sport: "mobility" }, { sport: "strength" }, { sport: "rowing" }]
  assert.deepEqual(calendarLegend(days, planned).map(c => c.label), ["Lift", "Run", "Race/Competition", "Rowing", "Hike/Ruck", "Mobility"])
  assert.deepEqual(calendarLegend({}, planned).map(c => c.label), ["Lift", "Rowing", "Mobility"])
  assert.deepEqual(calendarLegend({}, [{ sport: "rowing", competition: true }]).map(c => c.key), ["competition"])
  assert.deepEqual(calendarLegend({}, []), [])
})

test("a monthly event adds one flag and does not count as a workout or hide a competition", () => {
  const events = [{ sport: "run" }, { sport: null }]
  assert.deepEqual(calendarLegend({}, [], events), [
    { key: "event", label: "Event", color: categoryDetails("competition").color },
  ])
  const planned = [{ competition: true, sport: "run" }]
  const days = { "2027-01-11": { runs: [{ type: "Race" }], lifts: [], activities: [] } }
  assert.deepEqual(calendarLegend(days, planned, events).map(c => c.key), ["event", "competition"])
  assert.deepEqual(calendarLegend(days, planned, []).map(c => c.key), ["competition"])
})

test("a linked competition on race day keeps its own result in the grid and day panel", () => {
  const date = "2027-01-11"
  const race = { competition: true, date, workout: { kind: "run", workoutId: 1, date } }
  const ordinary = { date, workout: { kind: "lift", workoutId: 2, date } }
  const differentDay = { date, workout: { kind: "activity", workoutId: 3, date: "2027-01-12" } }
  const sessions = [race, ordinary, differentDay]
  assert.deepEqual([...sameDayResults(sessions, [{ date }])], ["lift-2"])
  assert.deepEqual([...sameDayResults(sessions, [{ date: "2027-01-12" }])], ["run-1", "lift-2"])
  assert.deepEqual([...sameDayResults(sessions, [])], ["run-1", "lift-2"])
})

const categories = [...CATEGORIES, categoryDetails("unknown")]
const channels = color => color.slice(1).match(/../g).map(part => parseInt(part, 16) / 255)

test("calendar colors are unique and avoid action, success, award and orange shades", () => {
  const reserved = new Set([
    "#3D7EEA", "#3370D8", "#8DB4F5", "#2F6BD6", "#3F8A63", "#7CC49C", "#2F7350",
    "#CDA349", "#E2C277", "#8A6A1F", "#A9AEB4", "#6B7178",
  ])
  for (const { key, color } of categories) {
    assert.match(color, /^#[\da-f]{6}$/i)
    assert.ok(!reserved.has(color.toUpperCase()), key + " uses a reserved or duplicate color")
    reserved.add(color.toUpperCase())
    const [r, g, b] = channels(color)
    // In the orange sector red is highest and blue lowest.
    if (r > g && g > b) {
      const hue = 60 * (g - b) / (r - b)
      const saturation = (r - b) / (1 - Math.abs(r + b - 1))
      assert.ok(hue < 15 || hue > 40 || saturation <= 0.5, key + " is orange")
    }
  }
})

test("workout icons and dashboard bars map strength to Lift and use each sport's calendar color", () => {
  for (const { key } of CATEGORIES) {
    if (key === "competition") continue
    const sport = key === "lift" ? "strength" : key
    assert.equal(sportColor(sport), categoryColor(key))
    assert.deepEqual(sportStyle(sport), categoryStyle(key))
  }
})

function luminance(rgb) {
  const [r, g, b] = rgb.map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

test("calendar event text meets AA on every fill in light and dark modes", () => {
  for (const { key, color } of categories) {
    const { textColor, backgroundColor } = eventColors(key)
    assert.equal(textColor, "light-dark(white, black)")
    const [, lightColor, percent, darkColor] = backgroundColor.match(
      /^light-dark\(color-mix\(in srgb, (#[\da-f]+) (\d+)%, black\), (#[\da-f]+)\)$/i,
    )
    assert.equal(lightColor, color)
    assert.equal(darkColor, color)
    const light = luminance(channels(color).map(c => c * Number(percent) / 100))
    const dark = luminance(channels(color))
    assert.ok(1.05 / (light + 0.05) >= 4.5, key + " light")
    assert.ok((dark + 0.05) / 0.05 >= 4.5, key + " dark")
  }
})
