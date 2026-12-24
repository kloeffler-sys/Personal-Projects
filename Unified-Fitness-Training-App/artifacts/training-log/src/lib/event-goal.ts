import { benchmarkLabel, benchmarks, eventFields, type EventDistanceUnit, type WorkoutType } from "@workspace/planning"
import type { EventInput } from "@workspace/api-client-react"
import { formatClock, paceLabel, unitMeters } from "./goal-format.ts"

type GoalDetails = Pick<EventInput, "sport" | "distanceMeters" | "distanceUnit" | "goalTimeSeconds" | "goal">
export type DistanceDraft = { choice: string; distance: string; unit: EventDistanceUnit }

// Events have no SkiErg, ruck or track subtype. Only offer general sport presets.
export function eventDistances(sport: WorkoutType | null) {
  return benchmarks.flatMap(b => b.sport !== "track" && b.sport === sport && !b.activityDetail ? [b] : [])
}

const toMeters = (n: number, unit: EventDistanceUnit) => Number((n * unitMeters[unit]).toFixed(2))

// Find the shortest value that converts back to the same hundredth of a
// meter, so saving an unrelated edit won't drift a custom distance.
function inUnit(meters: number, unit: EventDistanceUnit) {
  const value = meters / unitMeters[unit]
  for (let places = 0; places <= 6; places++) {
    const rounded = Number(value.toFixed(places))
    if (toMeters(rounded, unit) === meters) return rounded
  }
  return value
}

export function distanceDraft(sport: WorkoutType | null, saved?: GoalDetails): DistanceDraft {
  const presets = eventDistances(sport)
  if (sport && saved?.sport === sport && saved.distanceMeters && saved.distanceUnit) {
    const { distanceMeters: meters, distanceUnit: unit } = saved
    const preset = presets.find(p => p.meters === meters && p.unit === unit)
    return { choice: preset ? String(meters) : "custom", distance: preset ? "" : String(inUnit(meters, unit)), unit }
  }
  return { choice: presets.length ? "" : "custom", distance: "", unit: sport === "swimming" || sport === "rowing" ? "m" : "mi" }
}

export function eventGoalValues(sport: WorkoutType | null, draft: DistanceDraft, clock: string[], goal: string) {
  const fields = eventFields(sport)
  const distance = draft.distance.trim()
  const custom = fields.distance && draft.choice === "custom" && !!distance
  const preset = fields.distance && eventDistances(sport).find(p => String(p.meters) === draft.choice)
  const distanceMeters = custom ? toMeters(Number(distance), draft.unit) : preset ? preset.meters : null
  const distanceUnit = custom ? draft.unit : preset ? preset.unit : null
  const [hours, minutes, seconds] = clock.map(Number)
  const goalTimeSeconds = fields.time && clock.some(Boolean) ? hours * 3600 + minutes * 60 + seconds : null
  const values = { sport, distanceMeters, distanceUnit, goalTimeSeconds, goal: goal.trim() || null }
  let error = ""
  if (custom && (!/^\d*\.?\d+$/.test(distance) || !distanceMeters || distanceMeters > 99999999.99)) {
    error = "Enter a distance between 0.01 and 99,999,999.99 meters."
  } else if (goalTimeSeconds !== null && (!clock.every(part => /^\d{0,2}$/.test(part)) || minutes >= 60 || seconds >= 60 || goalTimeSeconds < 1)) {
    error = "Use whole seconds and a goal time from 0:00:01 to 99:59:59."
  }
  return { values, error }
}

export function eventDistance({ sport, distanceMeters, distanceUnit }: GoalDetails) {
  if (!sport || !distanceMeters || !distanceUnit) return ""
  return eventDistances(sport).some(p => p.meters === distanceMeters && p.unit === distanceUnit)
    ? benchmarkLabel({ sport, metric: "time", distanceMeters })
    : inUnit(distanceMeters, distanceUnit).toLocaleString("en-US", { maximumFractionDigits: 6 }) + " " + distanceUnit
}

export function eventGoal(details: GoalDetails) {
  const { sport, distanceMeters, distanceUnit, goalTimeSeconds, goal } = details
  const distance = eventDistance(details)
  const pace = distance && sport && goalTimeSeconds
    ? paceLabel({ sport, metric: "time", distanceMeters }, goalTimeSeconds, distanceUnit === "yd" ? "yd" : "m") : ""
  const time = goalTimeSeconds ? "Goal " + formatClock(goalTimeSeconds) : ""
  return { summary: [distance, time].filter(Boolean).join(" · "), goal: goal?.trim() ?? "", pace }
}
