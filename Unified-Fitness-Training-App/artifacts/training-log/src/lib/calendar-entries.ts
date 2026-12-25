import type {
  CalendarActivity, CalendarLift, CalendarMonthDays, CalendarRun, RaceEvent,
} from "@workspace/api-client-react"
import { compareSessions, countdown, coversDate, detailOptions } from "@workspace/planning"
import {
  calendarActivityLabel, categoryDetails, categoryFor, eventColors, sameDayResults,
} from "./calendar-categories.ts"
import { plannedDetails } from "./plan-days.ts"
import { planComparison } from "./plan-links.ts"
import type { TrainingPlan } from "./plans.ts"
import type { TodaySession } from "./today.ts"
import { formatWorkoutDuration } from "./workout-duration.ts"

type CalendarWorkout = CalendarRun | CalendarLift | CalendarActivity

function hasTypes(entry: CalendarActivity) {
  return entry.activityType === "sports" || detailOptions(entry.activityType).length > 0
}

export function workoutTitle(entry: CalendarWorkout) {
  if ("type" in entry) return entry.distanceMiles.toFixed(1) + " mi • " + entry.type
  if ("activityType" in entry) {
    if (entry.activityType === "track") return calendarActivityLabel(entry)
    const duration = entry.durationSeconds != null || hasTypes(entry)
      ? formatWorkoutDuration(entry.durationSeconds ?? entry.durationMinutes * 60) : entry.durationMinutes + "m"
    return calendarActivityLabel(entry) + " · " + duration
  }
  const [first, ...others] = entry.exerciseNames
  return entry.name?.trim() || (first ? first + (others.length ? " +" + others.length : "") : categoryDetails("lift").label)
}

type EntryDetails =
  | { kind: "event"; remaining: string | null; time: string | null }
  | { kind: "planned"; time?: string; status: TodaySession["status"]; details: string; comparison: string | null }
  | { kind: "run" | "activity" | "lift"; wrapName: boolean }

export type CalendarEntry = {
  id: string
  date: string
  title: string
  backgroundColor: string
  textColor?: string
  borderColor: string
  interactive?: boolean
  extendedProps: EntryDetails & { date: string; category: ReturnType<typeof categoryFor>; order: number }
}

// Both the list and FullCalendar use this order. Number each day's entries
// independently so the same day is identical in either date range.
export function calendarEntries(days: CalendarMonthDays, planned: TodaySession[], events: RaceEvent[], today: string) {
  const entries: CalendarEntry[] = []
  const linked = sameDayResults(planned, events)
  const counts = new Map<string, number>()
  function props(date: string, category: ReturnType<typeof categoryFor>, details: EntryDetails) {
    const order = (counts.get(date) ?? 0) + 1
    counts.set(date, order)
    return { date, category, order, ...details }
  }
  // The API sends events in start-time order, with untimed events last.
  for (const race of events) {
    entries.push({
      id: "event-" + race.id, date: race.date, title: race.name,
      ...eventColors("competition"), borderColor: "transparent", interactive: true,
      extendedProps: props(race.date, "competition", {
        kind: "event", time: race.startTime, remaining: race.result ? "Finished" : countdown(race.date, today),
      }),
    })
  }
  for (const session of [...planned].sort(compareSessions)) {
    entries.push({
      id: "planned-" + session.planId + "-" + session.id, date: session.date, title: session.title,
      backgroundColor: "transparent", borderColor: "transparent", interactive: true,
      extendedProps: props(session.date, categoryFor(session), {
        kind: "planned", time: session.time, status: session.status,
        details: plannedDetails(session, !session.workout),
        comparison: session.workout ? planComparison(session.durationMinutes, session.workout, session.distanceMiles) : null,
      }),
    })
  }
  for (const [date, day] of Object.entries(days)) {
    for (const entry of [...day.runs, ...day.lifts, ...day.activities]) {
      const kind = "type" in entry ? "run" : "activityType" in entry ? "activity" : "lift"
      const id = kind + "-" + entry.id
      if (linked.has(id)) continue
      const category = categoryFor(entry)
      entries.push({
        id, date, title: workoutTitle(entry), ...eventColors(category), borderColor: "transparent",
        extendedProps: props(date, category, {
          kind, wrapName: "activityType" in entry && (entry.activityType === "track" || hasTypes(entry)),
        }),
      })
    }
  }
  return entries
}

export function restDay(plans: readonly TrainingPlan[], date: string) {
  return plans.some(plan => plan.programming.restDays?.includes(date) && coversDate(plan, date))
}
