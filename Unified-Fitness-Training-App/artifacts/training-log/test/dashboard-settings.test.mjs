import assert from "node:assert/strict"
import test from "node:test"
import { chartLabels, dashboardCharts, initials } from "../src/lib/dashboard-settings.ts"

test("new and older profiles open with running and lifting, with an independent selection", () => {
  const selected = dashboardCharts()
  assert.deepEqual(selected, ["running", "strength"])
  selected.pop()
  assert.deepEqual(dashboardCharts([]), ["running", "strength"])
  assert.deepEqual(dashboardCharts(["cycling", "unknown", "swimming", "cycling"]), ["cycling", "swimming"])
  assert.deepEqual(dashboardCharts(["sauna"]), ["sauna"])
  assert.deepEqual(Object.keys(chartLabels).slice(-2), ["sports", "sauna"])
  assert.deepEqual(dashboardCharts(["sports"]), ["sports"])
})

test("profile initials use first and last names and support clearing the display name", () => {
  assert.equal(initials("  Alex  Lee Taylor "), "AT")
  assert.equal(initials("alex"), "A")
  assert.equal(initials("   "), "")
  assert.equal(initials(null), "")
})
