import type { TrainingActivity } from "@workspace/api-client-react"
import { mondayOf, type ActivityType } from "./dashboard-activities.ts"
import { localDateInput } from "./training.ts"

type Session = Pick<TrainingActivity, "date" | "activityType" | "durationSeconds" | "durationMinutes" | "distanceMiles">

function seconds(session: Session) {
  return session.durationSeconds ?? session.durationMinutes * 60
}

export function weeklyStats(sessions: Session[], sport: ActivityType, count: number, today = localDateInput()) {
  const weeks = Array.from({ length: count }, (_, index) => ({
    week: mondayOf(today, count - 1 - index), seconds: 0, sessions: 0,
  }))
  const byWeek = new Map(weeks.map(week => [week.week, week]))
  let totalSeconds = 0
  let sessionCount = 0
  let distanceMiles = 0
  let distanceCount = 0
  for (const session of sessions) {
    if (session.activityType !== sport || session.date > today) continue
    const week = byWeek.get(mondayOf(session.date))
    if (!week) continue
    const duration = seconds(session)
    week.seconds += duration
    week.sessions++
    sessionCount++
    totalSeconds += duration
    if (sport !== "sauna" && session.distanceMiles && session.distanceMiles > 0) {
      distanceMiles += session.distanceMiles
      distanceCount++
    }
  }
  return { weeks, totalSeconds, sessionCount, distanceMiles, distanceCount }
}

type RecordValue = { date: string; value: number }

function best(previous: RecordValue | null, value: number, date: string) {
  // When the result is tied, show the day the athlete first achieved it.
  return !previous || value > previous.value || (value === previous.value && date < previous.date)
    ? { date, value } : previous
}

export function activityRecords(sessions: Session[], sport: ActivityType, today = localDateInput()) {
  const weeks = new Set<string>()
  let sessionCount = 0
  let latestDate = ""
  let duration: RecordValue | null = null
  let distance: RecordValue | null = null
  let speed: RecordValue | null = null
  for (const session of sessions) {
    if (session.activityType !== sport || session.date > today) continue
    sessionCount++
    if (session.date > latestDate) latestDate = session.date
    if (sport === "sauna") {
      weeks.add(mondayOf(session.date))
      continue
    }
    const time = seconds(session)
    if (time > 0) duration = best(duration, time, session.date)
    if (session.distanceMiles && session.distanceMiles > 0) {
      distance = best(distance, session.distanceMiles, session.date)
      if (time > 0) speed = best(speed, session.distanceMiles * 3600 / time, session.date)
    }
  }
  return { sessionCount, latestDate, saunaWeeks: weeks.size, duration, distance, speed }
}

// Distances are stored in miles. A swim split uses 100 of the 1,760 yards in a mile.
export function swimPaceSeconds(milesPerHour: number) {
  return Math.round(3600 * 100 / (1760 * milesPerHour))
}
