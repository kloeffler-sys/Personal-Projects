import test from "node:test"
import assert from "node:assert/strict"
import { addDays, countdown, eventInputSchema } from "@workspace/planning"
import { dashboardEvents, eventDayLabel, personalEventPlan, planEndLabel, planOffer } from "../src/lib/event-plan.ts"
import { goalDeadline } from "../src/lib/pr-display.ts"

test("event and goal countdowns agree across New Year and both daylight savings changes", () => {
  for (const today of ["2026-12-27", "2026-03-07", "2026-10-31", "2026-04-04", "2026-09-26"]) {
    for (const [n, label] of [
      [100, "14 weeks left"], [84, "12 weeks left"], [83, "11 weeks left"], [15, "2 weeks left"],
      [14, "2 weeks left"], [13, "13 days left"], [2, "2 days left"], [1, "Tomorrow"], [0, "Today"], [-1, null],
    ]) {
      const date = addDays(today, n)
      assert.equal(countdown(date, today), label)
      const goal = goalDeadline(date, today)
      if (n === 0) assert.equal(goal, "By today")
      else assert.equal(goal.split(" · ")[1], n < 0 ? "Target date passed" : n === 1 ? "1 day left" : label)
    }
    assert.equal(eventDayLabel(addDays(today, 87), today), "12 weeks left · 87 days")
    assert.equal(eventDayLabel(addDays(today, -1), today), null)
  }
})

const today = "2026-12-28"
const date = n => addDays(today, n)
const race = { name: "Spring race", date: date(36), id: 1 }
const plan = { name: "Base", startDate: date(1), totalWeeks: 5 }
test("race day stays separate from the next race and works without plan data", () => {
  const morning = { ...race, id: 2, date: today, startTime: "07:00" }
  const evening = { ...race, id: 3, date: today, startTime: "18:30" }
  const past = { ...race, id: 4, date: date(-1) }
  assert.deepEqual(dashboardEvents([past, morning, evening, race], today), {
    today: [morning, evening], future: [race],
  })
  assert.deepEqual(dashboardEvents([past, morning], today), { today: [morning], future: [] })
  assert.deepEqual(dashboardEvents([past, morning, evening, race], race.date), { today: [race], future: [] })
})

test("only the first eligible event gets an offer, and a dismissal is local to the event", () => {
  const near = { ...race, date: date(13) }
  const eligible = { ...race, date: date(14) }
  const hidden = { ...eligible, planPromptHidden: true }
  assert.equal(planOffer([], [], today), undefined)
  assert.equal(planOffer([near], [], today), undefined)
  assert.equal(planOffer([eligible], [], today), eligible)
  assert.equal(planOffer([hidden], [], today), undefined)
  const next = { ...race, id: 2 }
  assert.equal(planOffer([near, eligible, next], [], today), eligible)
  assert.equal(planOffer([hidden, next], [], today), next)
  const moved = { ...hidden, date: date(15), planPromptHidden: false }
  assert.equal(planOffer([moved, next], [], today), moved)
})

test("active plans in either slot block offers and upcoming plans get a seven-day margin", () => {
  for (const mode of [{}, { forGroup: true }, { following: { creatorName: "Sam" } }]) {
    const p = { ...plan, ...mode }
    const offer = changes => planOffer([race], [{ ...p, ...changes }], today)
    assert.equal(offer({ startDate: today, totalWeeks: 1 }), undefined)
    assert.equal(offer({}), undefined)
    assert.equal(offer({ targetDate: date(29) }), undefined)
    assert.equal(offer({ targetDate: date(28) }), race)
    assert.equal(offer({ startDate: date(37) }), race)
    assert.equal(offer({ startDate: date(-40) }), race)
    assert.equal(offer({ endedOn: today }), race)
  }
  const later = { ...race, id: 2, date: date(80) }
  assert.equal(planOffer([race, later], [plan], today), later)
})

test("the personal plan link uses current dates and ignores groups and early endings", () => {
  const others = [{ ...plan, following: {} }, { ...plan, forGroup: true }, { ...plan, endedOn: today }]
  assert.equal(personalEventPlan(others, race.date), undefined)
  assert.equal(personalEventPlan([...others, plan], race.date), plan)
  assert.equal(personalEventPlan([plan], date(43)), undefined)
  for (const [n, expected] of [[35, "on race day"], [37, "2 days before"], [36, "1 day before"], [30, "5 days after"]]) {
    assert.equal(planEndLabel(plan, date(n)), "Base ends " + expected)
  }
})

test("event name and time validation is shared by the form and API", () => {
  const data = { name: "  New Year  ", date: today, sport: null }
  assert.equal(eventInputSchema.parse(data).name, "New Year")
  for (const change of [{ name: "  " }, { startTime: "7:45" }, { startTime: "24:00" }, { date: "2027-02-29" }, { sport: "run2" }]) {
    assert.equal(eventInputSchema.safeParse({ ...data, ...change }).success, false)
  }
})
