import assert from "node:assert/strict"
import test from "node:test"
import {
  activePlanForSport, chartMetrics, draftWeekRow, draftWeekRows, loggedWeeks, planWeekForChartWeek,
  scheduledWeeks, targetForWeek, volumeSeries, weeklyTarget, weekTotals,
} from "../src/lib/plan-volume.ts"

const goal = (sport, metric, value) => ({ sport, metric, value })
const phase = (weekStart, weekEnd, ...volumeTargets) => ({ weekStart, weekEnd, volumeTargets })
const plan = {
  startDate: "2026-03-04", targetDate: "2026-03-31", totalWeeks: 4, focusAreas: ["Power"],
  updatedAt: "2026-03-05T12:00:00Z",
  phases: [
    phase(1, 2, goal("run", "miles", 15), goal("cycling", "minutes", 45)),
    phase(3, 4, goal("run", "minutes", 120), goal("strength", "sessions", 0)),
  ],
}

test("Monday, Wednesday and Sunday starts use the week covering most calendar days across DST", () => {
  for (const [start, weeks] of [
    ["2026-03-02", [1, 2, 3]], ["2026-03-04", [1, 2, 3]], ["2026-03-08", [0, 1, 2]],
  ]) {
    assert.deepEqual(["2026-03-02", "2026-03-09", "2026-03-16"].map(day => planWeekForChartWeek(start, day)), weeks)
  }
  assert.equal(planWeekForChartWeek("2026-04-01", "2026-04-06"), 2)
  assert.equal(planWeekForChartWeek("2026-10-28", "2026-11-02"), 2)
})

test("phase transitions select a matching metric and preserve explicit zero and cleared targets", () => {
  assert.equal(weeklyTarget(plan, "run", "2026-02-23"), null)
  assert.deepEqual(weeklyTarget(plan, "run", "2026-03-02"), { metric: "miles", value: 15 })
  assert.deepEqual(weeklyTarget(plan, "run", "2026-03-09"), { metric: "miles", value: 15 })
  assert.deepEqual(weeklyTarget(plan, "run", "2026-03-16"), { metric: "minutes", value: 120 })
  assert.deepEqual(weeklyTarget(plan, "strength", "2026-03-16"), { metric: "sessions", value: 0 })
  assert.equal(weeklyTarget(plan, "cycling", "2026-03-16"), null)
  assert.equal(weeklyTarget(plan, "run", "2026-04-06"), null)
  const legacy = { ...plan, phases: [{ weekStart: 1, weekEnd: 4, weeklyMileageTarget: 12, weeklyStrengthSessions: 3 }] }
  assert.deepEqual(weeklyTarget(legacy, "run", "2026-03-02"), { metric: "miles", value: 12 })
  assert.deepEqual(weeklyTarget(legacy, "strength", "2026-03-02"), { metric: "sessions", value: 3 })
  legacy.phases[0].volumeTargets = []
  assert.equal(weeklyTarget(legacy, "run", "2026-03-02"), null)
})

test("most recently updated active plan wins regardless of focus, ignoring wrong sports and dates", () => {
  const recent = { ...plan, updatedAt: "2026-03-08T12:00:00Z" }
  const ended = { ...recent, targetDate: "2026-03-09" }
  const future = { ...recent, startDate: "2026-03-11" }
  const otherSport = { ...recent, phases: [phase(1, 4, goal("sauna", "sessions", 1))] }
  const plans = [ended, future, otherSport, plan, recent]
  assert.equal(activePlanForSport(plans, "run", "2026-03-10"), recent)
  assert.equal(activePlanForSport(plans, "cycling", "2026-03-10"), recent)
  assert.equal(activePlanForSport(plans, "strength", "2026-03-10"), recent)
  assert.equal(activePlanForSport(plans, "swimming", "2026-03-10"), null)
  assert.equal(activePlanForSport([plan], "run", plan.targetDate), plan)
  assert.equal(activePlanForSport([{ ...plan, targetDate: null }], "run", "2026-04-01"), null)
})

test("mixed metrics keep separate series with gaps, future actuals stay empty and lookahead is bounded", () => {
  const today = "2026-03-10"
  const actual = [
    { week: "2026-03-02", miles: 11, minutes: 60 },
    { week: "2026-03-09", miles: 4, minutes: 23 },
  ]
  assert.deepEqual(chartMetrics(plan, "run", "2026-03-18"), ["minutes", "miles"])
  assert.deepEqual(chartMetrics(null, "sauna", today), ["sessions"])
  const miles = volumeSeries(actual, plan, "run", "miles", today, false)
  assert.deepEqual(miles.map(row => [row.actual, row.target]), [[11, 15], [4, 15]])
  const minutes = volumeSeries(actual, plan, "run", "minutes", today, true)
  assert.deepEqual(minutes.map(row => [row.actual, row.target]),
    [[60, null], [23, null], [null, 120], [null, 120], [null, null]])
  assert.equal(minutes.at(-1).week, "2026-03-30")
  const long = { ...plan, totalWeeks: 30, targetDate: null, phases: [phase(1, 30, goal("run", "miles", 10))] }
  assert.equal(volumeSeries(actual, long, "run", "miles", today, true).length, actual.length + 12)
  assert.equal(volumeSeries(actual, null, "run", "miles", today, true).length, actual.length)
})

test("run and strength logs count each session, sum exact durations and omit future dates", () => {
  const totals = loggedWeeks([
    { date: "2026-03-08", durationSeconds: 35 }, { date: "2026-03-08", durationSeconds: 31 },
    { date: "2026-03-09", durationSeconds: null }, { date: "2026-03-10", durationSeconds: 3600 },
  ], "2026-03-09")
  assert.deepEqual([...totals], [
    ["2026-03-02", { seconds: 66, sessions: 2 }], ["2026-03-09", { seconds: 0, sessions: 1 }],
  ])
})

const scheduled = (date, fields = {}) => ({ date, sport: "run", status: "planned", ...fields })
const withSessions = (...sessions) => ({ ...plan, programming: { sessions } })

test("draft targets follow saved Thursday rules, including a Wednesday start and unsaved edits", () => {
  const draft = { start: plan.startDate, target: plan.targetDate, phases: plan.phases }
  for (const week of ["2026-02-23", "2026-03-02", "2026-03-09", "2026-03-16", "2026-03-30", "2026-04-06"]) {
    for (const sport of ["run", "cycling", "strength"]) {
      assert.deepEqual(targetForWeek(draft, sport, week), weeklyTarget(plan, sport, week))
    }
  }
  const edited = { ...draft, phases: [phase(1, 8, goal("run", "miles", 32))] }
  assert.deepEqual(targetForWeek(edited, "run", "2026-03-02"), { metric: "miles", value: 32 })
  assert.equal(weeklyTarget(plan, "run", "2026-03-02").value, 15)
  assert.equal(targetForWeek(edited, "run", "2026-04-06"), null)
})

test("the draft totals every unskipped day at planned values, including days before the editable window", () => {
  const monday = "2026-03-09"
  const sessions = [
    scheduled("2026-03-08", { distanceMiles: 100 }),
    scheduled(monday, { status: "completed", distanceMiles: 3.1, durationMinutes: 25,
      workout: { distanceMiles: 4, durationSeconds: 2000 } }),
    scheduled("2026-03-10", { distanceMiles: 6.2 }),
    scheduled("2026-03-11", { status: "skipped", durationMinutes: 90, distanceMiles: 7 }),
    { id: "a", date: "2026-03-12", sport: "run", durationMinutes: 35 },
    { id: "b", date: "2026-03-13", sport: "run", durationMinutes: 60, distanceMiles: 9 },
    { id: "c", date: "2026-03-15", sport: "run", durationMinutes: 40, distanceMiles: 5 },
    scheduled("2026-03-15", { sport: "cycling", distanceMiles: 20 }),
    scheduled("2026-03-16", { distanceMiles: 12 }),
  ]
  const statuses = new Map([["a", { status: "completed" }], ["b", { status: "skipped" }]])
  for (const [metric, total, missing] of [["miles", 14.3, 1], ["minutes", 100, 1], ["sessions", 4, 0]]) {
    assert.deepEqual(weekTotals(sessions, "run", metric, monday, { statuses }), { total, missing })
  }
  assert.deepEqual(weekTotals(sessions, null, "miles", monday, { statuses }), { total: 34.3, missing: 1 })
  assert.deepEqual(weekTotals([], "run", "miles", monday), { total: 0, missing: 0 })
})

test("draft rows order runs, target sports and other sessions, with zero goals and missing dates", () => {
  const monday = "2026-03-09"
  const draft = {
    start: monday, target: "2026-03-29", sports: ["strength", "swimming", "run", "sauna"],
    phases: [
      phase(1, 1, goal("swimming", "minutes", 45), goal("strength", "sessions", 0), goal("run", "miles", 30)),
      phase(2, 3, goal("run", "minutes", 90)),
    ],
  }
  const sessions = [
    scheduled("2026-03-15", { sport: "cycling", distanceMiles: 20, durationMinutes: 85 }),
    scheduled("2026-03-15"),
    scheduled("2026-03-14", { sport: "sauna", id: "skipped" }),
    scheduled("2026-03-13", { distanceMiles: 5 }),
    scheduled("2026-03-11"),
    scheduled("2026-03-10", { sport: "swimming", durationMinutes: 60 }),
  ]
  const statuses = new Map([["skipped", { status: "skipped" }]])
  const rows = draftWeekRows(draft, sessions, monday, statuses)
  assert.deepEqual(rows.map(r => [r.sport, r.metric, r.total, r.target, r.missing, r.missingDate]), [
    ["run", "miles", 5, 30, 2, "2026-03-11"],
    ["strength", "sessions", 0, 0, 0, undefined],
    ["swimming", "minutes", 60, 45, 0, undefined],
    ["cycling", "miles", 20, null, 0, undefined],
  ])
  for (const row of rows) assert.deepEqual(draftWeekRow(draft, sessions, row.sport, monday, statuses), row)
  assert.deepEqual(draftWeekRows({ ...draft, phases: [] }, [], monday), [])
  assert.equal(draftWeekRow(draft, [], "run", monday).total, 0)
  assert.equal(draftWeekRow(draft, [], "run", "2026-03-16").metric, "minutes")
})

test("Progress and the draft agree on future weeks, but Progress excludes past and completed sessions", () => {
  const today = "2026-03-11", monday = "2026-03-09", next = "2026-03-16"
  const saved = withSessions(
    scheduled(monday, { distanceMiles: 4 }),
    scheduled(today, { status: "completed", distanceMiles: 7 }),
    scheduled("2026-03-15", { distanceMiles: 5 }),
    scheduled(next, { distanceMiles: 6, durationMinutes: 55 }),
    scheduled("2026-03-19", { distanceMiles: 4 }),
  )
  const draft = { start: plan.startDate, target: plan.targetDate, sports: ["run"], phases: plan.phases }
  const row = day => draftWeekRow(draft, saved.programming.sessions, "run", day)
  assert.equal(row(monday).total, 16)
  assert.equal(scheduledWeeks(saved, "run", "miles", today).get(monday).value, 5)
  const { metric, total, missing } = row(next)
  assert.deepEqual(scheduledWeeks(saved, "run", metric, today).get(next), { value: total, missing })
})

test("scheduled volume includes only uncompleted plans starting today, separated by sport and metric", () => {
  const today = "2026-03-10"
  const week = "2026-03-09"
  const mixed = withSessions(
    scheduled(week, { distanceMiles: 10 }),
    scheduled(today, { status: "completed", distanceMiles: 4 }),
    scheduled(today, { status: "skipped", distanceMiles: 3 }),
    scheduled(today, { distanceMiles: 3.1, durationMinutes: 20 }),
    scheduled("2026-03-11", { distanceMiles: 6.2 }),
    scheduled("2026-03-12", { durationMinutes: 50 }),
    scheduled("2026-03-14"),
    scheduled("2026-03-15", { sport: "cycling", distanceMiles: 20, durationMinutes: 90 }),
    scheduled("2026-03-15", { sport: "swimming", distanceMiles: 1, durationMinutes: 40 }),
    scheduled("2026-03-15", { sport: "strength" }),
  )
  function total(sport, metric) {
    return scheduledWeeks(mixed, sport, metric, today).get(week)
  }
  assert.deepEqual(total("run", "miles"), { value: 9.3, missing: 2 })
  assert.deepEqual(total("run", "minutes"), { value: 70, missing: 2 })
  assert.deepEqual(total("run", "sessions"), { value: 4, missing: 0 })
  assert.deepEqual(total("cycling", "miles"), { value: 20, missing: 0 })
  assert.deepEqual(total("swimming", "minutes"), { value: 40, missing: 0 })
  assert.deepEqual(total("strength", "sessions"), { value: 1, missing: 0 })
  assert.deepEqual(total("strength", "minutes"), { value: 0, missing: 1 })
  assert.equal(total("sauna", "sessions"), undefined)
})

test("scheduled Sunday and Monday stay in separate local weeks across Chicago and Auckland clock changes", () => {
  for (const [week, sunday, next] of [
    ["2026-03-02", "2026-03-08", "2026-03-09"],
    ["2026-03-30", "2026-04-05", "2026-04-06"],
    ["2026-09-21", "2026-09-27", "2026-09-28"],
    ["2026-10-26", "2026-11-01", "2026-11-02"],
  ]) {
    const schedule = withSessions(scheduled(sunday, { distanceMiles: 10 }), scheduled(next, { distanceMiles: 2 }))
    assert.deepEqual([...scheduledWeeks(schedule, "run", "miles", sunday)], [
      [week, { value: 10, missing: 0 }], [next, { value: 2, missing: 0 }],
    ])
  }
})

test("projection combines actual and remaining this week, then shows only the schedule in future weeks", () => {
  const today = "2026-03-10"
  const racePlan = {
    ...withSessions(
      scheduled(today, { status: "completed", distanceMiles: 12 }),
      scheduled(today, { distanceMiles: 5 }), scheduled("2026-03-15", { distanceMiles: 10 }),
      scheduled("2026-03-15"), scheduled("2026-03-16", { distanceMiles: 28 }),
    ),
    phases: [phase(1, 4, goal("run", "miles", 30))],
  }
  const actuals = [{ week: "2026-03-02", miles: 22 }, { week: "2026-03-09", miles: 12 }]
  const points = volumeSeries(actuals, racePlan, "run", "miles", today, true)
  assert.deepEqual(points, [
    { week: "2026-03-02", actual: 22, target: 30, scheduled: null, projected: null, missing: null },
    { week: "2026-03-09", actual: 12, target: 30, scheduled: 15, projected: 27, missing: 1 },
    { week: "2026-03-16", actual: null, target: 30, scheduled: 28, projected: 28, missing: 0 },
    { week: "2026-03-23", actual: null, target: 30, scheduled: 0, projected: 0, missing: 0 },
    { week: "2026-03-30", actual: null, target: null, scheduled: 0, projected: 0, missing: 0 },
  ])
  assert.deepEqual(volumeSeries(actuals, racePlan, "run", "miles", today, false), points.slice(0, 2))
})

test("a schedule without a rough target uses the default metric and keeps this week visible with lookahead off", () => {
  const today = "2026-03-10"
  const upcoming = withSessions(scheduled("2026-03-16", { sport: "swimming", durationMinutes: 45 }))
  assert.equal(activePlanForSport([upcoming], "swimming", today), upcoming)
  assert.equal(activePlanForSport([upcoming], "swimming", "2026-03-17"), null)
  assert.deepEqual(chartMetrics(upcoming, "swimming", today), ["minutes"])
  const actual = [{ week: "2026-03-09", minutes: 34 }]
  assert.deepEqual(volumeSeries(actual, upcoming, "swimming", "minutes", today, false),
    [{ week: "2026-03-09", actual: 34, target: null, scheduled: 0, projected: 34, missing: 0 }])
})

test("no remaining sessions for the sport leaves current and future projections empty", () => {
  const today = "2026-03-10"
  const actual = [{ week: "2026-03-09", miles: 6 }]
  const inactive = withSessions(scheduled("2026-03-09"), scheduled(today, { status: "completed" }),
    scheduled(today, { status: "skipped" }), scheduled("2026-03-11", { sport: "cycling" }))
  for (const source of [plan, withSessions(), inactive, null]) {
    const rows = volumeSeries(actual, source, "run", "miles", today, true)
    assert.deepEqual(rows.map(p => [p.actual, p.target]), source
      ? [[6, 15], [null, null], [null, null], [null, null]] : [[6, null]])
    assert.ok(rows.every(p => p.scheduled === null && p.projected === null && p.missing === null))
  }
})

test("weekly charts prefer a personal plan even when a followed copy just synced",()=>{
  const following = {creatorName:"Sam",shareProgress:true}
  const follow = {...plan, following, updatedAt:"2026-03-14T13:00:00Z", phases:[], programming:{
    sessions:[{sport:"run",date:"2026-03-20",status:"planned"}],
  }}
  const empty={...plan,phases:[]}
  for(const plans of [[plan,follow],[follow,plan]]) assert.equal(activePlanForSport(plans,"run","2026-03-14"),plan)
  assert.equal(activePlanForSport([empty,follow],"run","2026-03-14"),follow)
  assert.equal(activePlanForSport([empty,follow],"strength","2026-03-14"),null)
})
