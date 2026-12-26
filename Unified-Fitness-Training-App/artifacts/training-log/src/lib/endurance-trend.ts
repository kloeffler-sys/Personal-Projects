import { weekOf, type WeekStart } from "@workspace/planning"
import type { TrainingActivity } from "@workspace/api-client-react"
import { mileMeters, milesToDistance } from "@workspace/planning"
import { activityRange } from "./dashboard-activities.ts"
import { comparisonWindows } from "./pace-trend.ts"

export type EnduranceSport = "cycling" | "swimming"
type PoolUnit = "yd" | "m"
export type EnduranceWeek = {
  week: string
  value: number | null
  distance: number
  seconds: number
  sessions: TrainingActivity[]
}

type Entry = {
  session: TrainingActivity
  sport: EnduranceSport
  seconds: number
  distance: number
  source: "mi" | PoolUnit
}

function measure(session: TrainingActivity): Entry | null {
  const { activityType, distanceMiles, distanceUnit } = session
  if (activityType !== "cycling" && activityType !== "swimming") return null
  const seconds = session.durationSeconds ?? session.durationMinutes * 60
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  if (distanceMiles == null || !Number.isFinite(distanceMiles) || distanceMiles <= 0) return null

  // Pool entries are stored as miles to five places. Recover the exact whole
  // length in the recorded unit before converting, then keep all fractions.
  const source = activityType === "swimming" && distanceUnit ? distanceUnit : "mi"
  const distance = milesToDistance(distanceMiles, source)
  return distance > 0 ? { session, sport: activityType, seconds, distance, source } : null
}

function chartDistance({ sport, distance, source }: Entry, unit: PoolUnit) {
  if (sport === "cycling" || source === unit) return distance
  if (source === "mi") return distance * (unit === "m" ? mileMeters : 1760)
  return unit === "m" ? distance * 0.9144 : distance / 0.9144
}

function rate(sport: EnduranceSport, distance: number, seconds: number) {
  return sport === "cycling" ? distance * 3600 / seconds : seconds * 100 / distance
}

export function sessionRate(session: TrainingActivity, unit: PoolUnit): number | null {
  const entry = measure(session)
  if (!entry) return null
  return rate(entry.sport, chartDistance(entry, unit), entry.seconds)
}

function periodRate(weeks: EnduranceWeek[], sport: EnduranceSport) {
  let count = 0, distance = 0, seconds = 0
  for (const week of weeks) {
    count += week.sessions.length
    distance += week.distance
    seconds += week.seconds
  }
  return count >= 2 ? rate(sport, distance, seconds) : null
}

function comparison(weeks: EnduranceWeek[], sport: EnduranceSport) {
  const windows = comparisonWindows(weeks, week => week.value !== null)
  if (!windows) return null
  const first = periodRate(windows.first, sport)
  const latest = periodRate(windows.latest, sport)
  if (first == null || latest == null) return null
  const difference = Math.abs(latest - first)
  const faster = sport === "cycling" ? latest > first : latest < first
  const threshold = sport === "cycling" ? 0.1 : 1
  // Avoid treating an exact 0.1 mph difference as smaller due to floating point.
  const change = difference < threshold - 1e-9 ? "same" : faster ? "faster" : "slower"
  return { first, latest, weeks: windows.width, change, difference } as const
}

export function enduranceTrend(sessions: readonly TrainingActivity[], sport: EnduranceSport,
  timeframe: number, today: string, preferredUnit?: PoolUnit, firstDay: WeekStart = 1) {
  const { dateFrom, dateTo } = activityRange(today, timeframe, firstDay)
  const weeks = Array.from({ length: timeframe }, (_, i): EnduranceWeek => ({
    week: weekOf(today, firstDay, timeframe - 1 - i), value: null, distance: 0, seconds: 0, sessions: [],
  }))
  const byWeekStart = new Map(weeks.map(week => [week.week, week]))
  const omitted: TrainingActivity[] = []
  const eligible: Entry[] = []
  let lastSwim: TrainingActivity | undefined
  for (const session of sessions) {
    if (session.activityType !== sport || session.date < dateFrom || session.date > dateTo) continue
    const entry = measure(session)
    if (!entry) {
      omitted.push(session)
      continue
    }
    eligible.push(entry)
    if (sport === "swimming" && (!lastSwim || session.date > lastSwim.date ||
      (session.date === lastSwim.date && session.createdAt > lastSwim.createdAt))) lastSwim = session
  }
  const unit = preferredUnit ?? (lastSwim ? lastSwim.distanceUnit ?? "yd" : "m")
  for (const entry of eligible) {
    const week = byWeekStart.get(weekOf(entry.session.date, firstDay))!
    week.sessions.push(entry.session)
    week.distance += chartDistance(entry, unit)
    week.seconds += entry.seconds
  }
  for (const week of weeks) if (week.distance) week.value = rate(sport, week.distance, week.seconds)
  return { weeks, unit, omitted, trend: comparison(weeks, sport) }
}

export function enduranceAxis(weeks: readonly Pick<EnduranceWeek, "value">[], sport: EnduranceSport) {
  const values = weeks.flatMap(w => w.value != null && Number.isFinite(w.value) ? [w.value] : [])
  const low = values.length ? Math.min(...values) : 0
  const high = values.length ? Math.max(...values) : 0
  const span = sport === "cycling" ? 2 : 20
  const spread = high - low
  const padding = Math.max((span - spread) / 2, spread * 0.08)
  const lower = Math.max(0, low - padding)
  const upper = Math.max(lower + span, high + padding)

  // Use round clock steps for swims and half-mile-per-hour steps for close
  // rides. Scale farther for unusual but valid values without excluding them.
  const steps = sport === "cycling" ? [0.5, 1, 2, 2.5, 5] : [5, 10, 15, 20, 30, 60]
  const start = (step: number) => Math.floor(lower / step) * step
  const fits = (step: number) => upper - start(step) <= 6 * step
  let step = steps.find(fits) ?? steps[steps.length - 1]
  while (!fits(step)) step *= 2
  const min = start(step)
  const count = Math.ceil((upper - min) / step) + 1
  const ticks = Array.from({ length: count }, (_, i) => min + i * step)
  return { min, max: ticks[ticks.length - 1], ticks }
}
