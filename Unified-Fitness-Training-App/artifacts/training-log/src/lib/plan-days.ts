import type { RaceEvent } from "@workspace/api-client-react"
import {
  activityLabel, addDays, allowsDistance, dayDifference, mileMeters, sessionFields, sessionLimits, weekOf, type WeekStart,
  type ActivityDetail, type PlanSession, type ScheduledWorkout, type SportsDetails,
} from "@workspace/planning"
import { plannedTargets } from "./plan-links.ts"
import { sportNames, type Sport } from "../workout/model.ts"

type WindowDates = { from: string; to: string }

export function plannedDetails(session: SportsDetails & Pick<PlanSession, "sport" | "activityDetail" | "runType" | "treadmill" | "inclinePercent" | "distanceMiles" | "durationMinutes">, includeTargets = true) {
  const { sport, runType, treadmill, inclinePercent } = session
  return [activityLabel(sport, session), sport === "run" && runType,
    sport === "run" && treadmill && (inclinePercent == null ? "Treadmill" : "Treadmill " + inclinePercent + "%"),
    includeTargets && plannedTargets(session)].filter(Boolean).join(" · ")
}

export function selectedDay({ from, to }: WindowDates, date?: string) {
  return date && date >= from && date <= to ? date : from
}

export function clearOccupiedRestDays(restDays: readonly string[], sessions: readonly PlanSession[]) {
  const occupied = new Set(sessions.map(s => s.date))
  return restDays.filter(day => !occupied.has(day))
}

export function toggleRestDay(restDays: string[], day: string, sessions: readonly PlanSession[]) {
  if (restDays.includes(day)) return restDays.filter(date => date !== day)
  if (sessions.some(s => s.date === day)) return restDays
  return [...restDays, day].sort()
}

export function nextUnscheduledDay({ from, to }: WindowDates, sessions: readonly PlanSession[], day: string,
  restDays: readonly string[] = [], eventDates: Iterable<string> = []): string | undefined {
  if (from > to || day >= to) return undefined
  const scheduled = new Set([...restDays, ...eventDates, ...sessions.map(session => session.date)])
  let date = day < from ? from : addDays(day, 1)
  while (scheduled.has(date)) {
    if (date === to) return undefined
    date = addDays(date, 1)
  }
  return date
}

// Rebuild from the current calendar and window. Events never become draft
// sessions or change rest marks just because a date is now visible.
export function scheduleEvents({ from, to }: WindowDates, events: readonly RaceEvent[]) {
  const byDay = new Map<string, RaceEvent[]>()
  for (const event of events) {
    if (event.date < from || event.date > to) continue
    const entries = byDay.get(event.date) ?? []
    entries.push(event)
    byDay.set(event.date, entries)
  }
  return byDay
}

export function canAddEvent(event: RaceEvent, eventsOnDay: readonly RaceEvent[], sessions: readonly PlanSession[]) {
  return !sessions.some(s => s.date === event.date && s.competition &&
    (eventsOnDay.length === 1 || s.title.trim() === event.name))
}

// Only these fields cross from the private calendar into an ordinary session.
export function eventSession(event: RaceEvent, forGroup: boolean, followerCount = 0) {
  const shared = forGroup || followerCount > 0
  const session: Omit<PlanSession, "id"> = {
    date: event.date, title: event.name, sport: event.sport ?? "sports", competition: true,
  }
  if (!event.sport) {
    session.sportType = "other"
    session.sportName = "Multi-sport"
  }
  if (event.startTime) session.time = event.startTime
  if (!shared && event.goalTimeSeconds) session.durationMinutes = Math.ceil(event.goalTimeSeconds / 60)
  let notice = ""
  if (event.distanceMeters && allowsDistance(session.sport)) {
    const miles = Math.round(event.distanceMeters / mileMeters * 100) / 100
    if (miles > 0) session.distanceMiles = miles
    else notice = "This distance rounds to 0 miles and stays on the event."
  }
  return { session, shared, notice }
}

// The schedule and Copy week preview share the same seven date columns.
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
export function weekHeaders(weekStart: string) {
  const index = new Date(weekStart).getUTCDay()
  return [...weekdays.slice(index), ...weekdays.slice(0, index)]
}

export function scheduleCells({ from, to }: WindowDates, firstDay: WeekStart = 1) {
  if (from > to) return []
  const leading = dayDifference(weekOf(from, firstDay), from)
  const cells: (string | null)[] = Array(leading).fill(null)
  const length = dayDifference(from, to) + 1
  for (let offset = 0; offset < length; offset++) cells.push(addDays(from, offset))
  return cells
}

export function sessionsForDay(sessions: PlanSession[], date: string) {
  return sessions.filter(session => session.date === date)
}

export function addSessionToDay(sessions: PlanSession[], date: string, sport: Sport, id: string) {
  const next: PlanSession = { id, date, sport, title: sportNames[sport] }
  if (sport === "run") next.runType = "Easy"
  // Preserve every existing object, including immutable sessions outside the window.
  return [...sessions, next]
}

function copySession(source: PlanSession, id: string, date = source.date) {
  // Copy only editable fields, even if the caller passed a linked workout.
  // Unfinished fields can be corrected on either copy before the plan is saved.
  const fields = Object.entries(source).filter(([key]) => Object.hasOwn(sessionFields.shape, key))
  return { ...Object.fromEntries(fields), id, date } as PlanSession
}

export function duplicateSession(sessions: PlanSession[], id: string, newId: string, destination?: string) {
  const index = sessions.findIndex(session => session.id === id)
  if (index === -1) return sessions
  const copy = copySession(sessions[index]!, newId, destination)
  return [...sessions.slice(0, index + 1), copy, ...sessions.slice(index + 1)]
}

type DraftSession = PlanSession & Partial<Pick<ScheduledWorkout, "status" | "workout">>

export type CopyWeekOptions = {
  sourceStart: string; weeks: number; mode: "add" | "replace"
  restDays?: string[]
  window: WindowDates; planEnd: string; newId: (source: PlanSession) => string
  saved?: ReadonlyMap<string, ScheduledWorkout>
}

function hasOutcome(session?: DraftSession) {
  return session?.workout != null || (session?.status != null && session.status !== "planned")
}

export function copyWeek(sessions: DraftSession[], {
  sourceStart, weeks, mode, window, planEnd, newId, saved, restDays = [],
}: CopyWeekOptions) {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 4) return { sessions, restDays, copied: 0, skipped: 0 }
  const sourceEnd = addDays(sourceStart, 6)
  const source = sessions.filter(s => s.date >= sourceStart && s.date <= sourceEnd)
  if (!source.length) return { sessions, restDays, copied: 0, skipped: 0 }
  const sourceRest = restDays.filter(date => date >= sourceStart && date <= sourceEnd)
  const marks = new Set(restDays)
  const inRange = (date: string) => date >= window.from && date <= window.to && date <= planEnd
  let kept = sessions
  const copies: PlanSession[] = []
  for (let week = 1; week <= weeks; week++) {
    const offset = week * 7
    const before = copies.length
    for (const session of source) {
      const date = addDays(session.date, offset)
      if (inRange(date)) copies.push(copySession(session, newId(session), date))
    }
    // A partial week can receive marks on open days even if no session fits.
    // Only clear existing plans in weeks receiving at least one session.
    if (mode === "replace" && copies.length > before) {
      const weekStart = addDays(sourceStart, offset)
      const weekEnd = addDays(sourceEnd, offset)
      for (const day of marks) {
        if (day >= weekStart && day <= weekEnd && inRange(day)) marks.delete(day)
      }
      // Builder drafts omit the outcomes that the API returns separately.
      kept = kept.filter(s => s.date < weekStart || s.date > weekEnd || !inRange(s.date) ||
        hasOutcome(s) || hasOutcome(saved?.get(s.id)))
    }
    for (const day of sourceRest) {
      const date = addDays(day, offset)
      if (inRange(date)) marks.add(date)
    }
  }
  const next = [...kept, ...copies]
  return { sessions: next, restDays: clearOccupiedRestDays([...marks].sort(), next),
    copied: copies.length, skipped: source.length * weeks - copies.length }
}

function runTitle(type: NonNullable<PlanSession["runType"]>) {
  return type === "Long Run" ? "Long run" : type + " run"
}

function workoutName(name: string) {
  return name.trim().slice(0, 150) || "Strength"
}

function defaultTitle(session: PlanSession, attachedName?: string) {
  return (session.sport === "strength" && session.templateId != null && attachedName != null &&
      session.title === workoutName(attachedName)) ||
    session.title === sportNames[session.sport] ||
    session.title === activityLabel(session.sport, session) ||
    (session.sport === "run" && session.runType && session.title === runTitle(session.runType))
}

export function changeActivityDetail(session: PlanSession, detail: ActivityDetail | null, nameEdited = false) {
  const next = { ...session }
  if (detail) next.activityDetail = detail
  else delete next.activityDetail
  if (!nameEdited && defaultTitle(session)) next.title = activityLabel(next.sport, next)
  if (!allowsDistance(next.sport, next.activityDetail)) delete next.distanceMiles
  return next
}

export function changeSportsDetails(session: PlanSession, details: SportsDetails, nameEdited = false): PlanSession {
  const title = !nameEdited && defaultTitle(session) ? activityLabel("sports", details) : session.title
  return {
    ...session, title, sportType: details.sportType ?? undefined, sportSession: details.sportSession ?? undefined,
    sportName: details.sportType === "other" ? details.sportName ?? undefined : undefined,
  }
}

export function changeRunType(session: PlanSession, runType: NonNullable<PlanSession["runType"]>, nameEdited = false) {
  const title = !nameEdited && defaultTitle(session) ? runTitle(runType) : session.title
  return { ...session, runType, title }
}

export function chooseWorkout(session: PlanSession, template: { id: number; name: string } | null,
  nameEdited = false, attachedName?: string): PlanSession {
  if (session.sport !== "strength") return session
  const next = { ...session }
  if (!nameEdited && defaultTitle(session, attachedName)) next.title = workoutName(template?.name ?? "")
  if (template) next.templateId = template.id
  else delete next.templateId
  return next
}

export function changeSessionSport(session: PlanSession, sport: Sport, nameEdited = false, attachedName?: string) {
  const title = !nameEdited && defaultTitle(session, attachedName) ? sportNames[sport] : session.title
  const next = { ...session, sport, title }
  if (sport !== "strength") delete next.templateId
  if (sport !== session.sport) delete next.activityDetail
  if (sport === "run") next.runType ??= "Easy"
  else {
    delete next.runType
    delete next.treadmill
    delete next.inclinePercent
  }
  if (!allowsDistance(sport)) delete next.distanceMiles
  if (sport !== "sports") {
    delete next.sportType
    delete next.sportName
    delete next.sportSession
  }
  return next
}

export function sessionErrors(session: PlanSession) {
  const limits = sessionLimits(session.competition)
  return {
    title: sessionFields.shape.title.safeParse(session.title).success ? "" : "Enter a session name of 1–150 characters.",
    durationMinutes: sessionFields.shape.durationMinutes.safeParse(session.durationMinutes).success
      && (session.durationMinutes ?? 0) <= limits.minutes
      ? "" : "Use 1–" + limits.minutes.toLocaleString("en-US") + " whole minutes or leave blank.",
    distanceMiles: sessionFields.shape.distanceMiles.safeParse(session.distanceMiles).success
      && (session.distanceMiles ?? 0) <= limits.miles
      ? "" : "Enter 0.01–" + limits.miles.toLocaleString("en-US") + " miles with up to two decimal places.",
    inclinePercent: sessionFields.shape.inclinePercent.safeParse(session.inclinePercent).success
      ? "" : "Use 0–30% with up to one decimal place.",
  }
}

export function firstInvalidSession(sessions: PlanSession[]) {
  for (const session of sessions) {
    const errors = sessionErrors(session)
    for (const field of ["title", "durationMinutes", "distanceMiles", "inclinePercent"] as const) {
      if (errors[field]) return { session, field }
    }
  }
  return undefined
}
