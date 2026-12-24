import assert from "node:assert/strict"
import test from "node:test"
import {
  endedWeek, planDates, planResults, plansByView, resolutionChoices, shiftedEnd,
  upcomingDetails, upNext, viewFromLink,
} from "../src/lib/plan-views.ts"

const today = "2026-12-24"
const plan = (id, startDate, extra = {}) => ({
  id, name: "Plan " + id, startDate, targetDate: null, totalWeeks: 4, endedOn: null,
  currentWeek: 3, forGroup: false, following: null, followerCount: 0, programming: { sessions: [] }, ...extra,
})
const joined = { following: { creatorName: "Morgan", shareProgress: false } }

test("Plan lists use local dates, order each view and follow a plan link across rollover", () => {
  const active = plan(1, "2026-12-01", { targetDate: today })
  const next = plan(2, "2026-12-25")
  const later = plan(3, "2027-03-01")
  const club = plan(4, "2027-01-10", { forGroup: true })
  const following = plan(5, "2026-12-26", { ...joined, totalWeeks: 1 })
  const other = plan(6, "2026-07-01", { totalWeeks: 40, endedOn: "2026-11-09" })
  const completed = plan(7, "2026-10-01")
  const plans = [later, completed, other, following, active, club, next]
  const views = plansByView(plans, today)
  assert.deepEqual(views.active, [active])
  assert.deepEqual(views.upcoming, [next, following, club, later])
  assert.deepEqual(views.past, [other, completed])
  assert.equal(upNext(views.upcoming, "personal"), next)
  assert.equal(upNext(views.upcoming, "shared"), following)
  assert.equal(upNext(views.upcoming, "shared", true), club)
  assert.equal(upNext([following], "shared", true), undefined)
  assert.equal(viewFromLink("past", next, today), "upcoming")
  assert.equal(viewFromLink("upcoming", next, "2026-12-25"), "active")
  assert.equal(viewFromLink("active", active, "2026-12-25"), "past")
  assert.equal(viewFromLink("past", undefined, today), "past")
  assert.equal(viewFromLink("unknown", undefined, today), "active")
  assert.deepEqual(plansByView(plans, "2026-12-25").active, [next])
  assert.deepEqual(plansByView([], today), { active: [], upcoming: [], past: [] })
})

test("Ended results retain late completions and show late skips separately from the session goal", () => {
  const p = plan(1, "2026-11-25", { endedOn: today, totalWeeks: 12 })
  const sessions = [
    { date: "2026-11-26", status: "completed" }, { date: "2026-12-01", status: "skipped" },
    { date: "2026-12-23", status: "planned" }, { date: today, status: "completed" },
    { date: "2026-12-28", status: "skipped" }, { date: today, status: "planned" },
    { date: "2027-01-04", status: "planned" },
  ]
  p.programming.sessions = sessions
  assert.deepEqual(planResults(p), { sessions: sessions.slice(0, 5), done: 2, total: 4, skipped: 2, unused: 2 })
  assert.equal(endedWeek(p), "Ended in week 5 of 12")
  assert.equal(planDates(p), "Nov 25 – Dec 23, 2026")
  assert.equal(planDates({ ...p, startDate: today }), "Never started")
  assert.equal(planDates({ ...p, startDate: "2026-12-26" }), "Never started")
  assert.equal(endedWeek({ ...p, startDate: today }), undefined)
  const reopened = { ...p, endedOn: null }
  assert.deepEqual(planResults(reopened), { sessions, done: 2, total: 7, skipped: 2, unused: 0 })
  assert.equal(planDates(reopened), "Nov 25, 2026 – Feb 16, 2027")
})

test("Upcoming details distinguish a gap, adjacent dates and a one-day or three-week conflict", () => {
  const p = plan(1, "2026-12-01", { targetDate: "2027-01-05" })
  const club = plan(2, "2027-01-09", joined)
  const next = plan(3, "2027-01-11")
  assert.deepEqual(upcomingDetails(next, [next, club, p], today), { starts: "Starts in 18 days", gap: "6 days after Plan 1 ends" })
  assert.deepEqual(upcomingDetails(next, [{ ...p, targetDate: "2027-01-10" }], today), { starts: "Starts in 18 days" })
  assert.equal(upcomingDetails(next, [{ ...p, targetDate: next.startDate }], today).overlap, "Overlaps Plan 1 by 1 day")
  const shared = { ...next, forGroup: true, startDate: "2027-01-16" }
  assert.equal(upcomingDetails(shared, [p, club], today).overlap, "Overlaps Plan 2 by 3 weeks")
  assert.deepEqual(upcomingDetails(shared, [p], today), { starts: "Starts in 23 days" })
  assert.equal(shiftedEnd(p, "2026-12-08"), "2027-01-12")
  assert.equal(shiftedEnd(next, "2027-03-08"), "2027-04-04")
})

test("Only a unique remaining plan with followers and a free Shared slot is suggested for a group", () => {
  const a = plan(1, today)
  const b = plan(2, today, { followerCount: 5 })
  const c = plan(3, today, { totalWeeks: 1 })
  const personal = [a, b, c]
  assert.equal(resolutionChoices(personal, personal, a.id).suggestedGroup, b.id)
  assert.equal(resolutionChoices(personal, personal, b.id).suggestedGroup, null)
  assert.equal(resolutionChoices([a, b, { ...c, followerCount: 1 }], personal, a.id).suggestedGroup, null)
  for (const slot of [joined, { forGroup: true }]) {
    const other = plan(4, "2027-01-06", slot)
    const { others, suggestedGroup } = resolutionChoices(personal, [...personal, other], a.id)
    assert.equal(suggestedGroup, null)
    assert.deepEqual(others, [{ plan: b, conflict: other }, { plan: c, conflict: undefined }])
  }
})
