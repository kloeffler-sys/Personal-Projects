import type { RaceEvent } from "@workspace/api-client-react"
import { addDays, countdown, dayDifference, endOfPlan, planSlot, startOfPlan } from "@workspace/planning"
import { plansByView } from "./plan-views.ts"
import type { TrainingPlan } from "./plans.ts"
import { trainingDate } from "./training.ts"

// Today's races stay visible even if the plan request fails. Upcoming
// cards start tomorrow so we never show the same race in both sections.
export function dashboardEvents(events: RaceEvent[], today: string) {
  return { today: events.filter(e => e.date === today), future: events.filter(e => e.date > today) }
}

function coversEvent(plan: TrainingPlan, date: string) {
  return !plan.endedOn && startOfPlan(plan) <= date && endOfPlan(plan) >= addDays(date, -7)
}

// The API returns events in date, time and ID order. Dismissing one never
// blocks a different race, including a second event on the same day.
export function planOffer(events: readonly RaceEvent[], plans: TrainingPlan[], today: string) {
  const { active, upcoming } = plansByView(plans, today)
  if (active.length) return
  const earliest = addDays(today, 14)
  return events.find(event => event.date >= earliest && !event.result && !event.planPromptHidden &&
    !upcoming.some(plan => coversEvent(plan, event.date)))
}

export function personalEventPlan(plans: readonly TrainingPlan[], date: string) {
  // Prefer an exact finish if both a taper and the following plan qualify.
  const distance = (p: TrainingPlan) => Math.abs(dayDifference(date, endOfPlan(p)))
  return plans.filter(p => planSlot(p) === "personal" && coversEvent(p, date))
    .sort((a, b) => distance(a) - distance(b))[0]
}

export function planEndLabel(plan: TrainingPlan, date: string) {
  const days = dayDifference(date, endOfPlan(plan))
  const when = days === 0 ? "on race day" :
    Math.abs(days) + (Math.abs(days) === 1 ? " day" : " days") + (days < 0 ? " before" : " after")
  return plan.name + " ends " + when
}

export function eventDate(date: string) {
  return trainingDate(date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })
}

export function eventDayLabel(date: string, today: string) {
  const left = countdown(date, today)
  const days = dayDifference(today, date)
  return days >= 14 ? left + " · " + days + " days" : left
}

export const eventPlanUrl = (event: RaceEvent) => "/progress?tab=plans&new=1&event=" + event.id
