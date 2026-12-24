import { addDays, formatActivityDistance, sportMatches, trackSummary, type PlanSession, type SessionOutcome, type WorkoutKind, type WorkoutSummary } from "@workspace/planning"
import { localDateInput } from "./training.ts"
import { formatWorkoutDuration } from "./workout-duration.ts"

export function sessionStatus(outcome?: Partial<SessionOutcome>) {
  if (outcome?.status === "skipped") return "skipped"
  return outcome?.status === "completed" && outcome.workout ? "completed" : "planned"
}

export function matchingDates(date: string, today = localDateInput()) {
  const end = addDays(date, 2)
  return { dateFrom: addDays(date, -2), dateTo: end > today ? today : end }
}

export function canLink(session: PlanSession, workout: { date: string; sport: string; kind: WorkoutKind }, today = localDateInput()) {
  const range = matchingDates(session.date, today)
  return workout.date >= range.dateFrom && workout.date <= range.dateTo &&
    sportMatches(session.sport, workout.kind, workout.sport)
}

export function actualMetrics(workout: WorkoutSummary) {
  const { durationSeconds, distanceMiles, tonnage } = workout
  const metrics: string[] = []
  if (workout.results?.length) metrics.push(trackSummary(workout.results, 2))
  if (durationSeconds != null && durationSeconds > 0) metrics.push(durationSeconds % 60
    ? formatWorkoutDuration(durationSeconds) : durationSeconds / 60 + " min")
  if (distanceMiles != null) metrics.push(formatActivityDistance(distanceMiles, workout.activityType ?? workout.kind,
    workout.activityDetail, undefined, workout.distanceUnit))
  if (tonnage != null) metrics.push(tonnage.toLocaleString() + " lb")
  return metrics.join(" · ")
}

export function plannedTargets({ distanceMiles, durationMinutes }: Pick<PlanSession, "distanceMiles" | "durationMinutes">) {
  return [distanceMiles != null && distanceMiles + " mi", durationMinutes != null && durationMinutes + " min"]
    .filter(Boolean).join(" · ")
}

export function planComparison(durationMinutes: number | undefined, workout: WorkoutSummary, distanceMiles?: number) {
  const targets = plannedTargets({ durationMinutes, distanceMiles })
  const actual = distanceMiles != null && workout.distanceMiles != null && workout.durationSeconds != null
    ? formatActivityDistance(workout.distanceMiles, workout.activityType ?? workout.kind, workout.activityDetail,
      undefined, workout.distanceUnit) + " in " + formatWorkoutDuration(workout.durationSeconds)
    : actualMetrics(workout)
  return [targets && "Planned " + targets, actual ? "Did " + actual : "Completed"]
    .filter(Boolean).join(" · ")
}
