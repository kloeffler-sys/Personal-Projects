import test from "node:test"
import assert from "node:assert/strict"
import { addDays, startOfPlan } from "@workspace/planning"
import {
  matchingWeekday, repeatCandidate, repeatDays, repeatDraft, repeatLastDay, repeatPreview, repeatSources,
  withGroup, withStart, withTarget,
} from "../src/lib/plan-repeat.ts"
import { startConflict } from "../src/lib/plan-start.ts"

const today = "2027-01-04" // Monday
const plan = {
  id: 1, name: "Marathon Build", eventName: "Autumn Marathon", forGroup: false, notes: "Keep private",
  startDate: "2026-08-10", targetDate: "2026-11-27", totalWeeks: 16, endedOn: "2026-09-01",
  programming: { sessions: [
    { date: "2026-08-10", sport: "strength", templateId: 10, status: "completed" },
    { date: "2026-09-03", sport: "strength", templateId: 11, status: "planned" },
    { date: "2026-09-10", sport: "strength", templateId: 11, status: "planned" },
  ], restDays: ["2026-11-19"] },
}
const active = { ...plan, id: 2, name: "Base", startDate: today, totalWeeks: 2, targetDate: "2027-01-15", endedOn: null }

test("own plans use actual ends for ordering and full planned length for repeats", () => {
  const following = { ...active, id: 3, name: plan.name + " (2)", following: {} }
  const completed = { ...plan, id: 4, name: "Another", endedOn: null, targetDate: "2026-09-30" }
  const upcoming = { ...active, id: 5, startDate: "2027-01-20", targetDate: "2027-01-22", forGroup: true }
  const plans = [plan, following, upcoming, active, completed]
  assert.deepEqual(repeatSources(plans).map(p => p.id), [5, 2, 4, 1])
  const draft = repeatDraft(plan, plans, today)
  assert.equal(draft.name, "Marathon Build (2)")
  assert.equal(draft.eventName, "")
  assert.equal(draft.copyNotes, false)
  assert.equal(draft.startDate, "2027-01-18")
  assert.equal(repeatDays(plan), 110)
  assert.equal(draft.targetDate, addDays(draft.startDate, 109))
  assert.equal(repeatDraft(plan, [...plans, { ...following, following: null }], today).name, "Marathon Build (3)")
  assert.equal(withGroup(plan, draft, true, plans, today).startDate, "2027-01-25")
  const changed = withStart(plan, draft, "2027-02-04")
  assert.equal(withGroup(plan, changed, true, plans, today).startDate, changed.startDate)
})

test("dates move as a pair across DST and a warning can restore the original weekday", () => {
  const draft = repeatDraft(plan, [plan], today)
  const changed = withStart(plan, draft, "2027-01-07")
  assert.equal(changed.targetDate, "2027-04-26")
  assert.equal(repeatPreview(plan, changed).alternative, "2027-01-11")
  assert.equal(matchingWeekday(plan, "2027-01-11"), "2027-01-11")
  const linked = withTarget(plan, changed, "2027-04-27")
  assert.equal(linked.startDate, "2027-01-08")
  assert.equal(repeatPreview(plan, linked).weekdayChange, true)
  assert.equal(repeatPreview(plan, linked).alternative, null)
  assert.equal(withStart(plan, draft, "").targetDate, "")
  assert.equal(withTarget(plan, draft, "").startDate, "")
})

test("a goal without a target can gain a race date, even when too close for this plan", () => {
  const source = { ...plan, eventName: "Build endurance", targetDate: null }
  const draft = repeatDraft(source, [source], today)
  assert.equal(draft.targetDate, null)
  assert.equal(draft.eventName, source.eventName)
  assert.equal(repeatLastDay(source, draft.startDate), addDays(today, 111))
  const race = { name: "Austin Marathon", date: addDays(today, 84) }
  const aligned = repeatDraft(source, [source], today, race)
  assert.equal(aligned.eventName, race.name)
  assert.equal(aligned.targetDate, race.date)
  assert.equal(aligned.startDate, addDays(today, -27))
  assert.equal(repeatCandidate(source, aligned, today), undefined)
  assert.deepEqual(repeatCandidate(source, draft, today), { startDate: today, targetDate: null, forGroup: false, totalWeeks: 16 })
  assert.equal(withGroup(source, aligned, true, [active], today).targetDate, race.date)
  assert.equal(repeatPreview(source, aligned).alternative, null)
  assert(!("phases" in aligned || "programming" in aligned))
})

test("count missing templates per workout and shift the last rest day even after an early end", () => {
  const draft = repeatDraft(plan, [plan], today)
  const preview = repeatPreview(plan, draft, [{ id: 10 }])
  assert.equal(preview.missing, 2)
  assert.equal(preview.scheduledThrough, addDays(draft.targetDate, -8))
  const later = { ...plan, programming: { ...plan.programming, restDays: ["2026-11-20"] } }
  assert.equal(repeatPreview(later, draft).scheduledThrough, null)
  assert.equal(repeatPreview(plan, draft).missing, 0)
})

test("repeat overlap suggestions move both dates and skip a gap too short for a partial week", () => {
  const future = { ...active, id: 3, startDate: "2027-01-20", targetDate: "2027-01-24" }
  const candidate = { startDate: today, targetDate: "2027-01-08", totalWeeks: 1 }
  assert.equal(startConflict(candidate, [active, future], today, undefined, 5).next, "2027-01-25")
  assert.equal(startConflict(candidate, [active, future], today).next, null)
  assert.equal(startConflict({ ...candidate, targetDate: "2027-01-07" }, [active, future], today, undefined, 4).next, "2027-01-16")
})

test("legacy start dates use the server's creation day across browser time zones", () => {
  const legacy = { ...plan, startDate: null, createdAt: "2026-08-10T01:00:00Z", inferredStartDate: "2026-08-10" }
  assert.equal(startOfPlan(legacy), "2026-08-10")
  assert.equal(repeatDays(legacy), repeatDays(plan))
  assert.equal(repeatDraft(legacy, [legacy], today).startDate, today)
})
