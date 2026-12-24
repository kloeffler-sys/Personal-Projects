import type {
  LiftSessionDetail, LiftSessionReplacement, Run, RunInput, TrainingActivity, TrainingActivityInput,
} from "@workspace/api-client-react"
import {
  activityDistanceUnit, detailOptions, distanceToMiles, milesToDistance, sportsPayload,
  type ActivityDetail, type ActivityDistanceUnit, type SportsDetails, type SwimUnit,
} from "@workspace/planning"
import { deviceMarker } from "@workspace/devices"
import { editAttempts, trackPayload, type Attempt } from "./track-entry.ts"

export type EditKind = "run" | "lift" | "activity"
export type EditMode<Record, Payload> = {
  session: Record
  save: (payload: Payload) => void
  cancel: () => void
  changed: () => void
  saving: boolean
}

export function splitDuration(seconds: number | null, legacyMinutes?: number) {
  const total = seconds ?? (legacyMinutes == null ? null : legacyMinutes * 60)
  return total == null ? { minutes: "" as const, seconds: "" as const }
    : { minutes: Math.floor(total / 60), seconds: total % 60 }
}

export function timedDuration(minutes: number, seconds: number) {
  const durationSeconds = minutes * 60 + seconds
  return { durationSeconds, durationMinutes: Math.max(1, Math.round(durationSeconds / 60)) }
}

// The marker is read-only. The API restores it when updating the editable notes.
export function importInfo(session: { notes?: string | null; stravaId?: string | null }) {
  const notes = session.notes ?? ""
  if (session.stravaId) return { provider: "Strava", notes }
  const marker = notes.match(deviceMarker)
  return { provider: marker?.[1], notes: marker ? notes.slice(marker[0].length).replace(/^\n/, "") : notes }
}

type OptionalNumber = number | "" | undefined
const nullable = (value: OptionalNumber) => value === "" || value == null ? null : value

export function runValues(run: Run) {
  return {
    date: run.date, type: run.type, distanceMiles: run.distanceMiles, treadmill: run.treadmill,
    durationMinutes: Math.floor(run.durationSeconds / 60), durationSecondsPart: run.durationSeconds % 60,
    inclinePercent: run.inclinePercent ?? "" as const, avgHr: run.avgHr ?? "" as const,
    maxHr: run.maxHr ?? "" as const, elevationGainFeet: run.elevationGainFeet ?? "" as const,
    rpe: run.rpe ?? "" as const, notes: importInfo(run).notes,
  }
}

export function runPayload(values: {
  date: string; type: string; treadmill: boolean; distanceMiles: number
  durationMinutes: number; durationSecondsPart: number; inclinePercent: OptionalNumber
  avgHr?: OptionalNumber; maxHr?: OptionalNumber; elevationGainFeet?: OptionalNumber
  rpe?: OptionalNumber; notes?: string
}): RunInput {
  return {
    date: values.date, distanceMiles: values.distanceMiles, type: values.type,
    durationSeconds: values.durationMinutes * 60 + values.durationSecondsPart,
    treadmill: values.treadmill, inclinePercent: values.treadmill ? nullable(values.inclinePercent) : null,
    avgHr: nullable(values.avgHr), maxHr: nullable(values.maxHr), rpe: nullable(values.rpe),
    elevationGainFeet: nullable(values.elevationGainFeet), notes: values.notes || null,
  }
}

export function liftValues(session: LiftSessionDetail) {
  return {
    date: session.date, name: session.name ?? "", notes: importInfo(session).notes,
    competition: session.competition ?? false,
    ...splitDuration(session.durationSeconds),
    exercises: session.exercises.map(exercise => ({
      exerciseName: exercise.exerciseName, notes: exercise.notes ?? "",
      sets: exercise.sets.map(set => ({ weightLbs: set.weightLbs, reps: set.reps, rpe: set.rpe ?? "" as const })),
    })),
  }
}

export type LiftPayload = Omit<LiftSessionReplacement, "updatedAt">
export function liftPayload(values: {
  date: string; name: string; notes?: string; minutes: OptionalNumber; seconds: OptionalNumber
  competition: boolean
  exercises: { exerciseName: string; notes?: string; sets: { weightLbs: number; reps: number; rpe?: OptionalNumber }[] }[]
}): LiftPayload {
  return {
    date: values.date, name: values.name || null, notes: values.notes || null,
    competition: values.competition,
    durationSeconds: (values.minutes || 0) * 60 + (values.seconds || 0) || null,
    exercises: values.exercises.map((exercise, orderIndex) => ({
      exerciseName: exercise.exerciseName, notes: exercise.notes || null, orderIndex,
      sets: exercise.sets.map((set, index) => ({
        setNumber: index + 1, weightLbs: set.weightLbs, reps: set.reps, rpe: nullable(set.rpe),
      })),
    })),
  }
}

export { sportsPayload } from "@workspace/planning"

// Keep the typed text until save so an incomplete or invalid count can't
// silently turn into a blank, including when the active workout is restored.
export function stairValues(activity?: TrainingActivity) {
  return {
    floorsClimbed: String(activity?.floorsClimbed ?? ""),
    stepsClimbed: String(activity?.stepsClimbed ?? ""),
  }
}

export type StairValues = ReturnType<typeof stairValues>

export function stairIssue({ floorsClimbed, stepsClimbed }: StairValues) {
  if (floorsClimbed && (!/^\d+$/.test(floorsClimbed) || Number(floorsClimbed) < 1 || Number(floorsClimbed) > 9999))
    return "Enter floors climbed as a whole number from 1 to 9,999."
  if (stepsClimbed && (!/^\d+$/.test(stepsClimbed) || Number(stepsClimbed) < 1 || Number(stepsClimbed) > 200000))
    return "Enter steps climbed as a whole number from 1 to 200,000."
  return null
}

export function stairPayload({ floorsClimbed, stepsClimbed }: StairValues) {
  return {
    floorsClimbed: floorsClimbed ? Number(floorsClimbed) : null,
    stepsClimbed: stepsClimbed ? Number(stepsClimbed) : null,
  }
}

export function hasActivityDistance(sport: string) {
  return sport !== "track" && sport !== "sauna" && sport !== "mobility" && sport !== "conditioning"
}

// The input always holds the displayed unit. Convert at a unit switch and
// at the API boundary, never just relabel an existing value.
export function convertDistance(value: string, from: ActivityDistanceUnit, to: ActivityDistanceUnit) {
  if (!value || from === to || !Number.isFinite(Number(value))) return value
  return String(milesToDistance(distanceToMiles(Number(value), from), to))
}

export function swimUnit(previous?: { distanceUnit?: SwimUnit }): SwimUnit {
  return previous ? previous.distanceUnit ?? null : "m"
}

export function carriedWeightIssue(value: string) {
  if (value && (!/^\d+(\.\d)?$/.test(value) || Number(value) <= 0 || Number(value) > 500))
    return "Enter weight carried above 0 and up to 500 lb, with up to one decimal."
  return null
}

type ActivityMeasures = {
  activityDetail?: ActivityDetail | null
  distanceUnit?: SwimUnit
  carriedWeightLbs?: string
  distance: number | string
}

export function activityMeasurements(sport: string, values: ActivityMeasures) {
  const options = detailOptions(sport)
  const activityDetail = options.find(option => option.value === values.activityDetail)?.value ?? null
  const distance = values.distance === "" || !hasActivityDistance(sport) ? null : Number(values.distance)
  const unit = activityDistanceUnit(sport, activityDetail, values.distanceUnit)
  return {
    ...(sport === "swimming" && values.distanceUnit !== undefined && { distanceUnit: values.distanceUnit }),
    ...(options.length > 0 && { activityDetail }),
    ...(activityDetail === "ruck" && { carriedWeightLbs: values.carriedWeightLbs ? Number(values.carriedWeightLbs) : null }),
    distanceMiles: distance == null ? null : distanceToMiles(distance, unit),
  }
}

export function activityValues(activity: TrainingActivity) {
  const unit = activityDistanceUnit(activity.activityType, activity.activityDetail, activity.distanceUnit)
  return {
    ...sportsPayload(activity),
    ...stairValues(activity),
    results: editAttempts(activity.results),
    activityDetail: activity.activityDetail ?? null,
    carriedWeightLbs: String(activity.carriedWeightLbs ?? ""),
    date: activity.date,
    distanceUnit: activity.distanceUnit,
    distance: activity.distanceMiles == null ? "" as const : milesToDistance(activity.distanceMiles, unit),
    rpe: activity.rpe ?? "" as const,
    competition: activity.competition ?? false,
    ...splitDuration(activity.durationSeconds, activity.durationMinutes || undefined), notes: importInfo(activity).notes,
  }
}

export function activityPayload(type: TrainingActivityInput["activityType"], values: SportsDetails & StairValues & ActivityMeasures & {
  date: string; minutes: number | ""; seconds: number | ""; rpe: OptionalNumber; notes: string
  competition: boolean; results?: Attempt[]
}): TrainingActivityInput {
  const duration = timedDuration(values.minutes || 0, values.seconds || 0)
  return {
    activityType: type, date: values.date,
    ...(type === "track" && !duration.durationSeconds ? { durationSeconds: null, durationMinutes: 0 } : duration),
    ...(type === "track" && { results: trackPayload(values.results ?? []) }),
    ...(type === "sports" && sportsPayload(values)),
    ...(type === "stairmaster" && stairPayload(values)),
    ...activityMeasurements(type, values),
    // Preserve legacy sauna entries where a distance was recorded.
    ...(type === "sauna" && values.distance !== "" && { distanceMiles: Number(values.distance) }),
    competition: values.competition,
    rpe: nullable(values.rpe), notes: values.notes || null,
  }
}
