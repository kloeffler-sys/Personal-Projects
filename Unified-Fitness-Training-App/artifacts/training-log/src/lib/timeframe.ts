import { weekOf, type WeekStart } from "@workspace/planning"
import { dayDifference } from "@workspace/planning"
import { activityRange } from "./dashboard-activities.ts"
import { trainingDate } from "./training.ts"

export const timeframes = {
  "4": "Last 4 Weeks",
  "12": "Last 12 Weeks",
  "26": "Last 6 Months",
  "52": "Last Year",
  all: "All time",
} as const
export type Timeframe = keyof typeof timeframes

function dateLabel(day: string, year: boolean) {
  return trainingDate(day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: year ? "numeric" : undefined })
}

// All-time totals use the entire history. Only the graph is padded or
// cropped. Count calendar weeks so a DST transition can't shift a week.
export function timeframe(period: Timeframe, today: string, firstWorkoutDate?: string | null, weeklyCount?: number, firstDay: WeekStart = 1) {
  const allTime = period === "all"
  const first = firstWorkoutDate && firstWorkoutDate <= today ? firstWorkoutDate : null
  const count = allTime ? weeklyCount ?? (first ? 1 + dayDifference(weekOf(first, firstDay), weekOf(today, firstDay)) / 7 : 1)
    : Number(period)
  const weeks = Math.min(260, Math.max(4, count))
  const range = activityRange(today, weeks, firstDay)
  const crossYear = range.dateFrom.slice(0, 4) !== today.slice(0, 4)
  const note = allTime ? (first ? "Since " + dateLabel(first, true) : "All time")
    : dateLabel(range.dateFrom, crossYear) + " – " + dateLabel(today, crossYear)
  const request: { dateFrom?: string; dateTo: string } = allTime ? { dateTo: today } : range
  const label = timeframes[period]
  const emptySuffix = allTime ? "yet" : "in the " + label.toLowerCase()
  return { label, emptySuffix, weeks, range, request, note, truncated: count > weeks, allTime }
}

// Stats already include a row for each week through the current week.
// Only brand-new or very long histories need presentation adjustments.
export function graphWeeks<T extends { week: string }>(rows: T[], weeks: number, today: string, empty: Omit<T, "week">, firstDay: WeekStart = 1) {
  const visible = rows.slice(-weeks)
  const padding = Array.from({ length: weeks - visible.length }, (_, i) =>
    ({ ...empty, week: weekOf(today, firstDay, weeks - i - 1) }))
  return [...padding, ...visible]
}
