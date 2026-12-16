import { z } from "zod"

// Calendar arithmetic uses date-only strings. The user's local "today" is
// supplied by the caller so DST transitions never change the number of days.
const day = 86_400_000
export function validDate(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * day).toISOString().slice(0, 10)
}

export function weeksBetween(start: string, target: string) {
  if (!validDate(start) || !validDate(target) || start > target) return 0
  return Math.floor((Date.parse(target) - Date.parse(start)) / (7 * day)) + 1
}

// Include the starting day, through the day before the corresponding date
// next month. For a missing anniversary (e.g. Jan 31), stop at month end.
function lastDayOfWindow(start: string) {
  const date = new Date(start)
  const month = date.getUTCMonth()
  const last = new Date(Date.UTC(date.getUTCFullYear(), month + 2, 0)).getUTCDate()
  date.setUTCMonth(month + 1, Math.min(date.getUTCDate() - 1, last))
  return date.toISOString().slice(0, 10)
}

export const dateSchema = z.string().refine(validDate, "Use a valid calendar date.")
export const sessionSchema = z.object({
  id: z.string().uuid(),
  date: dateSchema,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  sport: z.enum(["run", "strength", "cycling", "swimming", "elliptical", "stairmaster", "sauna"]),
  title: z.string().trim().min(1, "Name each session.").max(150),
  durationMinutes: z.number().int().min(1).max(1440).optional(),
  notes: z.string().max(2000).optional(),
})
export const programmingSchema = z.object({
  interval: z.enum(["day", "weeks", "month"]),
  weeks: z.number().int().min(1).max(4),
  sessions: z.array(sessionSchema),
}).refine(p => new Set(p.sessions.map(s => s.id.toLowerCase())).size === p.sessions.length, "Duplicate session ID.")

export type PlanSession = z.infer<typeof sessionSchema>
export type Programming = z.infer<typeof programmingSchema>
export type Cadence = Pick<Programming, "interval" | "weeks">

export function programmingWindow(start: string, target: string, today: string, cadence: Cadence) {
  const from = start > today ? start : today
  const through = cadence.interval === "month" ? lastDayOfWindow(from)
    : addDays(from, cadence.interval === "day" ? 0 : cadence.weeks * 7 - 1)
  const to = through > target ? target : through
  return { from, to, contains: (date: string) => date >= from && date <= to }
}

export function outlineError(phases: { phaseName: string; weekStart: number; weekEnd: number }[], weeks: number) {
  let next = 1
  for (const phase of phases) {
    if (!phase.phaseName.trim()) return "Name each phase."
    if (phase.weekStart !== next || phase.weekEnd < next || phase.weekEnd > weeks ||
        !Number.isInteger(phase.weekEnd)) return "Give each phase at least one week, without gaps or overlap."
    next = phase.weekEnd + 1
  }
  return next === weeks + 1 ? null : "Include all " + weeks + " weeks in your outline."
}

export function compareSessions(a: PlanSession, b: PlanSession) {
  return (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? ""))
}

// Outcomes come from the relational link, never from user-supplied schedule JSON.
export type WorkoutKind = "run" | "lift" | "activity"
export type PlanTarget = { planId: number; sessionId: string }
export type WorkoutSummary = {
  kind: WorkoutKind; workoutId: number; date: string
  durationSeconds: number | null; distanceMiles?: number | null; tonnage?: number
}
export type SessionOutcome =
  | { status: "planned"; workout: null; skipReason: null }
  | { status: "skipped"; workout: null; skipReason: string | null }
  | { status: "completed"; workout: WorkoutSummary; skipReason: null }
export type ScheduledWorkout = PlanSession & SessionOutcome

export function sportMatches(sport: PlanSession["sport"], kind: WorkoutKind, activityType?: string) {
  if (sport === "strength") return kind === "lift"
  if (sport === "run") return kind === "run"
  return kind === "activity" && sport === activityType
}
