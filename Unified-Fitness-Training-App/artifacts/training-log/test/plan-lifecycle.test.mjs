import assert from "node:assert/strict"
import test from "node:test"
import {
  coversDate, endOfPlan, planConflict, plannedEndOfPlan, plansOverlap, planSessionCounts, planSlot,
  planStatus, startOfPlan,
} from "@workspace/planning"
import { suggestedStart, startConflict } from "../src/lib/plan-start.ts"
import { keptCopyConflict, canShare } from "../src/lib/plan-sharing.ts"

const base = { id: 1, name: "Base", startDate: "2026-12-28", totalWeeks: 1 }
const next = { ...base, id: 2, name: "Build", startDate: "2027-01-04" }

test("one-week plans roll over at local midnight even across New Year", () => {
  assert.equal(plannedEndOfPlan(base), "2027-01-03")
  for (const [day, first, second] of [
    ["2026-12-27", "upcoming", "upcoming"], ["2026-12-28", "active", "upcoming"],
    ["2027-01-03", "active", "upcoming"], ["2027-01-04", "completed", "active"],
    ["2027-01-10", "completed", "active"], ["2027-01-11", "completed", "completed"],
  ]) {
    assert.equal(planStatus(base, day), first)
    assert.equal(planStatus(next, day), second)
    assert.equal(coversDate(base, day), first === "active")
    assert.equal(coversDate(next, day), second === "active")
  }
  const createdAt = new Date(2026,11,28,23,50)
  assert.equal(startOfPlan({ ...base, startDate: null, createdAt }), base.startDate)
  assert.equal(endOfPlan({ ...base, startDate: null, createdAt: createdAt.toISOString() }), "2027-01-03")
  assert.equal(plansOverlap(base, next), false)
  assert.equal(plansOverlap({ ...base, targetDate: next.startDate }, next), true)
})

test("ended day is available immediately and resolved sessions stay visible", () => {
  const endedOn = "2027-01-01"
  const plan = { ...base, endedOn }
  assert.equal(endOfPlan(plan), "2026-12-31")
  assert.equal(planStatus(plan, "2027-03-07"), "ended")
  assert.equal(coversDate(plan, endedOn), false)
  assert.equal(coversDate(plan, "2026-12-31"), true)
  assert.equal(canShare(plan, endedOn), false)
  assert.equal(plansOverlap(plan, { ...next, startDate: endedOn }), false)
  for (const date of [endedOn, "2027-01-02"]) {
    assert.equal(planSessionCounts(plan, { date, status: "planned" }), false)
    for (const status of ["completed", "skipped"]) assert.equal(planSessionCounts(plan, { date, status }), true)
  }
  assert.equal(planSessionCounts(plan, { date: "2026-12-31", status: "planned" }), true)
  for (const date of ["2026-12-27", base.startDate]) {
    const never = { ...base, endedOn: date }
    assert.equal(plansOverlap(never, { ...base, startDate: "2026-12-01", totalWeeks: 20 }), false)
    assert.equal(planStatus(never, date), "ended")
  }
})

test("slots and containment protect old edits without permitting extensions or slot switches", () => {
  const group = { ...base, id: 3, forGroup: true }
  const joined = { ...base, id: 4, following: { creatorName: "Lee" } }
  const legacy = { ...base, id: 5 }
  assert.equal(planSlot({ ...base, followerCount: 2 }), "personal")
  assert.equal(planSlot(joined), "shared")
  assert.equal(planSlot(group), "shared")
  assert.equal(planConflict(base, [group, joined]), undefined)
  assert.equal(planConflict(group, [joined]), joined)
  assert.equal(planConflict({ ...base, forGroup: true }, [base, group], base), group)
  assert.equal(planConflict({ ...base, targetDate: "2026-12-30" }, [base, legacy], base), undefined)
  assert.equal(planConflict({ ...base, totalWeeks: 2 }, [base, legacy], base), legacy)
  assert.equal(planConflict(base, [{ ...base, endedOn: "2027-01-01" }, legacy], { ...base, endedOn: "2027-01-01" }), legacy)
})

test("builder finds a gap with room for the full duration and honors fixed targets", () => {
  const club = { ...next, id: 3, forGroup: true, totalWeeks: 2 }
  const later = { ...next, id: 4, startDate: "2027-01-07" }
  const plans = [later, base, club]
  const today = base.startDate
  const draft = { startDate: today, totalWeeks: 1 }
  assert.deepEqual(suggestedStart(plans, false, today), { previous: later, date: "2027-01-14" })
  assert.deepEqual(suggestedStart(plans, true, today), { previous: club, date: "2027-01-18" })
  assert.equal(suggestedStart([], true, today).date, today)
  assert.deepEqual(startConflict(draft, plans, today), { other: base, next: "2027-01-14", canEnd: true })
  assert.equal(startConflict({ ...draft, targetDate: "2027-01-05" }, plans, today).next, "2027-01-04")
  assert.equal(startConflict({ ...draft, targetDate: "2027-01-04" }, plans, today).next, null)
  assert.equal(startConflict({ ...draft, totalWeeks: 2 }, plans, today).canEnd, false)
  assert.equal(startConflict(draft, plans, "2026-12-29").canEnd, false)
  assert.equal(startConflict({ ...draft, forGroup: true }, plans, today), undefined)
})

test("a kept copy checks personal plans after extending to preserved workout dates", () => {
  const copy = { ...next, following: {}, programming: { sessions: [] } }
  assert.equal(keptCopyConflict(copy, [base, copy]), undefined)
  const extended = { ...copy, programming: { sessions: [], restDays: ["2027-01-03"] } }
  assert.equal(keptCopyConflict(extended, [base, copy]), base)
  assert.equal(keptCopyConflict({ ...extended, endedOn: "2027-01-03" }, [base, copy]), undefined)
  assert.equal(keptCopyConflict({ ...copy, programming: { sessions: [{ date: "2027-01-03" }] } }, [base, copy]), base)
})
