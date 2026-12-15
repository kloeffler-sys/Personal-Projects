import type { TrainingActivity } from "@workspace/api-client-react"
import { localDateInput, trainingDate } from "./training.ts"

export const dashboardWeeks = 26
export type ActivityType = TrainingActivity["activityType"]
type Activity = Pick<TrainingActivity, "date" | "activityType" | "durationSeconds" | "durationMinutes">

// Advance by calendar days, including when the clocks change during the week.
export function mondayOf(day: string, weeksAgo = 0) {
  const date = trainingDate(day)
  date.setDate(date.getDate() - (date.getDay() + 6) % 7 - weeksAgo * 7)
  return localDateInput(date)
}

export function activityRange(today = localDateInput(), weeks = dashboardWeeks) {
  return { dateFrom: mondayOf(today, weeks - 1), dateTo: today }
}

export function activityProgress(activities: Activity[], today = localDateInput()) {
  const mondays = Array.from({ length: dashboardWeeks }, (_, i) => mondayOf(today, dashboardWeeks - 1 - i))
  const indices = new Map(mondays.map((week, index) => [week, index]))
  const thisMonth = today.slice(0, 7)
  const empty = () => ({
    weeks: mondays.map(week => ({ week, minutes: 0 })),
    secondsThisWeek: 0, sessionsThisWeek: 0, secondsThisMonth: 0, sessionsThisMonth: 0,
  })
  const byType = {
    cycling: empty(), swimming: empty(), elliptical: empty(), stairmaster: empty(), sauna: empty(),
  } satisfies Record<ActivityType, ReturnType<typeof empty>>

  for (const activity of activities) {
    if (activity.date > today || activity.date < mondays[0]) continue
    const index = indices.get(mondayOf(activity.date))
    if (index === undefined) continue
    const summary = byType[activity.activityType]
    const seconds = activity.durationSeconds ?? activity.durationMinutes * 60
    summary.weeks[index].minutes += seconds / 60
    if (index === dashboardWeeks - 1) {
      summary.secondsThisWeek += seconds
      summary.sessionsThisWeek++
    }
    if (activity.date.startsWith(thisMonth)) {
      summary.secondsThisMonth += seconds
      summary.sessionsThisMonth++
    }
  }
  return byType
}
