import assert from "node:assert/strict"
import test from "node:test"
import { allowedMetrics } from "@workspace/planning"
import { dashboardProgress } from "../src/lib/dashboard-activities.ts"
import { dashboardCharts, glanceStats, statHint } from "../src/lib/dashboard-settings.ts"
import { chartStats, summaryText } from "../src/lib/glance-stats.ts"
import { calendarActivityLabel, calendarLegend, categoryFor } from "../src/lib/calendar-categories.ts"
import { changeSessionSport } from "../src/lib/plan-days.ts"
import { canLink, planComparison } from "../src/lib/plan-links.ts"
import { parsePlanText } from "../src/lib/plan-scan.ts"
import { trackProgress } from "../src/lib/track-progress.ts"

const date = "2026-12-23"
const previous = "2026-12-22"
const jump = value => ({ event: "vertical-jump", value })
const dash = value => ({ event: "40yd", value })
const session = {
  activityType: "track", id: 2, date, durationMinutes: 0, durationSeconds: null,
  results: [dash(4.79), dash(4.71), jump(69.85), jump(72.39), jump(71.12)],
}

test("At a glance counts every attempt and only offers time when logged", () => {
  assert.deepEqual(dashboardCharts(), ["strength", "running"])
  assert.deepEqual(dashboardCharts(["track"]), ["track"])
  assert.deepEqual(glanceStats.track, { stats: ["results", "seconds"], bars: "results" })
  assert.equal(statHint("track"), "Results + time")
  const progress = (...activities) => dashboardProgress({ activities, runs: [], lifts: [] }, date)
  const untimed = progress(session, { ...session, date: "2026-12-16", durationSeconds: 300 })
  assert.equal(untimed.workouts, 1)
  assert.equal(untimed.longestRun, null)
  assert.equal(untimed.byType.running.total.miles, 0)
  assert.deepEqual(chartStats("track", untimed.byType.track.total), ["results"])
  assert.deepEqual(summaryText("track", untimed.byType.track.total), { value: "5 results", detail: "1 session" })
  const { days, total } = progress(session, { ...session, date: previous, results: [dash(4.8)], durationSeconds: 102 }).byType.track
  assert.deepEqual(days.map(day => day.results), [0, 0, 0, 0, 0, 1, 5])
  assert.deepEqual(chartStats("track", total), ["results", "seconds"])
  assert.deepEqual(summaryText("track", total), { value: "6 results", detail: "1:42 · 2 sessions" })
})

test("Progress selects the latest event and merges same-day bests in chronological order", () => {
  const range = { dateFrom: previous, dateTo: date }
  const old = { ...session, id: 8, date: previous, results: [dash(4.92), jump(68.58)] }
  const other = { ...session, id: 1, results: [jump(71.12), dash(4.6)] }
  const data = [session, other, old, { ...session, date: "2026-12-24" }, { ...session, date: "2026-11-01" }]
  assert.equal(trackProgress([], range), null)
  assert.equal(trackProgress([{ ...session, results: [] }], range), null)
  assert.equal(trackProgress([session], range, "rsi").points.length, 1)
  const initial = trackProgress(data, range)
  assert.equal(initial.event.key, "vertical-jump")
  assert.deepEqual(initial.events.map(e => e.key), ["40yd", "vertical-jump"])
  assert.deepEqual(initial.points.map(p => [p.date, p.amount]), [[previous, 27], [date, 28.5]])
  assert.deepEqual(trackProgress(data, range, "40yd").points.map(p => p.amount), [4.92, 4.6])
})

test("Calendar includes the plum category only for a matching workout or plan", () => {
  assert.equal(calendarActivityLabel(session), "Track & Jumps")
  assert.deepEqual(calendarLegend({}, []), [])
  const days = { [date]: { runs: [], lifts: [], activities: [session, { ...session, competition: true }] } }
  assert.deepEqual(calendarLegend(days, []).map(c => c.key), ["competition", "track"])
  assert.equal(calendarLegend({}, [{ sport: "track" }])[0].color, "#8F6A8A")
  assert.equal(categoryFor({ ...session, competition: true }), "competition")
})

test("A track plan accepts sessions or minutes and compares only track results", () => {
  const planned = changeSessionSport({ date, sport: "run", title: "Run", runType: "Easy", distanceMiles: 3 }, "track")
  assert.deepEqual(planned, { date, sport: "track", title: "Track & Jumps" })
  assert.deepEqual(allowedMetrics("track"), ["sessions", "minutes"])
  assert.equal(canLink(planned, { date, sport: "run", kind: "run" }, date), false)
  assert.equal(canLink(planned, { date, sport: "cycling", kind: "activity" }, date), false)
  assert.equal(canLink(planned, { date, sport: "track", kind: "activity" }, date), true)
  const results = [...session.results, { event: "800m", value: 118.42 }, { event: "rsi", value: 2.14 }]
  assert.equal(planComparison(30, { ...session, results }), "Planned 30 min · Did 40 yd 4.71 s · Vertical jump 28.5 in · +2 more")
  assert.equal(planComparison(undefined, { ...session, durationSeconds: 180 }), "Did 40 yd 4.71 s · Vertical jump 28.5 in · 3 min")
})

test("Scanning recognizes track terms only when no existing activity matched", () => {
  const scan = title => parsePlanText(date + " " + title).sessions[0]?.sport
  for (const name of ["Sprint", "Sprints", "Sprinting", "vertical jump", "broad jump", "long jump",
    "triple jump", "high jump", "box jumps", "plyometrics", "Plyos"]) assert.equal(scan(name), "track", name)
  for (const name of ["track", "jump", "jump rope", "6 x 400 m"]) assert.equal(scan(name), undefined, name)
  assert.equal(scan("Easy run with sprints"), "run")
  assert.equal(scan("Bike sprints"), "cycling")
  assert.equal(scan("Jump squats"), "strength")
  assert.equal(scan("HIIT with box jumps"), "conditioning")
  assert.equal(scan("Soccer sprints"), "sports")
})
