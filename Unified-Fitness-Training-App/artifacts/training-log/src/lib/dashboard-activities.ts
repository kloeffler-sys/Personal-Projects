import type { LiftSession, Run, TrainingActivity } from "@workspace/api-client-react"
import type { DashboardModality } from "./dashboard-settings.ts"
import { localDateInput, trainingDate } from "./training.ts"

export type ActivityType = TrainingActivity["activityType"]
type Logs = {
  runs: Pick<Run, "date" | "distanceMiles" | "durationSeconds">[]
  lifts: Pick<LiftSession, "date" | "totalTonnage">[]
  activities: Pick<TrainingActivity, "date" | "activityType" | "durationSeconds" | "durationMinutes">[]
}

function shiftDay(day: string, offset: number) {
  const date = trainingDate(day)
  date.setDate(date.getDate() + offset)
  return localDateInput(date)
}

export function mondayOf(day: string, weeksAgo = 0) {
  return shiftDay(day, -(trainingDate(day).getDay() + 6) % 7 - weeksAgo * 7)
}

// Progress asks for Monday-based weeks. The dashboard always spans today
// and the preceding six local calendar dates, even over a clock change.
export function activityRange(today = localDateInput(), weeks?: number) {
  return { dateFrom: weeks == null ? shiftDay(today, -6) : mondayOf(today, weeks - 1), dateTo: today }
}

export function dashboardProgress({ runs, lifts, activities }: Logs, today = localDateInput()) {
  const dates = Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6))
  const indices = new Map(dates.map((date, index) => [date, index]))
  // Keep durations in seconds until display, including short sessions.
  const empty = () => ({ days: dates.map(date => ({ date, value: 0, sessions: 0 })), total: 0, sessions: 0 })
  const byType = {
    running: empty(), strength: empty(), cycling: empty(), swimming: empty(),
    elliptical: empty(), stairmaster: empty(), sports: empty(), sauna: empty(),
  } satisfies Record<DashboardModality, ReturnType<typeof empty>>
  let workouts = 0
  let longestRun: number | null = null
  let runningSeconds = 0

  function record(sport: DashboardModality, date: string, value: number) {
    const index = indices.get(date)
    if (index === undefined) return false
    const summary = byType[sport]
    summary.days[index].value += value
    summary.days[index].sessions++
    summary.total += value
    summary.sessions++
    workouts++
    return true
  }

  for (const run of runs) {
    if (!record("running", run.date, run.distanceMiles)) continue
    runningSeconds += run.durationSeconds
    longestRun = Math.max(longestRun ?? 0, run.distanceMiles)
  }
  for (const lift of lifts) record("strength", lift.date, lift.totalTonnage)
  for (const activity of activities) {
    record(activity.activityType, activity.date, activity.durationSeconds ?? activity.durationMinutes * 60)
  }
  const avgPace = byType.running.total > 0 ? runningSeconds / 60 / byType.running.total : null
  return { byType, workouts, longestRun, avgPace }
}
