import {
  addDays, endOfPlan, planConflict, planSessionCounts, planSlot, planStatus,
  startOfPlan, weeksBetween, type PlanSlot,
} from "@workspace/planning"
import type { TrainingPlan } from "./plans.ts"
import { trainingDate } from "./training.ts"

export const planViews = { active: "Active", upcoming: "Upcoming", past: "Past" }
export type PlanView = keyof typeof planViews

export function planView(plan: TrainingPlan, today: string): PlanView {
  const status = planStatus(plan, today)
  return status === "completed" || status === "ended" ? "past" : status
}

export function viewFromLink(requested: string | null, selected: TrainingPlan | undefined, today: string): PlanView {
  if (selected) return planView(selected, today)
  return requested === "upcoming" || requested === "past" ? requested : "active"
}

export function plansByView(plans: TrainingPlan[], today: string) {
  const views: Record<PlanView, TrainingPlan[]> = { active: [], upcoming: [], past: [] }
  for (const plan of plans) views[planView(plan, today)].push(plan)
  views.upcoming.sort((a, b) => startOfPlan(a).localeCompare(startOfPlan(b)))
  views.past.sort((a, b) => endOfPlan(b).localeCompare(endOfPlan(a)))
  return views
}

export function upNext(upcoming: TrainingPlan[], slot: PlanSlot, ownOnly = false) {
  return upcoming.find(plan => planSlot(plan) === slot && (!ownOnly || !plan.following))
}

export function planResults(plan: TrainingPlan) {
  const all = plan.programming.sessions
  const sessions = all.filter(session => planSessionCounts(plan, session))
  const done = sessions.filter(s => s.status === "completed").length
  const skipped = sessions.filter(s => s.status === "skipped").length
  // A late skip remains visible as a result, but never adds to the goal.
  const total = sessions.filter(s => !plan.endedOn || s.date < plan.endedOn || s.status === "completed").length
  return { sessions, done, skipped, total, unused: all.length - sessions.length }
}

export function planDay(date: string, weekday = false) {
  return trainingDate(date).toLocaleDateString("en-US", { month: "short", day: "numeric", weekday: weekday ? "short" : undefined })
}

export function planRange(first: string, last: string) {
  const fullDate = (date: string) => planDay(date) + ", " + date.slice(0, 4)
  if (first === last) return fullDate(last)
  const start = first.slice(0, 4) === last.slice(0, 4) ? planDay(first) : fullDate(first)
  return start + " – " + fullDate(last)
}

export function planDates(plan: TrainingPlan) {
  return endOfPlan(plan) < startOfPlan(plan) ? "Never started" : planRange(startOfPlan(plan), endOfPlan(plan))
}

export function endedWeek(plan: TrainingPlan) {
  if (!plan.endedOn || endOfPlan(plan) < startOfPlan(plan)) return
  const week = Math.min(plan.totalWeeks, weeksBetween(startOfPlan(plan), plan.endedOn))
  return "Ended in week " + week + " of " + plan.totalWeeks
}

// Input strings are calendar days. Their UTC timestamps stay 24 hours
// apart through daylight saving changes.
function dayDifference(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000
}

export function shiftedEnd(plan: TrainingPlan, start: string) {
  return addDays(start, dayDifference(startOfPlan(plan), endOfPlan(plan)))
}

function dayCount(days: number) {
  return days + (days === 1 ? " day" : " days")
}

export function upcomingDetails(plan: TrainingPlan, plans: TrainingPlan[], today: string) {
  const start = startOfPlan(plan)
  const starts = "Starts in " + dayCount(dayDifference(today, start))
  const conflict = planConflict(plan, plans)
  if (conflict) {
    const from = start > startOfPlan(conflict) ? start : startOfPlan(conflict)
    const until = endOfPlan(plan) < endOfPlan(conflict) ? endOfPlan(plan) : endOfPlan(conflict)
    const days = dayDifference(from, until) + 1
    const length = days % 7 === 0 ? days / 7 + (days === 7 ? " week" : " weeks") : dayCount(days)
    return { starts, overlap: "Overlaps " + conflict.name + " by " + length }
  }
  if (planSlot(plan) === "personal") {
    const prior = plans.filter(p => planSlot(p) === "personal" && endOfPlan(p) < start && endOfPlan(p) >= startOfPlan(p))
      .sort((a, b) => endOfPlan(b).localeCompare(endOfPlan(a)))[0]
    const days = prior && dayDifference(endOfPlan(prior), start)
    if (days > 1) return { starts, gap: dayCount(days) + " after " + prior.name + " ends" }
  }
  return { starts }
}

export function resolutionChoices(personal: TrainingPlan[], plans: TrainingPlan[], keepId: number) {
  const others = personal.filter(p => p.id !== keepId).map(plan => ({
    plan,
    conflict: planConflict({ ...plan, forGroup: true }, plans, plan),
  }))
  const followed = others.filter(({ plan }) => plan.followerCount > 0)
  const suggestedGroup = followed.length === 1 && !followed[0].conflict ? followed[0].plan.id : null
  return { others, suggestedGroup }
}
