import assert from "node:assert/strict"
import test from "node:test"
import { curveMonotoneX, line } from "d3-shape"
import { scheduledDrawing, curveAfterLeadIn } from "../src/lib/plan-curve.ts"

function plan(targets, start) {
  return targets.map((target, i) => ({
    week: "week" + i, target, projected: i < start ? null : target,
    actual: i <= start ? 1 : null, scheduled: i < start ? null : i === start ? target - 1 : target,
  }))
}

function path(rows, key, curve = curveMonotoneX) {
  return line().defined(row => row[key] != null).x((row, i) => i * 30).y(row => row[key]).curve(curve)(rows)
}

function scheduledPath(rows, start) {
  const { data, hasLeadIn } = scheduledDrawing(rows, rows[start].week)
  return path(data, "scheduledPlot", hasLeadIn ? curveAfterLeadIn : curveMonotoneX)
}

test("a matching projection borrows just the prior target without changing the schedule, actuals or tooltip", () => {
  const points = plan([8, 12, 15, 18], 2).map(Object.freeze)
  const { data, hasLeadIn } = scheduledDrawing(points, "week2")
  assert.equal(hasLeadIn, true)
  assert.deepEqual(data.map(p => p.scheduledPlot), [null, 12, 15, 18])
  assert.deepEqual(data.map(({ scheduledPlot, ...row }) => row), points)
  assert.equal(data[1].projected, null)
  assert.equal(data[1].scheduled, null)
  assert.equal(data[2].scheduled, 14)
  assert.equal(scheduledDrawing(plan([0, 0, 5], 1), "week1").hasLeadIn, true)
})

test("no lead-in with a different value, missing previous target, no schedule or no preceding row", () => {
  const mismatch = plan([15, 18, 22], 1)
  mismatch[1].projected += 0.000001
  for (const [rows, week] of [
    [mismatch, "week1"], [plan([15, null, 22], 2), "week2"],
    [plan([12, 16, 20], 3), "week1"], [plan([12, 16, 20], 0), "week0"],
    [plan([12, 16, 20], 1), "missing"], [plan([null, null], 2), "week1"],
  ]) {
    const { data, hasLeadIn } = scheduledDrawing(rows, week)
    assert.equal(hasLeadIn, false)
    assert.deepEqual(data.map(p => p.scheduledPlot), rows.map(p => p.projected))
  }
})

test("the whole Scheduled path coincides with the target from Today across phase changes", () => {
  const start = 2
  for (const targets of [
    [15, 15, 15, 25, 25, 25, 10],
    [12, 15, 20, 22, 26, 33, 36],
    [40, 35, 30, 15, 10, 15, 22],
  ]) {
    const rows = plan(targets, start)
    const target = path(rows, "target")
    // Keep the target's exact cubic control points starting at Today.
    const expected = "M60," + targets[start] + "C" + target.split("C").slice(start + 1).join("C")
    assert.notEqual(path(rows, "projected"), expected, "a fresh monotone curve would start with the wrong tangent")
    assert.equal(scheduledPath(rows, start), expected)
  }
})

test("with no weeks ahead the line only moves to Today and draws no earlier segment", () => {
  assert.equal(scheduledPath(plan([12, 15, 18], 2), 2), "M60,18")
})

test("a changed week follows its real value with no overshoot, leaving distant segments aligned", () => {
  const rows = plan([10, 12, 15, 17, 21, 30, 34, 38, 43, 49], 2)
  rows[5].projected = 13.25
  const segments = scheduledPath(rows, 2).split("C")
  assert.equal(segments.shift(), "M60,15")
  assert.equal(segments.length, rows.length - 3)
  const target = path(rows, "target").split("C").slice(3)
  assert.equal(segments[0], target[0])
  assert.equal(segments.at(-1), target.at(-1))
  for (const [i, segment] of segments.entries()) {
    const [x1, y1, x2, y2, x, y] = segment.split(",").map(Number)
    const before = rows[i + 2].projected
    const after = rows[i + 3].projected
    assert.equal(x, (i + 3) * 30)
    assert.equal(y, after)
    assert.ok(x - 30 <= x1 && x1 <= x2 && x2 <= x)
    // The cubic is contained in the convex hull of its endpoints and controls.
    for (const control of [y1, y2]) {
      assert.ok(control >= Math.min(before, after) && control <= Math.max(before, after))
    }
  }
})
