import {
  addDays, defaultMetric, sportMatches, targetsFromLegacy, weeksBetween,
  type PlanSession, type ScheduledWorkout, type VolumeMetric,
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

type VolumePhase = Pick<PlanPhase, "weekStart" | "weekEnd" | "volumeTargets"> &
  Partial<Pick<PlanPhase, "weeklyMileageTarget" | "weeklyStrengthSessions">>

export type DraftVolumePlan = {
  start: string; target: string; phases: VolumePhase[]; sports: Sport[]
}

function phaseTargets(phase: VolumePhase) {
  // An explicit empty array is authoritative, including after clearing a goal.
  return phase.volumeTargets ?? targetsFromLegacy(phase)
}

export function targetForWeek(plan: Pick<DraftVolumePlan, "start" | "phases"> & { target?: string },
  sport: Sport, monday: string) {
  if (plan.target && monday > plan.target) return null
  const week = planWeekForChartWeek(plan.start, monday)
  const phase = plan.phases.find(p => p.weekStart <= week && week <= p.weekEnd)
  const target = phase && phaseTargets(phase).find(t => t.sport === sport)
  return target ? { value: target.value, metric: target.metric } : null
}

export function weeklyTarget(plan: TrainingPlan, sport: Sport, monday: string) {
  return targetForWeek({ start: startOfPlan(plan), target: endOfPlan(plan), phases: plan.phases }, sport, monday)
}

function stillScheduled(session: ScheduledWorkout, sport: Sport, today: string) {
  const kind = sport === "run" ? "run" : sport === "strength" ? "lift" : "activity"
  return session.status === "planned" && session.date >= today && sportMatches(session.sport, kind, sport)
}

export function hasWeeklyTarget(plan: TrainingPlan, sport: Sport) {
  return plan.phases.some(p => phaseTargets(p).some(t => t.sport === sport))
}

export function activePlanForSport(plans: TrainingPlan[], sport: Sport | null, today: string) {
  let best: TrainingPlan | null = null
  for (const plan of plans) {
    if (startOfPlan(plan) > today || endOfPlan(plan) < today) continue
    if (sport && !hasWeeklyTarget(plan, sport) && !plan.programming?.sessions.some(s => stillScheduled(s, sport, today))) continue
    // A creator's edits must not switch the athlete's chart away from their own targets.
    if (!best || (best.following && !plan.following) ||
        (!!best.following === !!plan.following && Date.parse(plan.updatedAt) > Date.parse(best.updatedAt))) best = plan
  }
  return best
}

// Prefer this week's unit, then other units in phase order.
function targetMetrics(phases: VolumePhase[], sport: Sport, current?: VolumeMetric) {
  const metrics = new Set<VolumeMetric>()
  if (current) metrics.add(current)
  for (const phase of phases) {
    const target = phaseTargets(phase).find(t => t.sport === sport)
    if (target) metrics.add(target.metric)
  }
  return [...metrics]
}

// Give each unit its own axis and series when phases use different metrics.
export function chartMetrics(plan: TrainingPlan | null, sport: Sport, today: string) {
  if (!plan) return [defaultMetric(sport)]
  const metrics = targetMetrics(plan.phases, sport, weeklyTarget(plan, sport, mondayOf(today))?.metric)
  return metrics.length ? metrics : [defaultMetric(sport)]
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

type VolumeSession = PlanSession & { status?: ScheduledWorkout["status"] }
type Statuses = ReadonlyMap<string, Pick<ScheduledWorkout, "status">>

function isSkipped(session: VolumeSession, statuses?: Statuses) {
  return (statuses?.get(session.id)?.status ?? session.status) === "skipped"
}

function plannedValue(session: PlanSession, metric: VolumeMetric) {
  return metric === "miles" ? session.distanceMiles : metric === "minutes" ? session.durationMinutes : 1
}

// The draft includes the full calendar week, even its read-only days. A null
// sport aggregates all sports for the Copy week distance preview.
export function weekTotals(sessions: readonly VolumeSession[], sport: Sport | null, metric: VolumeMetric,
  monday: string, { statuses }: { statuses?: Statuses } = {}) {
  const sunday = addDays(monday, 6)
  let total = 0, missing = 0
  for (const session of sessions) {
    if (session.date < monday || session.date > sunday || (sport && session.sport !== sport) || isSkipped(session, statuses)) continue
    const value = plannedValue(session, metric)
    if (value == null) missing++
    else total = Math.round((total + value) * 100) / 100
  }
  return { total, missing }
}

export type DraftWeekRow = {
  sport: Sport; metric: VolumeMetric; total: number; missing: number; missingDate?: string; target: number | null
}

function includedSessions(sessions: readonly VolumeSession[], monday: string, statuses?: Statuses) {
  const sunday = addDays(monday, 6)
  return sessions.filter(s => s.date >= monday && s.date <= sunday && !isSkipped(s, statuses))
}

function rowForSport(plan: DraftVolumePlan, week: VolumeSession[], sport: Sport, monday: string, statuses?: Statuses): DraftWeekRow {
  const goal = targetForWeek(plan, sport, monday)
  const entries = week.filter(s => s.sport === sport)
  const metric = goal?.metric ?? targetMetrics(plan.phases, sport)[0] ??
    (entries.some(s => s.distanceMiles != null) ? "miles" : defaultMetric(sport))
  const { total, missing } = weekTotals(entries, sport, metric, monday, { statuses })
  let missingDate: string | undefined
  if (missing) {
    for (const session of entries) {
      if (plannedValue(session, metric) == null && (!missingDate || session.date < missingDate)) missingDate = session.date
    }
  }
  return { sport, metric, total, missing, missingDate, target: goal?.value ?? null }
}

export function draftWeekRow(plan: DraftVolumePlan, sessions: readonly VolumeSession[], sport: Sport, monday: string,
  statuses?: Statuses) {
  return rowForSport(plan, includedSessions(sessions, monday, statuses), sport, monday, statuses)
}

export function draftWeekRows(plan: DraftVolumePlan, sessions: readonly VolumeSession[], monday: string, statuses?: Statuses) {
  const week = includedSessions(sessions, monday, statuses)
  const sports = new Set<Sport>(["run", ...plan.sports])
  for (const phase of plan.phases) for (const target of phaseTargets(phase)) sports.add(target.sport)
  const scheduled = new Set(week.map(session => session.sport))
  for (const sport of scheduled) sports.add(sport)
  return [...sports].map(sport => rowForSport(plan, week, sport, monday, statuses))
    .filter(row => row.target != null || scheduled.has(row.sport))
}

export function scheduledWeeks(plan: TrainingPlan | null, sport: Sport, metric: VolumeMetric, today: string) {
  // Progress needs only the work still to do. Group first to keep this linear
  // in the number of sessions, including for plans with many weeks of history.
  const byWeek = new Map<string, ScheduledWorkout[]>()
  for (const session of plan?.programming?.sessions ?? []) {
    if (!stillScheduled(session, sport, today)) continue
    const monday = mondayOf(session.date)
    const week = byWeek.get(monday) ?? []
    week.push(session)
    byWeek.set(monday, week)
  }
  const totals = new Map<string, { value: number; missing: number }>()
  for (const [monday, sessions] of byWeek) {
    const { total, missing } = weekTotals(sessions, sport, metric, monday)
    totals.set(monday, { value: total, missing })
  }
  return totals
}

export type WeeklyActual = { week: string } & Partial<Record<VolumeMetric, number>>

export function volumeSeries(actuals: WeeklyActual[], plan: TrainingPlan | null, sport: Sport,
  metric: VolumeMetric, today: string, showAhead: boolean) {
  const remaining = scheduledWeeks(plan, sport, metric, today)
  const current = mondayOf(today)
  const first = plan && mondayOf(startOfPlan(plan))
  const end = plan && endOfPlan(plan)
  function point(week: string, actual: number | null) {
    const goal = plan && weeklyTarget(plan, sport, week)
    // Empty weeks within a live schedule are zero. Without a schedule the
    // extra series stays entirely absent, including on target-only plans.
    const covered = remaining.size > 0 && first && end && week >= current && week >= first && week <= end
    const total = remaining.get(week)
    const scheduled = covered ? total?.value ?? 0 : null
    const projected = scheduled == null ? null : scheduled + (week === current ? actual ?? 0 : 0)
    return { week, actual, target: goal?.metric === metric ? goal.value : null,
      scheduled, projected, missing: covered ? total?.missing ?? 0 : null }
  }
  const rows = actuals.map(w => point(w.week, w[metric] ?? 0))
  if (end && showAhead) {
    for (let ahead = 1; ahead <= 12; ahead++) {
      const week = mondayOf(today, -ahead)
      if (week > end) break
      rows.push(point(week, null))
    }
  }
  return rows
}
