import type { LiftSession, Run, TrainingActivity } from "@workspace/api-client-react"
import { activityLabel, formatActivityDistance, stairStats, trackSummary, type ActivityDetail, type TrackResult } from "@workspace/planning"
import { trainingDate } from "../lib/training.ts"
import { formatPace, formatTonnage } from "../lib/utils.ts"
import { formatWorkoutDuration } from "../lib/workout-duration.ts"
import { sportNames, types, type Sport } from "./model.ts"

export type HistorySport = Sport | "all"
const kinds = ["run", "lift", "activity"] as const
type Kind = typeof kinds[number]

export interface HistoryItem {
  eventId?: number | null
  kind: Kind
  id: number
  sport: Sport
  activityDetail?: ActivityDetail | null
  name: string
  date: string
  createdAt: string
  durationSeconds: number | null
  durationMinutes?: number
  distanceMiles?: number | null
  distanceUnit?: TrainingActivity["distanceUnit"]
  totalTonnage?: number
  notes?: string | null
  results?: TrackResult[]
  summary: string
  details: string
}

const dateLabel = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" })

export function shortDate(day: string) {
  return dateLabel.format(trainingDate(day))
}

export function historySelection(params: URLSearchParams): { sport: HistorySport } {
  const sport = types.find(value => value === params.get("sport")) ?? "all"
  return { sport }
}

export function historyUrl(sport: HistorySport) {
  return "/workout?tab=history" + (sport === "all" ? "" : `&sport=${sport}`)
}

export function activityHref(type: string, id: number) {
  if (type === "lift") return `/lifts/${id}`
  return `/workouts/${type}/${id}`
}

function parts(...descriptions: (string | false | null | undefined)[]) {
  return descriptions.filter(Boolean).join(" · ")
}

export function historyItems(lifts: LiftSession[], runs: Run[], activities: TrainingActivity[]): HistoryItem[] {
  const items: HistoryItem[] = [
    ...lifts.map(lift => ({
      ...lift, kind: "lift" as const, sport: "strength" as const, name: lift.name?.trim() || "Strength",
      summary: parts(`${lift.setCount} ${lift.setCount === 1 ? "set" : "sets"}`, formatTonnage(lift.totalTonnage),
        lift.durationSeconds != null && formatWorkoutDuration(lift.durationSeconds)),
      details: parts(`${lift.exerciseCount} ${lift.exerciseCount === 1 ? "exercise" : "exercises"}`, lift.exerciseNames.join(", ")),
    })),
    ...runs.map(run => ({
      ...run, kind: "run" as const, sport: "run" as const, name: /\brun$/i.test(run.type) ? run.type : `${run.type} run`,
      summary: parts(`${run.distanceMiles} mi`, formatWorkoutDuration(run.durationSeconds),
        run.paceMinsPerMile != null && formatPace(run.paceMinsPerMile)),
      details: parts(run.treadmill && "Treadmill", run.treadmill && run.inclinePercent != null && `${run.inclinePercent}% incline`,
        run.rpe != null && `RPE ${run.rpe}/10`, run.avgHr != null && `${run.avgHr} bpm avg`,
        run.maxHr != null && `${run.maxHr} bpm max`, run.elevationGainFeet != null && `${run.elevationGainFeet} ft gain`),
    })),
    ...activities.map(activity => ({
      ...activity, kind: "activity" as const, sport: activity.activityType,
      name: activityLabel(activity.activityType, activity),
      summary: parts(activity.activityType === "track" && trackSummary(activity.results ?? [], 2),
        ...(activity.activityType === "stairmaster" ? stairStats(activity) : []),
        activity.distanceMiles != null && formatActivityDistance(activity.distanceMiles, activity.activityType,
          activity.activityDetail, undefined, activity.distanceUnit),
        activity.carriedWeightLbs != null && `${activity.carriedWeightLbs} lb`,
        !!(activity.durationSeconds || activity.durationMinutes) && formatWorkoutDuration(activity.durationSeconds ?? activity.durationMinutes * 60),
        activity.rpe != null && `RPE ${activity.rpe}/10`),
      details: "",
    })),
  ]
  return items.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
}

export function matchesHistory(item: HistoryItem, sport: HistorySport, search: string, detail?: ActivityDetail | null) {
  if (sport !== "all" && item.sport !== sport) return false
  if (detail && item.activityDetail !== detail) return false
  if (!search.trim()) return true
  const alias = item.sport === "strength" ? "lifts lifting" : item.sport === "run" ? "runs running" : ""
  const query = search.trim().toLowerCase()
  // Searching for "ruck" should not match every walk via the Hike/Ruck label.
  const category = item.sport === "hiking" && !query.includes("/") ? "" : sportNames[item.sport]
  const events = item.results?.length ? trackSummary(item.results) : ""
  return [item.name, item.sport, item.activityDetail, category, alias, item.summary, item.details, events, item.notes, item.date, shortDate(item.date)]
    .join(" ").toLowerCase().includes(query)
}

export function legacyWorkout(params: URLSearchParams) {
  if (params.get("tab") !== "history") return
  const kind = kinds.find(key => params.has(key))
  if (kind && /^\d+$/.test(params.get(kind)!)) return activityHref(kind, Number(params.get(kind)))
  return undefined
}
