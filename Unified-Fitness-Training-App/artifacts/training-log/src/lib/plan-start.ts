import { addDays, endOfPlan, planConflict, planSlot, planStatus, startOfPlan, validDate, type PlanDates } from "@workspace/planning"
import type { TrainingPlan } from "./plans.ts"

export function suggestedStart(plans: TrainingPlan[], forGroup: boolean, today: string) {
  const slot = planSlot({ forGroup })
  const previous = plans.filter(p => planSlot(p) === slot && ["active", "upcoming"].includes(planStatus(p, today)))
    .sort((a, b) => endOfPlan(b).localeCompare(endOfPlan(a)))[0]
  return { previous, date: previous ? addDays(endOfPlan(previous), 1) : today }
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
