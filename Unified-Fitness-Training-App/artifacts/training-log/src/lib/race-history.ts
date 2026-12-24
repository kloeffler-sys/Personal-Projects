import type { LiftSession, RaceEvent, Run, TrainingActivity } from "@workspace/api-client-react"
import { workoutTypes, type WorkoutType } from "@workspace/planning"
import { historyItems, type HistoryItem } from "../workout/history.ts"
import { raceComparison } from "./race-result.ts"

type Filters = { sport: WorkoutType | "all"; year: string }

export function raceFilters(params: URLSearchParams): Filters {
  const year = params.get("year") ?? ""
  return {
    sport: workoutTypes.find(s => s === params.get("sport")) ?? "all",
    year: /^\d{4}$/.test(year) ? year : "",
  }
}

function filterQuery({ sport, year }: Filters) {
  return (sport !== "all" ? "&sport=" + sport : "") + (year ? "&year=" + year : "")
}

export const raceHistoryUrl = (filters: Filters) => "/prs?tab=races" + filterQuery(filters)
export const editRaceUrl = (workout: HistoryItem, filters: Filters) =>
  "/activities/" + workout.kind + "/" + workout.id + "/edit?from=races" + filterQuery(filters)

export function raceHistory(today: string, events: RaceEvent[], runs: Run[], lifts: LiftSession[], activities: TrainingActivity[]) {
  // Workout IDs are unique only within their own table. Never infer a goal
  // from the day, name or distance of a nearby event.
  const byWorkout = new Map(events.flatMap(event => event.result
    ? [[event.result.kind + "-" + event.result.id, event] as const] : []))
  const workouts = historyItems(
    lifts.filter(s => s.competition && s.date <= today),
    runs.filter(r => r.type === "Race" && r.date <= today),
    activities.filter(a => a.competition && a.date <= today),
  )
  const races = workouts.map(workout => {
    const key = workout.kind + "-" + workout.id
    const linked = byWorkout.get(key)
    const event = linked && linked.id === workout.eventId ? linked : undefined
    const actual = {
      durationSeconds: workout.durationSeconds ?? (workout.durationMinutes ? workout.durationMinutes * 60 : null),
      distanceMiles: workout.distanceMiles ?? null,
    }
    const comparison = raceComparison({
      sport: event?.sport ?? workout.sport,
      distanceUnit: event?.distanceUnit ?? workout.distanceUnit ?? null,
      goalTimeSeconds: event?.goalTimeSeconds ?? null,
    }, actual)
    const status = comparison.difference || (!event ? "No event linked"
      : event.goalTimeSeconds ? "No finish time"
      : event.goal?.trim() ? "Written goal" : "No time goal")
    return { key, workout, event, ...comparison, status }
  })
  const missing = events.filter(event => !event.result && event.date < today)
    .sort((a, b) => b.date.localeCompare(a.date))
  return { races, missing }
}

export type Race = ReturnType<typeof raceHistory>["races"][number]

export function filterRaceHistory(history: ReturnType<typeof raceHistory>, { sport, year }: Filters) {
  const matches = (s: WorkoutType | null, date: string) => (sport === "all" || s === sport) && date.startsWith(year)
  const races = history.races.filter(({ workout }) => matches(workout.sport, workout.date))
  const missing = history.missing.filter(event => matches(event.sport, event.date))
  const timed = races.filter(row => row.delta !== null)
  const met = timed.filter(row => row.delta !== null && row.delta <= 0).length
  return { races, missing, met, timed: timed.length }
}
