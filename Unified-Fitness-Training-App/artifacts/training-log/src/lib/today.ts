import { compareSessions, programmingWindow, type ScheduledWorkout } from "@workspace/planning"
import type { HistoryItem } from "../workout/history.ts"
import { endOfPlan, startOfPlan } from "./plan-volume.ts"
import type { TrainingPlan } from "./plans.ts"
import { localDateInput } from "./training.ts"

export type TodaySession = ScheduledWorkout & { planId: number; planName: string; creatorName?: string }

export type TodaysPlan =
  | { kind: "sessions"; sessions: TodaySession[] }
  | { kind: "rest"; plans: TrainingPlan[] }
  | { kind: "unscheduled"; plans: TrainingPlan[] }
  | { kind: "waiting"; creators: string[] }
  | { kind: "none" }

export function coversToday(plan: TrainingPlan, today: string) {
  return startOfPlan(plan) <= today && today <= endOfPlan(plan)
}

export function todaysPlan(plans: readonly TrainingPlan[], today: string): TodaysPlan {
  const sessions = plans.flatMap(plan => plan.programming.sessions
    .filter(session => session.date === today)
    .map(session => ({ ...session, planId: plan.id, planName: plan.name, creatorName: plan.following?.creatorName })))
  if (sessions.length) return { kind: "sessions", sessions: sessions.sort(compareSessions) }

  const covering = plans.filter(plan => coversToday(plan, today))
  if (!covering.length) return { kind: "none" }

  const unscheduled = covering.filter(plan => {
    if (plan.programming.restDays?.includes(today)) return false
    // The editor rolls forward each day. Reconstruct the window as it was
    // when saved, falling back to the plan revision for older schedules.
    const start = startOfPlan(plan)
    const revision = plan.updatedAt ?? plan.createdAt
    const savedOn = plan.programming.savedOn ?? (revision ? localDateInput(new Date(revision)) : start)
    return !programmingWindow(start, endOfPlan(plan), savedOn, plan.programming).contains(today)
  })
  const editable = unscheduled.filter(plan => !plan.following)
  if (editable.length) return { kind: "unscheduled", plans: editable }
  if (covering.every(plan => plan.following && !plan.programming.restDays?.includes(today))) {
    return { kind: "waiting", creators: [...new Set(covering.map(p => p.following!.creatorName))] }
  }
  return { kind: "rest", plans: covering }
}

export function completedToday(items: readonly HistoryItem[], today: string) {
  return items.filter(item => item.date === today)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id)
}
