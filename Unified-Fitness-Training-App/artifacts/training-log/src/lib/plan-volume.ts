import {
  addDays, defaultMetric, targetsFromLegacy, weeksBetween, type VolumeMetric,
} from "@workspace/planning"
import type { PlanPhase, TrainingPlan } from "./plans.ts"
import type { Sport } from "../workout/model.ts"
import { mondayOf } from "./dashboard-activities.ts"
import { localDateInput } from "./training.ts"

// Thursday is the fourth day of a chart week. Its plan week owns at least
// four of the seven days, even when the plan starts midweek or clocks change.
export function planWeekForChartWeek(planStart: string, monday: string) {
  return weeksBetween(planStart, addDays(monday, 3))
}

export function startOfPlan(plan: TrainingPlan) {
  // Older plans without an explicit start use their creation date in the API.
  return plan.startDate ?? localDateInput(new Date(plan.createdAt))
}

export function endOfPlan(plan: TrainingPlan) {
  return plan.targetDate ?? addDays(startOfPlan(plan), plan.totalWeeks * 7 - 1)
}

function phaseTarget(phase: PlanPhase, sport: Sport) {
  // An explicit empty array is authoritative, including after clearing a goal.
  return (phase.volumeTargets ?? targetsFromLegacy(phase)).find(t => t.sport === sport)
}

export function weeklyTarget(plan: TrainingPlan, sport: Sport, monday: string) {
  if (monday > endOfPlan(plan)) return null
  const week = planWeekForChartWeek(startOfPlan(plan), monday)
  const phase = plan.phases.find(p => p.weekStart <= week && week <= p.weekEnd)
  const target = phase && phaseTarget(phase, sport)
  return target ? { value: target.value, metric: target.metric } : null
}

export function activePlanForSport(plans: TrainingPlan[], sport: Sport | null, today: string) {
  let best: TrainingPlan | null = null
  for (const plan of plans) {
    if (startOfPlan(plan) > today || endOfPlan(plan) < today) continue
    if (sport && !plan.phases.some(p => phaseTarget(p, sport))) continue
    if (!best || Date.parse(plan.updatedAt) > Date.parse(best.updatedAt)) best = plan
  }
  return best
}

// Give each unit its own axis and series when phases use different metrics.
export function chartMetrics(plan: TrainingPlan | null, sport: Sport, today: string) {
  if (!plan) return [defaultMetric(sport)]
  const metrics = new Set<VolumeMetric>()
  const current = weeklyTarget(plan, sport, mondayOf(today))
  if (current) metrics.add(current.metric)
  for (const phase of plan.phases) {
    const target = phaseTarget(phase, sport)
    if (target) metrics.add(target.metric)
  }
  return [...metrics]
}

export function loggedWeeks(logs: { date: string; durationSeconds?: number | null }[], today: string) {
  const totals = new Map<string, { sessions: number; seconds: number }>()
  for (const log of logs) {
    if (log.date > today) continue
    const monday = mondayOf(log.date)
    const week = totals.get(monday) ?? { sessions: 0, seconds: 0 }
    week.sessions++
    week.seconds += log.durationSeconds ?? 0
    totals.set(monday, week)
  }
  return totals
}

export type WeeklyActual = { week: string } & Partial<Record<VolumeMetric, number>>

export function volumeSeries(actuals: WeeklyActual[], plan: TrainingPlan | null, sport: Sport,
  metric: VolumeMetric, today: string, showAhead: boolean) {
  function point(week: string, actual: number | null) {
    const goal = plan && weeklyTarget(plan, sport, week)
    return { week, actual, target: goal?.metric === metric ? goal.value : null }
  }
  const rows = actuals.map(w => point(w.week, w[metric] ?? 0))
  if (plan && showAhead) {
    const end = endOfPlan(plan)
    for (let ahead = 1; ahead <= 12; ahead++) {
      const week = mondayOf(today, -ahead)
      if (week > end) break
      rows.push(point(week, null))
    }
  }
  return rows
}
