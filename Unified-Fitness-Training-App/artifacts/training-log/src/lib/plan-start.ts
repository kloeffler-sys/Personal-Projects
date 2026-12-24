import { addDays, endOfPlan, planConflict, planSlot, planStatus, startOfPlan, validDate, weeksBetween, type PlanDates } from "@workspace/planning"
import type { TrainingPlan } from "./plans.ts"

export const maxPlanWeeks = 104

export function suggestedStart(plans: TrainingPlan[], forGroup: boolean, today: string, eventDate?: string) {
  const slot = planSlot({ forGroup })
  // Ignore plans ending on or after race day when choosing a default.
  // Step one still checks the draft against every plan in this slot.
  const previous = plans.filter(p => planSlot(p) === slot && ["active", "upcoming"].includes(planStatus(p, today))
    && (!eventDate || endOfPlan(p) < eventDate))
    .sort((a, b) => endOfPlan(b).localeCompare(endOfPlan(a)))[0]
  const date = previous ? addDays(endOfPlan(previous), 1) : today
  if (eventDate && weeksBetween(date, eventDate) > maxPlanWeeks) {
    // Start and event day both count toward the duration.
    return { previous: undefined, date: addDays(eventDate, 1 - maxPlanWeeks * 7) }
  }
  return { previous, date }
}

export function startConflict(candidate: PlanDates, plans: TrainingPlan[], today: string, original?: TrainingPlan) {
  const sorted = [...plans].sort((a, b) => startOfPlan(a).localeCompare(startOfPlan(b)))
  const other = planConflict(candidate, sorted, original)
  if (!other) return
  const ended = sorted.map(p => p.id === other.id ? { ...p, endedOn: today } : p)
  const canEnd = !other.following && planStatus(other, today) === "active" && !planConflict(candidate, ended, original)
  // A gap is usable only when the full plan fits. A fixed target stays put.
  let next: string | null = addDays(endOfPlan(other), 1)
  while (next) {
    if (!validDate(next) || (candidate.targetDate && next >= candidate.targetDate)) {
      next = null
      break
    }
    const blocked = planConflict({ ...candidate, startDate: next }, sorted, original)
    if (!blocked) break
    next = addDays(endOfPlan(blocked), 1)
  }
  return { other, canEnd, next }
}
