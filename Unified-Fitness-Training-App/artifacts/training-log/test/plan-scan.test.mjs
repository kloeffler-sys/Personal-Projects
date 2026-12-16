import assert from "node:assert/strict"
import test from "node:test"
import { parsePlanText, planFeedback } from "../src/lib/plan-scan.ts"

test("reads dated sessions and plan boundaries without copying the source into notes", () => {
  const plan = parsePlanText([
    "Plan: Lakefront build", "Start Date: February 28, 2028", "Target: 4/9/2028",
    "Coach notes: This line is private",
    "2028-03-06: Bike 1 hr 15 min", "02/29/2028 Easy run 30 minutes", "March 1, 2028 – Strength 45min",
  ].join("\r\n"))
  assert.equal(plan.name, "Lakefront build")
  assert.equal(plan.startDate, "2028-02-28")
  assert.equal(plan.targetDate, "2028-04-09")
  assert.deepEqual(plan.focusAreas, ["Endurance", "Strength"])
  assert.deepEqual(plan.sessions.map(({ date, sport, durationMinutes }) => [date, sport, durationMinutes]), [
    ["2028-02-29", "run", 30], ["2028-03-01", "strength", 45], ["2028-03-06", "cycling", 75],
  ])
  assert.doesNotMatch(JSON.stringify(plan), /private/)
})

test("resolves weekly plans only after the athlete supplies a starting date", () => {
  const weekly = "Week 1\nDay 1: Swim 20 min\nWed: Lift 1h\nFriday Rest\nWeek 2\nMon Bike 1h30m\nDay 4 Run 45 min"
  const unanchored = parsePlanText(weekly)
  assert.equal(unanchored.relative, true)
  assert.deepEqual(unanchored.sessions, [])
  assert.equal(unanchored.startDate, undefined)
  const plan = parsePlanText(weekly, "2026-12-28")
  assert.deepEqual(plan.sessions.map((s) => [s.date, s.sport, s.durationMinutes]), [
    ["2026-12-28", "swimming", 20], ["2026-12-30", "strength", 60],
    ["2027-01-04", "cycling", 90], ["2027-01-07", "run", 45],
  ])
  assert.equal(plan.startDate, "2026-12-28")
  assert.equal(plan.targetDate, "2027-01-07")
  assert.equal(plan.skipped, 0)
})

test("skips invalid dates, duplicate lines and ambiguous activities, retaining same-day doubles", () => {
  const result = parsePlanText([
    "date,workout,duration", "2027-01-02,Elliptical,20 min", "1/2/2027,StairMaster,15 min",
    "2027-01-02,Elliptical,20 min", "2027-02-29,Run,1 hour", "2027-01-05,Run + bike,1 hour",
    "2027-01-06,Run,30 min to 2027-01-07", "2027-01-07 Rest", "2027-01-09,Sauna,10 min",
  ].join("\n"))
  assert.equal(result.name, undefined)
  assert.equal(result.skipped, 4)
  assert.equal(result.startDate, "2027-01-02")
  assert.equal(result.targetDate, "2027-01-09")
  assert.deepEqual(result.sessions.map((s) => s.sport), ["elliptical", "stairmaster", "sauna"])
})

test("does not convert intervals, distances, ranges or pace into session durations", () => {
  const plan = parsePlanText([
    "2027-03-01 Swim 500 m", "2027-03-02 Swim 1500m", "2027-03-03 Run 5 x 3 minutes",
    "2027-03-04 Run 30–40 min", "2027-03-05 Run 8 min/mi", "2027-03-06 Bike 1.5 hr",
    "2027-03-07 Run 20 min + 10 min", "2027-03-08 Run 5km 30 min",
  ].join("\n"))
  assert.equal(plan.sessions.length, 8)
  assert.ok(plan.sessions.slice(0, -1).every((s) => s.durationMinutes === undefined))
  assert.equal(plan.sessions.at(-1).durationMinutes, 30)
})

test("profile checks count distinct training dates in any seven-day stretch", () => {
  const plan = parsePlanText([
    "2027-03-01 Run 20 min", "2027-03-01 Swim 30 min", "2027-03-03 Run 3 mi",
    "2027-03-07 Bike 50 min", "2027-03-08 Swim 30 min",
  ].join("\n"))
  const messages = planFeedback(plan.sessions, plan.focusAreas, { trainingDaysPerWeek: 2, focusAreas: ["Strength"] })
  assert.match(messages[0], /3 training days.*prefer 2/)
  assert.match(messages[1], /duration for 1 session/)
  assert.match(messages[2], /Strength/)
  const revised = planFeedback(plan.sessions.slice(0, 2), plan.focusAreas, { trainingDaysPerWeek: 2, focusAreas: ["Endurance"] })
  assert.equal(revised.length, 1)
  assert.match(revised[0], /1 training day.*within your weekly preference/)
})

test("keeps same-day start times distinct and leaves pace and elapsed time in the title", () => {
  const result = parsePlanText([
    "2027-03-01 6:00 PM Bike 5k", "2027-03-01 09:30 Bike 5k",
    "2027-03-02 Easy Run 30 min at 12:00 am", "2027-03-03 Run 8:00/mi",
    "2027-03-04 Run 00:25:00", "2027-03-05 8:00/mi Run",
  ].join("\n"))
  assert.deepEqual(result.sessions.map((s) => [s.time, s.title]), [
    ["09:30", "Bike 5k"], ["18:00", "Bike 5k"], ["00:00", "Easy Run 30 min"],
    [undefined, "Run 8:00/mi"], [undefined, "Run 00:25:00"], [undefined, "8:00/mi Run"],
  ])
})
