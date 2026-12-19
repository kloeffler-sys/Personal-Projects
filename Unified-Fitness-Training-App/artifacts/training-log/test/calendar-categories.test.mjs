import assert from "node:assert/strict"
import test from "node:test"
import { CATEGORIES, activityCategory, categoryDetails, categoryFor } from "../src/lib/calendar-categories.ts"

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
    for (const sport of ["swimming", "cycling", "elliptical", "stairmaster", "sauna"]) {
      assert.equal(categoryFor({ activityType: sport, competition }), competition ? "competition" : sport)
      assert.equal(categoryFor({ sport, competition }), competition ? "competition" : sport)
    }
  }
  assert.equal(categoryFor({ sport: "cycling" }), "cycling")
  assert.equal(activityCategory("cycling").label, "Bike")
})

test("unknown timed activities keep their names and gray fallback", () => {
  assert.equal(activityCategory("rowing").label, "rowing")
  assert.equal(categoryDetails(categoryFor({ activityType: "rowing" })).color, "#64748b")
  assert.equal(categoryFor({ activityType: "rowing", competition: true }), "competition")
})

test("legend lists only the ordered calendar categories with distinct colors", () => {
  assert.deepEqual(CATEGORIES.map(c => c.label), [
    "Run", "Race/Competition", "Lift", "Swim", "Bike", "Elliptical", "StairMaster", "Sauna",
  ])
  assert.equal(new Set(CATEGORIES.map(c => c.color.toLowerCase())).size, CATEGORIES.length)
  for (const item of CATEGORIES) assert.equal(categoryDetails(item.key), item)
})
