import { z } from "zod"
import {
  activityDetailSchema, activityDistanceUnit, activityLabel, distanceToMiles, formatActivityDistance,
  plannedRunType, sportNames, sportSessions, sportTypeSchema, stairStats, swimUnitSchema, trackSummary,
  workoutTypes as types, type ActivityDetail, type SportsDetails,
} from "@workspace/planning"
import type { PlannedStart } from "../lib/plans.ts"
import { plannedTargets } from "../lib/plan-links.ts"
import {
  activityMeasurements, carriedWeightIssue, convertDistance, hasActivityDistance,
  sportsPayload, stairIssue, stairPayload, stairValues, swimUnit,
} from "../lib/edit-session.ts"
import type { LiftSessionDetail, PreviousLiftExercise, Run, TrainingActivity, TrainingProfile } from "@workspace/api-client-react"
import { templateExercises, type WorkoutTemplate } from "../lib/workout-templates.ts"
import { localDateInput } from "../lib/training.ts"
import { randomUuid } from "../lib/uuid.ts"
import { attemptIssue, attemptSchema, repeatAttempts, trackPayload } from "../lib/track-entry.ts"

export { types, sportNames }
export type Sport = typeof types[number]

export const profileModality = (sport: Sport): TrainingProfile["favoriteModalities"][number] =>
  sport === "run" ? "running" : sport

const quickStartDefaults: Sport[] = ["strength", "run", "cycling", "swimming", "rowing", "stairmaster", "sports"]

export function quickStartTiles(favorites: readonly string[] = []) {
  const preferred = types.filter(sport => favorites.includes(profileModality(sport)))
  const primary = [...new Set([...preferred, ...quickStartDefaults])].slice(0, 7)
  return { primary, more: types.filter(sport => !primary.includes(sport)) }
}

export const missingSport = "Choose which sport you played."

const rowSchema = z.object({
  id: z.string(), weight: z.string(), reps: z.string(), rpe: z.string(), done: z.boolean(),
})
const exerciseSchema = z.object({
  id: z.string(), name: z.string(), sets: z.array(rowSchema),
})
export const draftSchema = z.object({
  id: z.string().uuid(), date: z.string(), sport: z.enum(types), name: z.string(),
  planId: z.number().int().positive().optional(), sessionId: z.string().uuid().optional(),
  startedAt: z.number().nullable(), accumulatedMs: z.number().nonnegative(),
  notes: z.string(), exercises: z.array(exerciseSchema),
  usedSayASet: z.literal(true).optional(),
  results: z.array(attemptSchema).default([]),
  competition: z.boolean().default(false),
  eventId: z.number().int().positive().nullish(),
  sportType: sportTypeSchema.nullable().default(null),
  sportName: z.string().max(40).nullable().default(null),
  sportSession: z.enum(sportSessions).nullable().default(null),
  activityDetail: activityDetailSchema.nullable().default(null),
  distanceUnit: swimUnitSchema.default(null),
  lookupSwimUnit: z.literal(true).optional(),
  carriedWeightLbs: z.string().default(""),
  floorsClimbed: z.string().default(""), stepsClimbed: z.string().default(""),
  distance: z.string(), runType: z.string(), plannedType: z.string().optional(), treadmill: z.boolean(), incline: z.string(),
  rpe: z.string(), reference: z.string(),
}).refine(draft => (draft.planId === undefined) === (draft.sessionId === undefined))
export type Workout = z.infer<typeof draftSchema>
export type WorkoutSet = z.infer<typeof rowSchema>
export type WorkoutExercise = z.infer<typeof exerciseSchema>
export type Start = ({ sport: Sport } | { template: WorkoutTemplate } |
  { lift: LiftSessionDetail } | { run: Run } | { activity: TrainingActivity }) & { plan?: PlannedStart }

export const keyFor = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase()

export function newSet(weight: number | string | null = "", reps: number | string = ""): WorkoutSet {
  return { id: randomUuid(), weight: String(weight ?? ""), reps: String(reps), rpe: "", done: false }
}

export function newExercise(name: string, sets = [newSet()]): WorkoutExercise {
  return { id: randomUuid(), name: name.trim(), sets }
}

// Manual and timed starts copy settings only. Mileage and time are targets.
export function plannedRunSettings(plan?: PlannedStart) {
  return {
    type: plannedRunType(plan),
    treadmill: plan?.treadmill ?? false,
    inclinePercent: (plan?.treadmill ? plan.inclinePercent : undefined) ?? "" as const,
  }
}

export function startWorkout(source: Start, now = Date.now()): Workout {
  const sport = "sport" in source ? source.sport : "run" in source ? "run"
    : "activity" in source ? source.activity.activityType : "strength"
  const run = source.plan && sport === "run" ? plannedRunSettings(source.plan) : "run" in source ? source.run : undefined
  const previousActivity = "activity" in source ? source.activity : undefined
  const settings = source.plan ?? previousActivity
  const details = {
    ...sportsPayload(sport === "sports" ? settings : undefined),
    activityDetail: settings?.activityDetail ?? null,
  }
  const result: Workout = {
    id: randomUuid(), date: localDateInput(new Date(now)), sport, ...details,
    distanceUnit: sport === "swimming" ? swimUnit(previousActivity) : null,
    ...(sport === "swimming" && !previousActivity && { lookupSwimUnit: true as const }),
    carriedWeightLbs: details.activityDetail === "ruck" ? String(previousActivity?.carriedWeightLbs ?? "") : "",
    name: activityLabel(sport, details),
    startedAt: now, accumulatedMs: 0, exercises: [], results: [],
    competition: sport !== "run" && !!source.plan?.competition,
    ...stairValues(), distance: "", rpe: "", notes: "", reference: "",
    runType: run?.type ?? "Easy", treadmill: run?.treadmill ?? false, incline: String(run?.inclinePercent ?? ""),
  }

  if ("template" in source) {
    result.name = source.template.name.slice(0, 120)
    result.exercises = templateExercises(source.template)
      .map(ex => newExercise(ex.exerciseName, Array.from({ length: ex.defaultSets },
        () => newSet(ex.defaultWeightLbs, ex.defaultReps))))
  } else if ("lift" in source) {
    result.name = source.lift.name || "Strength"
    result.exercises = source.lift.exercises.map(ex => newExercise(ex.exerciseName,
      ex.sets.length ? ex.sets.map(set => newSet(set.weightLbs, set.reps)) : [newSet()]))
  } else if ("run" in source || "activity" in source) {
    const previous = "run" in source ? source.run : source.activity
    const seconds = previous.durationSeconds ?? ("durationMinutes" in previous ? previous.durationMinutes * 60 : 0)
    const stairs = "activity" in source && sport === "stairmaster" ? stairStats(source.activity) : []
    const distance = previous.distanceMiles ? formatActivityDistance(previous.distanceMiles, sport,
      details.activityDetail, String(previous.distanceMiles), result.distanceUnit) : ""
    const track = sport === "track" ? previousActivity?.results : undefined
    if (track) result.results = repeatAttempts(track)
    result.reference = [track && trackSummary(track), ...stairs, distance, seconds > 0 && clock(seconds)].filter(Boolean).join(" · ")
  }
  if (source.plan) {
    result.planId = source.plan.planId
    if (sport === "run") result.plannedType = result.runType
    result.sessionId = source.plan.sessionId
    result.name = sport === "strength" ? source.plan.title.slice(0, 120) : source.plan.title
    const target = plannedTargets(source.plan)
    result.reference = target ? "Planned " + target : ""
  }
  return result
}

export function changeWorkoutSportDetails(workout: Workout, details: SportsDetails): Workout {
  return {
    ...workout,
    name: workout.name === activityLabel(workout.sport, workout) ? activityLabel(workout.sport, details) : workout.name,
    sportType: details.sportType ?? null,
    sportName: details.sportType === "other" ? details.sportName ?? null : null,
    sportSession: details.sportSession ?? null,
  }
}

export function changeWorkoutDetail(workout: Workout, activityDetail: ActivityDetail | null): Workout {
  const { sport } = workout
  return {
    ...workout, activityDetail,
    name: workout.name === activityLabel(sport, workout) ? activityLabel(sport, { activityDetail }) : workout.name,
    distance: convertDistance(workout.distance, activityDistanceUnit(sport, workout.activityDetail, workout.distanceUnit),
      activityDistanceUnit(sport, activityDetail, workout.distanceUnit)),
    carriedWeightLbs: activityDetail === "ruck" ? workout.carriedWeightLbs : "",
  }
}

export function isRaceWorkout(workout: Workout) {
  return workout.sport === "run" ? workout.runType === "Race" : workout.competition
}

export function changeWorkoutRace(workout: Workout, change: Pick<Workout, "runType"> | Pick<Workout, "competition">): Workout {
  const next = { ...workout, ...change, ...("runType" in change && { plannedType: undefined }) }
  return isRaceWorkout(next) ? next : { ...next, eventId: null }
}

export function elapsedMs(workout: Workout, now = Date.now()) {
  return workout.accumulatedMs + (workout.startedAt == null ? 0 : Math.max(0, now - workout.startedAt))
}

export function toggleTimer(workout: Workout, now = Date.now()): Workout {
  return workout.startedAt === null
    ? { ...workout, startedAt: now }
    : { ...workout, startedAt: null, accumulatedMs: elapsedMs(workout, now) }
}

export function clock(seconds: number): string {
  const total = Math.floor(seconds)
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map(part => String(part).padStart(2, "0")).join(":")
}

export function setIssue(set: WorkoutSet): string | null {
  if (!/^\d+(\.\d{1,2})?$/.test(set.weight) || Number(set.weight) > 999999.99)
    return "Enter weight in pounds, or 0 for bodyweight."
  if (!/^\d+$/.test(set.reps) || Number(set.reps) < 1 || Number(set.reps) > 2147483647)
    return "Enter a whole number of reps above zero."
  if (set.rpe && !/^(?:[1-9]|10)$/.test(set.rpe)) return "Use a whole effort rating from 1 to 10."
  return null
}

export function totals(workout: Workout) {
  const sets = workout.exercises.flatMap(ex => ex.sets)
  const done = sets.filter(s => s.done)
  return {
    completed: done.length, planned: sets.length,
    volume: done.reduce((v, s) => v + Number(s.weight) * Number(s.reps), 0),
  }
}

// A repeated lift may contain the same movement in multiple blocks.
export function previousRows(exercises: WorkoutExercise[], history: PreviousLiftExercise[]) {
  const byName = new Map(history.map(ex => [keyFor(ex.exerciseName), ex]))
  const used = new Map<string, number>()
  return exercises.map(ex => {
    const key = keyFor(ex.name)
    const offset = used.get(key) ?? 0
    used.set(key, offset + ex.sets.length)
    return { history: byName.get(key), offset }
  })
}

export function finishIssue(w: Workout): string | null {
  if (w.sport === "strength") {
    if (!totals(w).completed) return "Check off at least one completed set before finishing."
    for (const ex of w.exercises) {
      for (const set of ex.sets) if (set.done && setIssue(set)) return setIssue(set)
    }
  } else {
    if (w.sport === "sports" && !w.sportType) return missingSport
    if (w.sport === "track") {
      const issue = attemptIssue(w.results)
      if (issue) return issue
    }
    if (w.sport === "stairmaster") {
      const issue = stairIssue(w)
      if (issue) return issue
    }
    if (w.rpe && !/^(?:[1-9]|10)$/.test(w.rpe)) return "Use a whole effort rating from 1 to 10."
    if (w.sport === "run" && !w.distance) return "Enter your run distance in miles."
    if (w.activityDetail === "ruck") {
      const issue = carriedWeightIssue(w.carriedWeightLbs)
      if (issue) return issue
    }
    if (w.distance && hasActivityDistance(w.sport)) {
      const distance = Number(w.distance)
      const unit = activityDistanceUnit(w.sport, w.activityDetail, w.distanceUnit)
      if (unit !== "mi") {
        if (!/^\d+$/.test(w.distance) || distance <= 0 || distanceToMiles(distance, unit) > 999999.99)
          return "Enter a positive whole number of " + (unit === "m" ? "meters." : "yards.")
      } else {
        const decimals = w.sport === "run" ? 3 : w.sport === "skiing" || w.sport === "swimming" ? 5 : 2
        if (!new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`).test(w.distance) || distance <= 0 || distance >= 100000)
          return `Use a positive distance with up to ${decimals} decimals.`
      }
    }
    if (w.treadmill && w.incline && (!/^\d+(\.\d)?$/.test(w.incline) || Number(w.incline) > 30))
      return "Enter an incline from 0 to 30%, with up to one decimal."
  }
  return null
}

export function finishDurationSeconds(w: Workout, now = Date.now()) {
  return Math.max(1, Math.floor(elapsedMs(w, now) / 1000))
}

export function finishPayload(w: Workout, now = Date.now()) {
  const issue = finishIssue(w)
  if (issue) throw new Error(issue)
  const durationSeconds = finishDurationSeconds(w, now)
  const fields = {
    date: w.date, durationSeconds, clientSessionId: w.id, notes: w.notes.trim() || undefined,
    ...(isRaceWorkout(w) && w.eventId != null && { eventId: w.eventId }),
  }
  if (w.sport === "strength") {
    const exercises = w.exercises.map(ex => ({
      exerciseName: ex.name,
      sets: ex.sets.filter(s => s.done).map((s, index) => ({
        setNumber: index + 1, weightLbs: Number(s.weight), reps: Number(s.reps),
        rpe: s.rpe ? Number(s.rpe) : undefined,
      })),
    })).filter(ex => ex.sets.length)
    return { kind: "strength" as const, body: { ...fields, name: w.name.trim() || "Strength", competition: w.competition, exercises } }
  }
  const rpe = w.rpe ? Number(w.rpe) : undefined
  if (w.sport === "run") {
    return { kind: "run" as const, body: { ...fields, rpe, type: w.runType,
      ...(w.plannedType === w.runType && { typeSource: "plan" as const }),
      distanceMiles: Number(w.distance), treadmill: w.treadmill,
      inclinePercent: w.treadmill && w.incline ? Number(w.incline) : null } }
  }
  return { kind: "activity" as const, body: { ...fields, rpe, activityType: w.sport,
    ...(w.sport === "sports" && sportsPayload(w)),
    ...(w.sport === "track" && { results: trackPayload(w.results) }),
    ...(w.sport === "stairmaster" && stairPayload(w)),
    ...activityMeasurements(w.sport, w),
    competition: w.competition,
    durationMinutes: Math.max(1, Math.round(durationSeconds / 60)) } }
}
