import {
  bestTrack, formatTrack, trackMeasure, trackEvent, type TrackResult,
  benchmarks, bestPerformance, exerciseKey, metricInfo, metricsFor, mileMeters, swimPaceSeconds,
  type GoalMatch, type Measure, type Performance, type WorkoutType,
} from "@workspace/planning"
import type { Goal } from "./goals.ts"
import { sameMeasure } from "./goal-format.ts"
import { trainingDate } from "./training.ts"
import { formatWorkoutDuration } from "./workout-duration.ts"

export function sortedGoals(goals: readonly Goal[]) {
  const open = goals.filter(goal => !goal.reached).sort((a, b) =>
    (a.targetDate ?? "9999-12-31").localeCompare(b.targetDate ?? "9999-12-31") ||
    b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
  const reached = goals.filter(goal => goal.reached).sort((a, b) =>
    b.reached!.date.localeCompare(a.reached!.date) || b.id - a.id)
  return { open, reached }
}

export function goalDeadline(day: string, today: string) {
  // Date-only ISO strings stay a whole number of days apart through DST.
  const days = (Date.parse(day) - Date.parse(today)) / 86_400_000
  const date = trainingDate(day).toLocaleDateString("en-US", { month: "short", day: "numeric" })
  if (days < 0) return date + " · Target date passed"
  if (days === 0) return "By today"
  const count = days >= 7 ? Math.ceil(days / 7) : days
  const unit = days >= 7 ? "week" : "day"
  return `By ${date} · ${count} ${unit}${count === 1 ? "" : "s"} left`
}

export function goalNumbers(goal: Goal) {
  const target = goal.metric === "weight" && goal.targetValue === 0 ? goal.reps! : goal.targetValue
  const best = goal.best?.value
  const lower = metricInfo[goal.metric].direction === "lower"
  const gap = best == null ? null : Math.max(0, lower ? best - target : target - best)
  return { gap, target, percent: lower ? null : Math.min(100, 100 * (best ?? 0) / target) }
}

export function liftGoal(goals: readonly Goal[], exercise: string, reps: number) {
  const matches = goals.filter(g => !g.reached && g.metric === "weight" &&
    exerciseKey(g.exerciseName ?? "") === exerciseKey(exercise))
  return matches.find(g => g.reps === reps) ?? matches[0]
}

export type RecordRow = { measure: Measure; match: GoalMatch | null; goal?: Goal }

// One place for standard distances, custom distances, and distinct subsets
// such as SkiErg. Open goals have an action even before a first result.
export function recordRows(sport: WorkoutType, goals: readonly Goal[], results: readonly Measure[],
  performances: readonly Performance[], today: string) {
  const entries = performances.filter(entry => entry.sport === sport)
  const measures = new Map<string, Measure>()
  function add(m: Measure) {
    if (m.sport !== sport || m.metric === "weight") return
    const { metric, activityDetail, distanceMeters } = m
    const key = [metric, activityDetail, distanceMeters].join("/")
    if (!measures.has(key)) measures.set(key, { sport, metric, activityDetail, distanceMeters })
  }
  for (const metric of metricsFor(sport)) {
    if (metric === "time" || metric === "weight") continue
    add({ sport, metric, activityDetail: metric === "carried_weight" ? "ruck" : null })
    if (sport === "skiing") add({ sport, metric, activityDetail: "ski-erg" })
    if (sport === "hiking") add({ sport, metric, activityDetail: "ruck" })
  }
  for (const b of benchmarks) if (b.sport !== "track") add({ sport: b.sport, metric: "time", activityDetail: b.activityDetail, distanceMeters: b.meters })
  for (const m of [...goals, ...results]) add(m)

  const general: RecordRow[] = [], timed: RecordRow[] = []
  for (const measure of measures.values()) {
    const goal = goals.find(g => !g.reached && sameMeasure(g, measure))
    const match = bestPerformance(measure, entries, today)
    const isTime = measure.metric === "time"
    if (!match && !goal && (sport !== "run" || measure.metric === "duration")) continue
    const rows = isTime ? timed : general
    rows.push({ measure, match, goal })
  }
  return { general, timed }
}

// A speed record is a session average, separate from a full time at a specific distance.
export function fastestSession(entries: readonly Performance[], sport: WorkoutType, today: string) {
  let best: { entry: Performance; speed: number } | null = null
  for (const entry of entries) {
    if (entry.sport !== sport || entry.date > today || entry.source !== "activity" ||
      !entry.duration || !entry.distanceMeters || entry.activityDetail === "ski-erg") continue
    const speed = entry.distanceMeters / entry.duration
    if (!best || speed > best.speed || (speed === best.speed && entry.date < best.entry.date)) best = { entry, speed }
  }
  if (!best) return null
  const { speed, entry } = best
  const mph = speed * 3600 / mileMeters
  const value = sport === "rowing" ? formatWorkoutDuration(Math.round(500 / speed)) + " /500 m"
    : sport === "swimming" ? formatWorkoutDuration(swimPaceSeconds(mph, entry.distanceUnit)) + (entry.distanceUnit === "m" ? " /100 m" : " /100 yd")
    : mph.toFixed(2) + " mph"
  return { entry, value, label: sport === "rowing" || sport === "swimming" ? "Best average pace" : "Best average speed" }
}

// Compare once per event with the log as it was before this save. A first
// measured attempt establishes a baseline and is not an improvement yet.
export function improvedEvents(results: readonly TrackResult[], previous: readonly Performance[], today: string) {
  const improvements: string[] = []
  for (const result of bestTrack(results)) {
    const measure = trackMeasure(result.event)
    const prior = bestPerformance(measure, previous, today)
    if (!prior) continue
    if (metricInfo[measure.metric].direction === "lower" ? result.value < prior.value : result.value > prior.value) {
      improvements.push(trackEvent(result.event)!.label + " " + formatTrack(result.event, result.value))
    }
  }
  return improvements
}
