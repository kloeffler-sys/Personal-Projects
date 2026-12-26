import { weekOf, type WeekStart } from "@workspace/planning"
import {
  addDays, coversDate, defaultMetric, endOfPlan, planSessionCounts, planSlot, startOfPlan, targetsFromLegacy, weeksBetween,
  type PlanSession, type ScheduledWorkout, type VolumeMetric,
} from "@workspace/planning"
import type { PlanPhase, TrainingPlan } from "./plans.ts"
import type { Sport } from "../workout/model.ts"

// The phase containing the fourth day of a chart week owns at least
// four of the seven days, even when the plan starts midweek or clocks change.
export function planWeekForChartWeek(planStart: string, weekStart: string) {
  return weeksBetween(planStart, addDays(weekStart, 3))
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
  sport: Sport, weekStart: string) {
  if (plan.target && weekStart > plan.target) return null
  const week = planWeekForChartWeek(plan.start, weekStart)
  const phase = plan.phases.find(p => p.weekStart <= week && week <= p.weekEnd)
  const target = phase && phaseTargets(phase).find(t => t.sport === sport)
  return target ? { value: target.value, metric: target.metric } : null
}

export function weeklyTarget(plan: TrainingPlan, sport: Sport, weekStart: string) {
  return targetForWeek({ start: startOfPlan(plan), target: endOfPlan(plan), phases: plan.phases }, sport, weekStart)
}

function stillScheduled(plan: TrainingPlan, session: ScheduledWorkout, sport: Sport, today: string) {
  return session.status === "planned" && session.date >= today && session.sport === sport && planSessionCounts(plan, session)
}

export function hasWeeklyTarget(plan: TrainingPlan, sport: Sport) {
  return plan.phases.some(p => phaseTargets(p).some(t => t.sport === sport))
}

// Conflicting plans can predate the slot limit. Within a slot, prefer the
// athlete's own plan and then the latest edit, independent of API order.
function priority(a: TrainingPlan, b: TrainingPlan) {
  return Number(planSlot(a) === "shared") - Number(planSlot(b) === "shared")
    || Number(!!a.following) - Number(!!b.following)
    || Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.id - a.id
}

function hasSchedule(plan: TrainingPlan, sport: Sport, today: string) {
  return plan.programming?.sessions.some(s => stillScheduled(plan, s, sport, today))
}

export function activePlanForSport(plans: TrainingPlan[], sport: Sport | null, today: string) {
  return plans.filter(plan => coversDate(plan, today) &&
    (!sport || hasWeeklyTarget(plan, sport) || hasSchedule(plan, sport, today))).sort(priority)[0] ?? null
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
export function chartMetrics(plan: TrainingPlan | null, sport: Sport, today: string, firstDay: WeekStart = 1) {
  if (!plan) return [defaultMetric(sport)]
  const metrics = targetMetrics(plan.phases, sport, weeklyTarget(plan, sport, weekOf(today, firstDay))?.metric)
  return metrics.length ? metrics : [defaultMetric(sport)]
}

export function loggedWeeks(logs: { date: string; durationSeconds?: number | null }[], today: string, firstDay: WeekStart = 1) {
  const totals = new Map<string, { sessions: number; seconds: number }>()
  for (const log of logs) {
    if (log.date > today) continue
    const weekStart = weekOf(log.date, firstDay)
    const week = totals.get(weekStart) ?? { sessions: 0, seconds: 0 }
    week.sessions++
    week.seconds += log.durationSeconds ?? 0
    totals.set(weekStart, week)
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
  weekStart: string, { statuses }: { statuses?: Statuses } = {}) {
  const weekEnd = addDays(weekStart, 6)
  let total = 0, missing = 0
  for (const session of sessions) {
    if (session.date < weekStart || session.date > weekEnd || (sport && session.sport !== sport) || isSkipped(session, statuses)) continue
    const value = plannedValue(session, metric)
    if (value == null) missing++
    else total = Math.round((total + value) * 100) / 100
  }
  return { total, missing }
}

export type DraftWeekRow = {
  sport: Sport; metric: VolumeMetric; total: number; missing: number; missingDate?: string; target: number | null
}

function includedSessions(sessions: readonly VolumeSession[], weekStart: string, statuses?: Statuses) {
  const weekEnd = addDays(weekStart, 6)
  return sessions.filter(s => s.date >= weekStart && s.date <= weekEnd && !isSkipped(s, statuses))
}

function rowForSport(plan: DraftVolumePlan, week: VolumeSession[], sport: Sport, weekStart: string, statuses?: Statuses): DraftWeekRow {
  const goal = targetForWeek(plan, sport, weekStart)
  const entries = week.filter(s => s.sport === sport)
  const metric = goal?.metric ?? targetMetrics(plan.phases, sport)[0] ??
    (entries.some(s => s.distanceMiles != null) ? "miles" : defaultMetric(sport))
  const { total, missing } = weekTotals(entries, sport, metric, weekStart, { statuses })
  let missingDate: string | undefined
  if (missing) {
    for (const session of entries) {
      if (plannedValue(session, metric) == null && (!missingDate || session.date < missingDate)) missingDate = session.date
    }
  }
  return { sport, metric, total, missing, missingDate, target: goal?.value ?? null }
}

export function draftWeekRow(plan: DraftVolumePlan, sessions: readonly VolumeSession[], sport: Sport, weekStart: string,
  statuses?: Statuses) {
  return rowForSport(plan, includedSessions(sessions, weekStart, statuses), sport, weekStart, statuses)
}

export function draftWeekRows(plan: DraftVolumePlan, sessions: readonly VolumeSession[], weekStart: string, statuses?: Statuses) {
  const week = includedSessions(sessions, weekStart, statuses)
  const sports = new Set<Sport>(["run", ...plan.sports])
  for (const phase of plan.phases) for (const target of phaseTargets(phase)) sports.add(target.sport)
  const scheduled = new Set(week.map(session => session.sport))
  for (const sport of scheduled) sports.add(sport)
  return [...sports].map(sport => rowForSport(plan, week, sport, weekStart, statuses))
    .filter(row => row.target != null || scheduled.has(row.sport))
}

export function scheduledWeeks(source: TrainingPlan | null | Set<TrainingPlan>, sport: Sport, metric: VolumeMetric, today: string,
  owners?: ReadonlyMap<string, TrainingPlan>, firstDay: WeekStart = 1) {
  // Progress needs only the work still to do. Group first to keep this linear
  // in the number of sessions, including for plans with many weeks of history.
  const byWeek = new Map<string, ScheduledWorkout[]>()
  const plans = source instanceof Set ? source : source ? [source] : []
  for (const plan of plans) {
    for (const session of plan.programming?.sessions ?? []) {
      if (!stillScheduled(plan, session, sport, today) || (owners && owners.get(session.date) !== plan)) continue
      const weekStart = weekOf(session.date, firstDay)
      const week = byWeek.get(weekStart) ?? []
      week.push(session)
      byWeek.set(weekStart, week)
    }
  }
  const totals = new Map<string, { value: number; missing: number }>()
  for (const [weekStart, sessions] of byWeek) {
    const { total, missing } = weekTotals(sessions, sport, metric, weekStart)
    totals.set(weekStart, { value: total, missing })
  }
  return totals
}

export type WeeklyActual = { week: string } & Partial<Record<VolumeMetric, number>>

// The run/lift stats endpoint buckets by the athlete's week start. When the
// athlete's week differs, use the dated logs for the same number of weeks.
export function localWeeklyActuals(count: number, today: string,
  logs: { date: string; durationSeconds?: number | null; distanceMiles?: number }[], firstDay: WeekStart = 1): WeeklyActual[] {
  const totals = loggedWeeks(logs, today, firstDay)
  const miles = new Map<string, number>()
  for (const log of logs) {
    if (log.date > today || !log.distanceMiles) continue
    const week = weekOf(log.date, firstDay)
    miles.set(week, (miles.get(week) ?? 0) + log.distanceMiles)
  }
  return Array.from({ length: count }, (_, index) => {
    const week = weekOf(today, firstDay, count - 1 - index)
    const log = totals.get(week)
    return { week, miles: Math.round((miles.get(week) ?? 0) * 100) / 100,
      minutes: (log?.seconds ?? 0) / 60, sessions: log?.sessions ?? 0 }
  })
}

// A saved workout in any sport or a rest day marks how far the athlete has
// planned. Completing or skipping a session doesn't undo that decision.
export function lastScheduledDay(plan: TrainingPlan, owns: (date: string) => boolean) {
  let last: string | undefined
  function include(date: string) {
    if ((!last || date > last) && owns(date)) last = date
  }
  for (const session of plan.programming.sessions) {
    if (planSessionCounts(plan, session)) include(session.date)
  }
  for (const date of plan.programming.restDays ?? []) include(date)
  return last
}

// Resolve one owner per day before counting days or summing sessions. At a
// rollover both plans contribute, but an overlap never doubles the schedule.
export function volumeTimeline(plans: readonly TrainingPlan[], sport: Sport, today: string, firstWeek: string, showAhead: boolean, firstDay: WeekStart = 1) {
  const current = weekOf(today, firstDay)
  const until = addDays(current, (showAhead ? 12 : 0) * 7 + 6)
  const eligible = plans.filter(plan => {
    const first = startOfPlan(plan), last = endOfPlan(plan)
    if (first > last || last < firstWeek) return false
    return hasWeeklyTarget(plan, sport) || hasSchedule(plan, sport, today)
  }).sort(priority)
  // Choose the slot within the displayed range. Keep later plans in that
  // slot so a hidden overlapping session cannot extend an earlier schedule.
  const firstInRange = eligible.find(p => startOfPlan(p) <= until)
  const slot = firstInRange && planSlot(firstInRange)
  const candidates = eligible.filter(p => planSlot(p) === slot)
  const owners = new Map<string, TrainingPlan>()
  for (const plan of candidates) {
    const first = startOfPlan(plan), last = endOfPlan(plan)
    for (let day = first < firstWeek ? firstWeek : first; day <= last && day <= until; day = addDays(day, 1)) {
      if (!owners.has(day)) owners.set(day, plan)
    }
  }

  const scheduleEnds = new Map<TrainingPlan, string>()
  const used = new Set(owners.values())
  for (const plan of used) {
    // Turning off lookahead must not truncate this week's schedule.
    const owns = (date: string) => date > until
      ? candidates.find(p => coversDate(p, date)) === plan
      : owners.get(date) === plan
    if (!plan.programming?.sessions.some(s => stillScheduled(plan, s, sport, today) && owns(s.date))) continue
    const last = lastScheduledDay(plan, owns)
    if (last) scheduleEnds.set(plan, last)
  }

  const weeks = new Map<string, { goal: ReturnType<typeof weeklyTarget>; scheduled: boolean; scheduledThrough?: string }>()
  let through = current
  for (let week = firstWeek; week <= until; week = addDays(week, 7)) {
    const days = new Map<TrainingPlan, number>()
    for (let offset = 0; offset < 7; offset++) {
      const plan = owners.get(addDays(week, offset))
      if (plan) days.set(plan, (days.get(plan) ?? 0) + 1)
    }
    const byCoverage = [...days.keys()].sort((a, b) => days.get(b)! - days.get(a)! || priority(a, b))
    const winner = byCoverage[0]
    if (!winner) continue
    // Keep the builder's midweek phase rule. For a split week with a gap,
    // The midpoint can fall outside the winning plan; use its nearest phase.
    let midweek = addDays(week, 3)
    if (days.size > 1) {
      if (midweek < startOfPlan(winner)) midweek = startOfPlan(winner)
      if (midweek > endOfPlan(winner)) midweek = endOfPlan(winner)
    }
    const goal = weeklyTarget(winner, sport, addDays(midweek, -3))
    // In a rollover week either plan can carry the schedule through the last day.
    let last: string | undefined
    for (const plan of byCoverage) {
      const date = scheduleEnds.get(plan)
      if (date && (!last || date > last)) last = date
    }
    const scheduled = week >= current && !!last && last >= week
    const owner = last && owners.get(last)
    const scheduledThrough = scheduled && last && owner && last < addDays(week, 6) && last < endOfPlan(owner)
      ? last : undefined
    weeks.set(week, { goal, scheduled, scheduledThrough })
    if (week > through && (goal || scheduled)) through = week
  }

  const ordered = [...used].sort((a, b) => startOfPlan(a).localeCompare(startOfPlan(b)) || priority(a, b))
  const active = owners.get(today)
  const upcoming = ordered.find(p => startOfPlan(p) > today)
  const previous = ordered.filter(p => endOfPlan(p) < today).sort((a, b) => endOfPlan(b).localeCompare(endOfPlan(a)))[0]
  const metrics = new Set<VolumeMetric>()
  const preferred = weeks.get(current)?.goal?.metric
  if (preferred) metrics.add(preferred)
  for (const plan of ordered) for (const metric of chartMetrics(plan, sport, today, firstDay)) metrics.add(metric)
  if (!metrics.size) metrics.add(defaultMetric(sport))
  return {
    owners, scheduled: new Set(scheduleEnds.keys()), weeks, through, active, upcoming, previous, metrics: [...metrics],
    hasTarget: ordered.some(plan => hasWeeklyTarget(plan, sport)),
  }
}

export function volumeSeries(actuals: WeeklyActual[], source: TrainingPlan | TrainingPlan[] | null | ReturnType<typeof volumeTimeline>,
  sport: Sport, metric: VolumeMetric, today: string, showAhead: boolean, firstDay: WeekStart = 1) {
  const current = weekOf(today, firstDay)
  const timeline = source && "owners" in source ? source
    : volumeTimeline(Array.isArray(source) ? source : source ? [source] : [], sport, today, actuals[0]?.week ?? current, showAhead, firstDay)
  const remaining = scheduledWeeks(timeline.scheduled, sport, metric, today, timeline.owners, firstDay)
  function point(week: string, actual: number | null) {
    const slot = timeline.weeks.get(week)
    const goal = slot?.goal
    // Empty weeks within a live schedule are zero. Target-only plans and
    // gaps between plans leave the series empty instead of drawing a zero.
    const total = remaining.get(week)
    const scheduled = slot?.scheduled ? total?.value ?? 0 : null
    const projected = scheduled == null ? null : scheduled + (week === current ? actual ?? 0 : 0)
    return { week, actual, target: goal?.metric === metric ? goal.value : null,
      scheduled, projected, missing: slot?.scheduled ? total?.missing ?? 0 : null,
      ...(slot?.scheduledThrough && { scheduledThrough: slot.scheduledThrough }) }
  }
  const rows = actuals.map(w => point(w.week, w[metric] ?? 0))
  if (showAhead) {
    for (let week = addDays(current, 7); week <= timeline.through; week = addDays(week, 7)) {
      rows.push(point(week, null))
    }
  }
  return rows
}
