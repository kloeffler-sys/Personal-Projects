import {
  compareSessions, coversDate, endOfPlan, planSessionCounts, programmingWindow, startOfPlan, type ScheduledWorkout,
} from "@workspace/planning"
import type { HistoryItem } from "../workout/history.ts"
import { lastScheduledDay } from "./plan-volume.ts"
import type { TrainingPlan } from "./plans.ts"
import { localDateInput } from "./training.ts"

export type TodaySession = ScheduledWorkout & { planId: number; planName: string; creatorName?: string; ended: boolean }

export type TodaysPlan =
  | { kind: "sessions"; sessions: TodaySession[] }
  | { kind: "rest"; plans: TrainingPlan[] }
  | { kind: "unscheduled"; plans: TrainingPlan[] }
  | { kind: "waiting"; creators: string[] }
  | { kind: "none" }

export { coversDate as coversToday }

// Today and the monthly calendar keep all plans, even legacy overlaps.
export function calendarSessions(plans: readonly TrainingPlan[], dayOrMonth: string): TodaySession[] {
  return plans.flatMap(plan => plan.programming.sessions
    .filter(session => session.date.startsWith(dayOrMonth) && planSessionCounts(plan, session))
    .map(session => ({
      ...session, planId: plan.id, planName: plan.name, creatorName: plan.following?.creatorName, ended: !!plan.endedOn,
    }))).sort(compareSessions)
}

export function todaysPlan(plans: readonly TrainingPlan[], today: string): TodaysPlan {
  const sessions = calendarSessions(plans, today)
  if (sessions.length) return { kind: "sessions", sessions }

  const covering = plans.filter(plan => coversDate(plan, today))
  if (!covering.length) return { kind: "none" }

  const unscheduled = covering.filter(plan => {
    // A repeated plan can already be scheduled far beyond its editable window.
    const last = lastScheduledDay(plan, date => coversDate(plan, date))
    if (last && today <= last) return false
    if (plan.following) return true // Only the creator can extend this schedule.
    // The editor rolls forward each day. Reconstruct the window as it was
    // when saved, falling back to the plan revision for older schedules.
    const start = startOfPlan(plan)
    const revision = plan.updatedAt ?? plan.createdAt
    const savedOn = plan.programming.savedOn ?? (revision ? localDateInput(new Date(revision)) : start)
    return !programmingWindow(start, endOfPlan(plan), savedOn, plan.programming).contains(today)
  })
  const editable = unscheduled.filter(plan => !plan.following)
  if (editable.length) return { kind: "unscheduled", plans: editable }
  if (unscheduled.length === covering.length) {
    return { kind: "waiting", creators: [...new Set(covering.map(p => p.following!.creatorName))] }
  }
  return { kind: "rest", plans: covering }
}

export function completedToday(items: readonly HistoryItem[], today: string) {
  return items.filter(item => item.date === today)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id)
}
