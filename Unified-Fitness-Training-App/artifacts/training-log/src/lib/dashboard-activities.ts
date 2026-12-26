import { weekOf, type WeekStart } from "@workspace/planning"
import type { LiftSession, Run, TrainingActivity } from "@workspace/api-client-react"
import { glanceStats, type DashboardModality } from "./dashboard-settings.ts"
import { localDateInput, trainingDate } from "./training.ts"

export type ActivityType = TrainingActivity["activityType"]
type Logs = {
  runs: Pick<Run, "date" | "distanceMiles" | "durationSeconds">[]
  lifts: Pick<LiftSession, "date" | "totalTonnage" | "durationSeconds">[]
  activities: Pick<TrainingActivity, "date" | "activityType" | "durationSeconds" | "durationMinutes" | "distanceMiles" | "floorsClimbed" | "stepsClimbed" | "results">[]
}

function shiftDay(day: string, offset: number) {
  const date = trainingDate(day)
  date.setDate(date.getDate() + offset)
  return localDateInput(date)
}

export function mondayOf(day: string, weeksAgo = 0) {
  return weekOf(day, 1, weeksAgo)
}

// Progress uses the athlete’s week start. The dashboard always spans today
// and the preceding six local calendar dates, even over a clock change.
export function activityRange(today = localDateInput(), weeks?: number, firstDay: WeekStart = 1) {
  return { dateFrom: weeks == null ? shiftDay(today, -6) : weekOf(today, firstDay, weeks - 1), dateTo: today }
}

function emptyTotals() {
  return { sessions: 0, seconds: 0, results: 0, volume: 0, miles: 0, floors: 0, steps: 0, recorded: { miles: 0, floors: 0, steps: 0 } }
}

export type GlanceTotals = ReturnType<typeof emptyTotals>

type Readings = {
  seconds: number
  volume?: number
  results?: number
  miles?: number | null
  floors?: number | null
  steps?: number | null
}

function accumulate(total: GlanceTotals, readings: Readings) {
  total.sessions++
  total.seconds += readings.seconds
  total.volume += readings.volume ?? 0
  total.results += readings.results ?? 0
  for (const stat of ["miles", "floors", "steps"] as const) {
    const value = readings[stat]
    if (value == null || value <= 0) continue
    total[stat] += value
    total.recorded[stat]++
  }
}

export function dashboardProgress({ runs, lifts, activities }: Logs, today = localDateInput()) {
  const dates = Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6))
  const indices = new Map(dates.map((date, index) => [date, index]))
  const empty = () => ({ days: dates.map(date => ({ date, ...emptyTotals() })), total: emptyTotals() })
  const byType = Object.fromEntries(Object.keys(glanceStats).map(type => [type, empty()])) as Record<DashboardModality, ReturnType<typeof empty>>
  let workouts = 0
  let longestRun: number | null = null

  function record(sport: DashboardModality, date: string, readings: Readings) {
    const index = indices.get(date)
    if (index === undefined) return false
    const summary = byType[sport]
    accumulate(summary.days[index], readings)
    accumulate(summary.total, readings)
    workouts++
    return true
  }

  for (const run of runs) {
    if (record("running", run.date, { seconds: run.durationSeconds, miles: run.distanceMiles })) {
      longestRun = Math.max(longestRun ?? 0, run.distanceMiles)
    }
  }
  for (const lift of lifts) {
    record("strength", lift.date, { seconds: lift.durationSeconds ?? 0, volume: lift.totalTonnage })
  }
  for (const activity of activities) {
    record(activity.activityType, activity.date, {
      seconds: activity.durationSeconds ?? activity.durationMinutes * 60,
      results: activity.activityType === "track" ? activity.results?.length : undefined,
      miles: activity.distanceMiles,
      floors: activity.floorsClimbed,
      steps: activity.stepsClimbed,
    })
  }
  const { seconds, miles } = byType.running.total
  const avgPace = miles > 0 ? seconds / 60 / miles : null
  return { byType, workouts, longestRun, avgPace }
}
