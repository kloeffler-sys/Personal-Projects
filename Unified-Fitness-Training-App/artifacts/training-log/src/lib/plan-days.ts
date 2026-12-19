import { addDays, allowsDistance, sessionFields, type PlanSession } from "@workspace/planning"
import { plannedTargets } from "./plan-links.ts"
import { sportNames, type Sport } from "../workout/model.ts"

type WindowDates = { from: string; to: string }

export function plannedDetails(session: Pick<PlanSession, "sport" | "runType" | "treadmill" | "inclinePercent" | "distanceMiles" | "durationMinutes">, includeTargets = true) {
  const { sport, runType, treadmill, inclinePercent } = session
  return [sportNames[sport], sport === "run" && runType,
    sport === "run" && treadmill && (inclinePercent == null ? "Treadmill" : "Treadmill " + inclinePercent + "%"),
    includeTargets && plannedTargets(session)].filter(Boolean).join(" · ")
}

export function selectedDay({ from, to }: WindowDates, date?: string) {
  return date && date >= from && date <= to ? date : from
}

// Date-only arithmetic keeps weekday columns aligned across DST changes.
export function scheduleCells({ from, to }: WindowDates) {
  if (from > to) return []
  const leading = (new Date(from).getUTCDay() + 6) % 7
  const cells: (string | null)[] = Array(leading).fill(null)
  const length = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1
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

export function duplicateSession(sessions: PlanSession[], id: string, newId: string, destination?: string) {
  const index = sessions.findIndex(session => session.id === id)
  if (index === -1) return sessions
  const source = sessions[index]!
  // Copy only editable fields, even if the caller passed a linked workout.
  // Unfinished fields can be corrected on either copy before the plan is saved.
  const fields = Object.entries(source).filter(([key]) => Object.hasOwn(sessionFields.shape, key))
  const copy = { ...Object.fromEntries(fields), id: newId, date: destination ?? source.date } as PlanSession
  return [...sessions.slice(0, index + 1), copy, ...sessions.slice(index + 1)]
}

function runTitle(type: NonNullable<PlanSession["runType"]>) {
  return type === "Long Run" ? "Long run" : type + " run"
}

function defaultTitle(session: PlanSession) {
  return session.title === sportNames[session.sport] ||
    (session.sport === "run" && session.runType && session.title === runTitle(session.runType))
}

export function changeRunType(session: PlanSession, runType: NonNullable<PlanSession["runType"]>, nameEdited = false) {
  const title = !nameEdited && defaultTitle(session) ? runTitle(runType) : session.title
  return { ...session, runType, title }
}

export function changeSessionSport(session: PlanSession, sport: Sport, nameEdited = false) {
  const title = !nameEdited && defaultTitle(session) ? sportNames[sport] : session.title
  const next = { ...session, sport, title }
  if (sport === "run") next.runType ??= "Easy"
  else {
    delete next.runType
    delete next.treadmill
    delete next.inclinePercent
  }
  if (!allowsDistance(sport)) delete next.distanceMiles
  return next
}

export function sessionErrors(session: PlanSession) {
  return {
    title: sessionFields.shape.title.safeParse(session.title).success ? "" : "Enter a session name of 1–150 characters.",
    durationMinutes: sessionFields.shape.durationMinutes.safeParse(session.durationMinutes).success
      ? "" : "Use 1–1,440 whole minutes or leave blank.",
    distanceMiles: sessionFields.shape.distanceMiles.safeParse(session.distanceMiles).success
      ? "" : "Enter 0.01–999.99 miles with up to two decimal places.",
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
