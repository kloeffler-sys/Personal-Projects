import { addDays, sessionSchema, type PlanSession } from "@workspace/planning"
import { sportNames, type Sport } from "../workout/model.ts"

type WindowDates = { from: string; to: string }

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
  const next = { id, date, sport, title: sportNames[sport] }
  // Preserve every existing object, including immutable sessions outside the window.
  return [...sessions, next]
}

export function changeSessionSport(session: PlanSession, sport: Sport) {
  const title = session.title === sportNames[session.sport] ? sportNames[sport] : session.title
  return { ...session, sport, title }
}

export function sessionErrors(session: PlanSession) {
  return {
    title: sessionSchema.shape.title.safeParse(session.title).success ? "" : "Enter a session name of 1–150 characters.",
    durationMinutes: sessionSchema.shape.durationMinutes.safeParse(session.durationMinutes).success
      ? "" : "Use 1–1,440 whole minutes or leave blank.",
  }
}

export function firstInvalidSession(sessions: PlanSession[]) {
  for (const session of sessions) {
    const errors = sessionErrors(session)
    if (errors.title) return { session, field: "title" as const }
    if (errors.durationMinutes) return { session, field: "durationMinutes" as const }
  }
  return undefined
}
