import { weekOf, type WeekStart } from "@workspace/planning"
import type { TrainingActivity } from "@workspace/api-client-react"
import { activityLabel, milesToMeters, type SportsDetails, type SwimUnit } from "@workspace/planning"
export { swimPaceSeconds } from "@workspace/planning"
import { type ActivityType } from "./dashboard-activities.ts"
import { timeframe, type Timeframe } from "./timeframe.ts"
import { hasActivityDistance } from "./edit-session.ts"
import { localDateInput } from "./training.ts"
import { types, type Sport } from "../workout/model.ts"

export function tracksRecords(sport: Sport) {
  return sport === "track" || (hasActivityDistance(sport) && sport !== "sports")
}

export const recordSports = types.filter(tracksRecords)
export type RecordActivity = Extract<ActivityType, typeof recordSports[number]>

type Session = Pick<TrainingActivity, "date" | "activityType" | "durationSeconds" | "durationMinutes" | "distanceMiles" | "distanceUnit"
  | "floorsClimbed" | "stepsClimbed" | "activityDetail" | "carriedWeightLbs"> & SportsDetails

function seconds(session: Session) {
  return session.durationSeconds ?? session.durationMinutes * 60
}

export function activityPeriod(sessions: Session[], sport: ActivityType, period: Timeframe, today: string, firstDay: WeekStart = 1) {
  let first: string | undefined
  if (period === "all") {
    for (const s of sessions) {
      if (s.activityType === sport && s.date <= today && (!first || s.date < first)) first = s.date
    }
  }
  return timeframe(period, today, first, undefined, firstDay)
}

export function weeklyStats(sessions: Session[], sport: ActivityType, count: number, today = localDateInput(), allTime = false, firstDay: WeekStart = 1) {
  const weeks = Array.from({ length: count }, (_, index) => ({
    week: weekOf(today, firstDay, count - 1 - index), seconds: 0, sessions: 0, distanceMiles: 0,
  }))
  const byWeek = new Map(weeks.map(week => [week.week, week]))
  const loggedWeeks = new Set<string>()
  const sports = new Map<string, { label: string; sessions: number; seconds: number }>()
  let totalSeconds = 0
  let sessionCount = 0
  let distanceMiles = 0
  let distanceCount = 0
  let floors = 0, floorCount = 0
  let steps = 0, stepCount = 0
  for (const session of sessions) {
    if (session.activityType !== sport || session.date > today) continue
    const weekStart = weekOf(session.date, firstDay)
    const week = byWeek.get(weekStart)
    // Only the graph stops at five years. Keep older workouts in all-time
    // totals and type breakdowns without allocating the intervening weeks.
    if (!week && !allTime) continue
    loggedWeeks.add(weekStart)
    const duration = seconds(session)
    if (week) {
      week.seconds += duration
      week.sessions++
    }
    sessionCount++
    totalSeconds += duration
    if (sport === "stairmaster") {
      if (session.floorsClimbed) {
        floors += session.floorsClimbed
        floorCount++
      }
      if (session.stepsClimbed) {
        steps += session.stepsClimbed
        stepCount++
      }
    }
    if (sport === "sports" || session.activityDetail) {
      // Group practices and games together. Keep the first spelling of a custom name.
      const label = activityLabel(sport, { ...session, sportSession: null })
      const key = label.toLowerCase()
      const group = sports.get(key) ?? { label, sessions: 0, seconds: 0 }
      group.sessions++
      group.seconds += duration
      sports.set(key, group)
    }
    if (hasActivityDistance(sport) && session.distanceMiles && session.distanceMiles > 0) {
      if (week) week.distanceMiles += session.distanceMiles
      distanceMiles += session.distanceMiles
      distanceCount++
    }
  }
  const bySport = [...sports.values()].sort((a, b) => b.sessions - a.sessions || a.label.localeCompare(b.label))
  return { weeks, weeksLogged: loggedWeeks.size, totalSeconds, sessionCount, distanceMiles, distanceCount, floors, floorCount, steps, stepCount, bySport }
}

type RecordValue = { date: string; value: number; distanceUnit?: SwimUnit }

function best(previous: RecordValue | null, value: number, date: string, distanceUnit?: SwimUnit) {
  // When the result is tied, show the day the athlete first achieved it.
  return !previous || value > previous.value || (value === previous.value && date < previous.date)
    ? { date, value, ...(distanceUnit && { distanceUnit }) } : previous
}

export function activityRecords(sessions: Session[], sport: ActivityType, today = localDateInput()) {
  let sessionCount = 0
  let duration: RecordValue | null = null
  let distance: RecordValue | null = null
  let speed: RecordValue | null = null
  let floors: RecordValue | null = null
  let steps: RecordValue | null = null
  let heaviestRuck: RecordValue | null = null
  if (!tracksRecords(sport)) return { sessionCount, duration, distance, speed, floors, steps, heaviestRuck }
  for (const session of sessions) {
    if (session.activityType !== sport || session.date > today) continue
    sessionCount++
    const time = seconds(session)
    if (time > 0) duration = best(duration, time, session.date)
    if (sport === "stairmaster") {
      if (session.floorsClimbed) floors = best(floors, session.floorsClimbed, session.date)
      if (session.stepsClimbed) steps = best(steps, session.stepsClimbed, session.date)
    }
    if (sport === "hiking" && session.activityDetail === "ruck" && session.carriedWeightLbs) {
      heaviestRuck = best(heaviestRuck, session.carriedWeightLbs, session.date)
    }
    if (sport === "skiing" && session.activityDetail === "ski-erg") continue
    if (session.distanceMiles && session.distanceMiles > 0) {
      distance = best(distance, session.distanceMiles, session.date, session.distanceUnit)
      if (time > 0) {
        // Use the original whole meters for rowing splits to avoid drift from stored fractions of a mile.
        const rate = sport === "rowing" ? milesToMeters(session.distanceMiles) / time : session.distanceMiles * 3600 / time
        if (rate > 0) speed = best(speed, rate, session.date, session.distanceUnit)
      }
    }
  }
  return { sessionCount, duration, distance, speed, floors, steps, heaviestRuck }
}
