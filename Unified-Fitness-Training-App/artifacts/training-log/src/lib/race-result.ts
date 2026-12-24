import type { EventResult, RaceEvent } from "@workspace/api-client-react"
import { dayDifference, eventFields, validDate, type WorkoutType } from "@workspace/planning"
import { formatClock, paceLabel, unitMeters } from "./goal-format.ts"

export type RaceTime = Pick<EventResult, "durationSeconds" | "distanceMiles">

// Suggest the event closest to the log's date, including backdated or imported
// workouts. Keep the server's start-time order for events on the same day.
export function raceChoices(events: RaceEvent[], sport: WorkoutType, date: string, originalId?: number | null) {
  const matches = events.filter(e => (!e.sport || e.sport === sport) && (!e.result || e.id === originalId))
  if (!validDate(date)) return matches
  const gap = (e: RaceEvent) => Math.abs(dayDifference(date, e.date))
  return matches.sort((a, b) => gap(a) - gap(b) || a.date.localeCompare(b.date))
}

export function raceComparison(event: Pick<RaceEvent, "sport" | "distanceUnit" | "goalTimeSeconds">, result: RaceTime) {
  const { goalTimeSeconds: target, distanceUnit, sport } = event
  const seconds = result.durationSeconds
  const finish = seconds != null && seconds > 0 ? formatClock(seconds) : ""
  const delta = target && seconds != null && seconds > 0 ? seconds - target : null
  const difference = delta === null ? "" : delta === 0 ? "Right on goal"
    : formatClock(Math.abs(delta)) + (delta < 0 ? " under goal" : " over goal")
  const meters = (result.distanceMiles ?? 0) * unitMeters.mi
  const unit = distanceUnit ?? (sport === "swimming" || sport === "rowing" ? "m" : "mi")
  const distance = meters > 0 ? (meters / unitMeters[unit]).toLocaleString("en-US", {
    maximumFractionDigits: unit === "mi" || unit === "km" ? 3 : 1,
  }) + " " + unit : ""
  // Compare actual elapsed time with the target. Never extrapolate a finish
  // time from the course length or infer success on a free-text goal.
  const pace = meters > 0 && seconds && sport && eventFields(sport).distance
    ? paceLabel({ sport, metric: "time", distanceMeters: meters }, seconds, unit === "yd" ? "yd" : "m") : ""
  return { finish, delta, difference, distance, pace }
}

export function raceEventError(error: unknown) {
  if (!error || typeof error !== "object" || !("data" in error)) return
  const data = error.data
  if (!data || typeof data !== "object" || !("code" in data)) return
  switch (data.code) {
    case "event_unavailable": return "That event is no longer available. Choose another event or save without linking."
    case "event_mismatch": return "That event doesn't match this race. Check the activity or choose another event."
    case "event_taken": return "That event already has a result. Choose another event or save without linking."
    default: return undefined
  }
}
