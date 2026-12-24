import assert from "node:assert/strict"
import test from "node:test"
import { addDays, weeksBetween } from "@workspace/planning"
import { calendarSessions, todaysPlan } from "../src/lib/today.ts"
import { plansByView, upNext } from "../src/lib/plan-views.ts"
import { activePlanForSport, localWeeklyActuals, volumeTimeline, volumeSeries } from "../src/lib/plan-volume.ts"
import { scheduledDrawing } from "../src/lib/plan-curve.ts"

const monday = "2027-01-04"
const day = n => addDays(monday, n)
const run = (n, distanceMiles, status = "planned") => ({
  id: "run-" + n, date: day(n), sport: "run", distanceMiles, status,
})
function plan(id, start, end, value, sessions = [], metric = "miles") {
  const totalWeeks = weeksBetween(day(start), day(end))
  return {
    id, name: "Plan " + id, startDate: day(start), targetDate: day(end), totalWeeks,
    createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-0" + id + "T00:00:00Z",
    programming: { interval: "month", sessions },
    phases: [{ weekStart: 1, weekEnd: totalWeeks, volumeTargets: value == null ? [] : [{ sport: "run", value, metric }] }],
  }
}
const actual = (start, end) => Array.from({ length: (end - start) / 7 + 1 }, (_, i) => ({ week: day(start + i * 7), miles: 5 }))

test("Today and Calendar retain results after ending and restore the full schedule on reopen", () => {
  const base = plan(1, -7, 13, 15, [run(-1, 10), run(0, 3), run(0, 1, "completed"), run(0, 2, "skipped"), run(6, 5)])
  const ended = { ...base, endedOn: monday }
  const next = plan(2, 7, 20, 30, [run(7, 6)])
  const club = { ...plan(3, 3, 16, 40, [run(3, 2)]), forGroup: true }
  const plans = [club, next, ended]
  assert.deepEqual(todaysPlan(plans, monday).sessions.map(s => s.status), ["completed", "skipped"])
  assert.deepEqual(calendarSessions(plans, "2027-01").map(s => s.distanceMiles), [10, 1, 2, 2, 6])
  assert.deepEqual(calendarSessions([base], "2027-01").map(s => s.distanceMiles), [10, 3, 1, 2, 5])
  const { active, upcoming } = plansByView(plans, day(1))
  assert.equal(active.length, 0)
  assert.equal(upNext(upcoming, "personal"), next)
  assert.equal(todaysPlan(plans, day(1)).kind, "none")
  assert.equal(todaysPlan(plans, day(7)).sessions[0].planId, next.id)
  assert.equal(base.programming.sessions.length, 5)
})

test("an ended plan contributes only past targets, a gap stays empty, and a never-started plan is invisible", () => {
  const ended = { ...plan(1, -7, 20, 12, [run(1, 99)]), endedOn: monday }
  const canceled = { ...plan(2, 0, 13, 33, [run(0, 44)]), endedOn: monday }
  const next = plan(3, 14, 20, 25, [run(14, 8)])
  const plans = [next, canceled, ended]
  const timeline = volumeTimeline(plans, "run", monday, day(-7), true)
  assert.equal(timeline.active, undefined)
  assert.equal(timeline.previous, ended)
  assert.equal(timeline.upcoming, next)
  const rows = volumeSeries(actual(-7, 0), timeline, "run", "miles", monday, true)
  assert.deepEqual(rows.map(p => [p.target, p.scheduled]), [[12, null], [null, null], [null, null], [25, 8]])
  const rolled = volumeSeries(actual(-7, 14), plans, "run", "miles", day(14), true)
  assert.deepEqual(rolled.map(p => p.target), rows.map(p => p.target))
})

test("the majority plan sets the split-week target and both contribute to the schedule", () => {
  for (const [last, first, expected] of [[2, 3, 25], [3, 4, 12], [1, 4, 25], [2, 5, 12]]) {
    const before = plan(1, -7, last, 12, [run(0, 2.1)])
    const after = plan(2, first, 13, 25, [run(first, 4.2), run(6), run(7, 20)])
    const plans = [after, before]
    const chart = volumeTimeline(plans, "run", monday, day(-7), true)
    assert.equal(chart.active, before)
    assert.equal(chart.upcoming, after)
    const points = volumeSeries(actual(-7, 0), chart, "run", "miles", monday, true)
    assert.deepEqual(points.map(p => p.target), [12, expected, 25])
    assert.deepEqual(points[1], { week: monday, actual: 5, target: expected, scheduled: 6.3, projected: 11.3, missing: 1 })
    assert.deepEqual(volumeSeries(actual(-7, 0), plans, "run", "miles", monday, false), points.slice(0, 2))
  }
})

test("New Year rollover changes the active plan while retaining earlier targets and the matching curve", () => {
  const previous = plan(1, -14, -1, 19)
  const current = plan(2, 0, 13, 20, [run(0, 15), run(7, 20)])
  assert.equal(activePlanForSport([previous, current], "run", day(-1)), previous)
  assert.equal(activePlanForSport([previous, current], "run", monday), current)
  const points = volumeSeries(actual(-14, 0), [previous, current], "run", "miles", monday, true)
  assert.deepEqual(points.map(p => p.target), [19, 19, 20, 20])
  assert.deepEqual(points.map(p => p.projected), [null, null, 20, 20])
  assert.equal(scheduledDrawing(points, monday).hasLeadIn, true)
  const mixed = volumeTimeline([current, plan(3, -14, -1, 155, [], "minutes")], "run", monday, day(-14), true)
  assert.deepEqual(mixed.metrics, ["miles", "minutes"])
  const goals = metric => volumeSeries(actual(-14, 0), mixed, "run", metric, monday, true).map(p => p.target)
  assert.deepEqual(goals("miles"), [null, null, 20, 20])
  assert.deepEqual(goals("minutes"), [155, 155, null, null])
})

test("legacy overlapping plans all appear on Today and Calendar, while graphs use only the latest personal schedule", () => {
  const old = plan(1, -7, 6, 16, [run(0, 4)])
  const recent = plan(3, 0, 6, 23, [run(0, 8)])
  const other = plan(2, 0, 6, 17, [run(0, 7)])
  const group = { ...plan(4, -7, 6, 44, [run(0, 12)]), forGroup: true }
  const joined = { ...plan(5, -7, 6, 55, [run(0, 20)]), following: { creatorName: "Coach" } }
  for (const plans of [[old, recent, other, group, joined], [other, group, joined, recent, old]]) {
    assert.equal(todaysPlan(plans, monday).sessions.length, 5)
    assert.equal(calendarSessions(plans, "2027-01").length, 5)
    assert.deepEqual(volumeSeries(actual(-7, 0), plans, "run", "miles", monday, true)
      .map(p => [p.target, p.scheduled]), [[16, null], [23, 8]])
  }
  const chart = (...plans) => volumeTimeline(plans, "run", monday, monday, true)
  assert.equal(chart(old, group, joined).active, old)
  assert.equal(chart({ ...old, phases: [] }, group, joined).active.id, old.id)
  assert.equal(chart(plan(1, -7, -1, 22), plan(2, 0, 6, null), joined, group).active, group)
  assert.equal(chart({ ...old, endedOn: monday }, joined).active, joined)
  assert.equal(chart(joined, { ...group, following: joined.following }).active, joined)
})

test("a browser across a Monday boundary buckets dated logs into its own weeks", () => {
  assert.deepEqual(localWeeklyActuals(2, monday, [
    { date: day(-1), distanceMiles: 2.2, durationSeconds: 90 },
    { date: monday, distanceMiles: 1.1, durationSeconds: 60 },
    { date: day(1), distanceMiles: 99, durationSeconds: 120 },
  ]), [
    { week: day(-7), miles: 2.2, minutes: 1.5, sessions: 1 },
    { week: monday, miles: 1.1, minutes: 1, sessions: 1 },
  ])
})
