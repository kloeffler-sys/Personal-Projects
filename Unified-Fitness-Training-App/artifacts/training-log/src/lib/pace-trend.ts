import { weekOf, type WeekStart } from "@workspace/planning"
import { runTypes } from "./training.ts"
import type { Run } from "@workspace/api-client-react"
import { activityRange } from "./dashboard-activities.ts"

export type PaceWeek = {
  week: string
  pace: number | null
  miles: number
  seconds: number
  runs: Run[]
}
export type PaceComparison = {
  first: number
  latest: number
  weeks: number
  change: "faster" | "slower" | "same"
  seconds: number
}

// Allow floating-point noise at exact boundaries, e.g. 99 seconds / 0.55 miles.
const epsilon = 1e-9

function periodPace(weeks: PaceWeek[]) {
  let count = 0, miles = 0, seconds = 0
  for (const week of weeks) {
    count += week.runs.length
    miles += week.miles
    seconds += week.seconds
  }
  return count >= 2 ? seconds / miles : null
}

export function comparisonWindows<T>(weeks: T[], hasData: (week: T) => boolean) {
  const start = weeks.findIndex(hasData)
  if (start < 0) return null
  // Both windows span calendar weeks, including gaps. An odd middle week
  // belongs to neither window. The latest always ends in the current week.
  const width = Math.min(4, Math.floor((weeks.length - start) / 2))
  if (width < 2) return null
  return { width, first: weeks.slice(start, start + width), latest: weeks.slice(-width) }
}

function comparison(weeks: PaceWeek[]): PaceComparison | null {
  const windows = comparisonWindows(weeks, w => w.pace !== null)
  if (!windows) return null
  const first = periodPace(windows.first)
  const latest = periodPace(windows.latest)
  if (first == null || latest == null) return null
  const difference = Math.abs(latest - first)
  return {
    first: first / 60, latest: latest / 60, weeks: windows.width,
    change: difference < 3 - epsilon ? "same" : latest < first ? "faster" : "slower",
    seconds: Math.round(difference),
  }
}

export function paceTrend(runs: readonly Run[], timeframe: number, today: string, type: string | null, includeTreadmill: boolean, allTime = false, firstDay: WeekStart = 1) {
  const { dateFrom, dateTo } = activityRange(today, timeframe, firstDay)
  const weeks = Array.from({ length: timeframe }, (_, i): PaceWeek => ({
    week: weekOf(today, firstDay, timeframe - 1 - i), pace: null, miles: 0, seconds: 0, runs: [],
  }))
  const byWeekStart = new Map(weeks.map(week => [week.week, week]))
  const counts = new Map<string, number>()
  const omitted: Run[] = []
  let total = 0, hasTreadmill = false, truncated = false
  for (const run of runs) {
    if (run.date > dateTo || (!allTime && run.date < dateFrom)) continue
    // Keep menu counts stable while changing either filter.
    total++
    counts.set(run.type, (counts.get(run.type) ?? 0) + 1)
    if (type !== null && run.type !== type) continue
    if (run.treadmill) {
      hasTreadmill = true
      if (!includeTreadmill) continue
    }
    // The menu counts the full requested range, even if a run predates
    // the chart's oldest point.
    if (run.date < dateFrom) {
      truncated = true
      continue
    }
    const secondsPerMile = run.durationSeconds / run.distanceMiles
    if (secondsPerMile < 180 - epsilon || secondsPerMile > 1800 + epsilon) {
      omitted.push(run)
      continue
    }
    const week = byWeekStart.get(weekOf(run.date, firstDay))!
    week.runs.push(run)
    week.miles += run.distanceMiles
    week.seconds += run.durationSeconds
  }
  for (const week of weeks) if (week.miles) week.pace = week.seconds / week.miles / 60

  const custom = [...counts.keys()].filter(t => !runTypes.includes(t)).sort((a, b) => a.localeCompare(b, "en"))
  const types = [...runTypes, ...custom].filter(t => counts.has(t)).map(t => ({ type: t, count: counts.get(t)! }))
  return { weeks, omitted, trend: comparison(weeks), types, total, hasTreadmill, truncated }
}

// Work in seconds for aligned clock ticks, then return minutes per mile.
// Keep a full minute visible even with a single point or nearly flat line.
export function paceAxis(weeks: readonly Pick<PaceWeek, "pace">[]) {
  const paces = weeks.flatMap(w => w.pace == null ? [] : [w.pace * 60])
  const low = paces.length ? Math.min(...paces) : 180
  const high = paces.length ? Math.max(...paces) : 1800
  const spread = high - low
  const padding = Math.max((60 - spread) / 2, Math.min(30, spread * 0.08))
  const lower = low - padding
  const upper = high + padding
  // Align longer steps to whole minutes without forcing a zero origin.
  const start = (step: number) => {
    const unit = Math.min(step, 60)
    return Math.floor(lower / unit) * unit
  }
  const step = [15, 30, 60, 120, 180, 240].find(s => upper - start(s) <= 6 * s) ?? 300
  const first = start(step)
  const count = Math.ceil((upper - first) / step) + 1
  const ticks = Array.from({ length: count }, (_, i) => (first + i * step) / 60)
  return { ticks, min: ticks[0], max: ticks[ticks.length - 1] }
}
