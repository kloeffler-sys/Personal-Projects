import type { CalendarActivity, CalendarLift, CalendarMonthDays, CalendarRun, RaceEvent } from "@workspace/api-client-react"
import { activityLabel, timedActivityNames, type PlanSession, type ScheduledWorkout } from "@workspace/planning"

export const CATEGORIES = [
  { key: "lift", label: "Lift", color: "#9B7BD4" },
  { key: "run", label: "Run", color: "#4FA3A5" },
  { key: "competition", label: "Race/Competition", color: "#D9534F" },
  { key: "track", label: timedActivityNames.track, color: "#8F6A8A" },
  { key: "cycling", label: timedActivityNames.cycling, color: "#A8B060" },
  { key: "swimming", label: timedActivityNames.swimming, color: "#5AB4E5" },
  { key: "rowing", label: timedActivityNames.rowing, color: "#397EAC" },
  { key: "skiing", label: timedActivityNames.skiing, color: "#858DAD" },
  { key: "hiking", label: timedActivityNames.hiking, color: "#7B9B4B" },
  { key: "elliptical", label: timedActivityNames.elliptical, color: "#D08BC4" },
  { key: "stairmaster", label: timedActivityNames.stairmaster, color: "#B98A6A" },
  { key: "conditioning", label: timedActivityNames.conditioning, color: "#AF6B5A" },
  { key: "sports", label: timedActivityNames.sports, color: "#C257A8" },
  { key: "mobility", label: timedActivityNames.mobility, color: "#EAA29A" },
  { key: "sauna", label: timedActivityNames.sauna, color: "#E07B8A" },
] as const

const unknown = { key: "unknown", label: "Activity", color: "#7A7A7A" } as const
type CategoryKey = typeof CATEGORIES[number]["key"] | "unknown"

export function categoryDetails(key: CategoryKey) {
  return CATEGORIES.find(category => category.key === key) ?? unknown
}

// Preserve the original swatches on graphite and darken them on light
// surfaces. Small chip text needs more contrast than chart bars and icons.
export function categoryColor(key: CategoryKey) {
  const { color } = categoryDetails(key)
  return `light-dark(color-mix(in srgb, ${color} 75%, black), ${color})`
}

export function categoryStyle(key: CategoryKey) {
  const { color } = categoryDetails(key)
  return {
    color: `light-dark(color-mix(in srgb, ${color} 55%, black), color-mix(in srgb, ${color} 65%, white))`,
    backgroundColor: `color-mix(in srgb, ${color} 10%, transparent)`,
  }
}

export function eventColors(key: CategoryKey) {
  const { color } = categoryDetails(key)
  return {
    textColor: "light-dark(white, black)",
    backgroundColor: `light-dark(color-mix(in srgb, ${color} 65%, black), ${color})`,
  }
}

function sportCategory(sport: PlanSession["sport"]) {
  return sport === "strength" ? "lift" : sport
}

export function sportColor(sport: PlanSession["sport"]) {
  return categoryColor(sportCategory(sport))
}

export function sportStyle(sport: PlanSession["sport"]) {
  return categoryStyle(sportCategory(sport))
}

// Keep the underlying sport in event titles even for competitions.
export function activityCategory(activityType: string) {
  const sport = CATEGORIES.find(category => category.key === activityType)
  return sport && sport.key !== "run" && sport.key !== "lift" && sport.key !== "competition"
    ? sport : { ...unknown, label: activityType }
}

export function calendarActivityLabel(entry: CalendarActivity) {
  return activityCategory(entry.activityType).key === "unknown" ? entry.activityType : activityLabel(entry.activityType, entry)
}

export function categoryFor(entry: CalendarRun | CalendarLift | CalendarActivity | PlanSession): CategoryKey {
  if ("type" in entry) return entry.type === "Race" ? "competition" : "run"
  if (entry.competition) return "competition"
  if ("sport" in entry) return sportCategory(entry.sport)
  return "activityType" in entry ? activityCategory(entry.activityType).key : "lift"
}

// Day and month views normally fold a linked result into its scheduled card.
// A competition on an event day keeps its own logged result as a third entry.
export function sameDayResults(sessions: ScheduledWorkout[], races: RaceEvent[]) {
  const raceDays = new Set(races.map(race => race.date))
  return new Set(sessions.flatMap(s => s.workout?.date === s.date && !(s.competition && raceDays.has(s.date))
    ? [s.workout.kind + "-" + s.workout.workoutId] : []))
}

// Events have no sport category of their own. A race on its own adds a flag
// to the legend without implying that a workout has been logged or planned.
export function calendarLegend(days: CalendarMonthDays, planned: PlanSession[], events: readonly RaceEvent[] = []) {
  const present = new Set(planned.map(categoryFor))
  for (const day of Object.values(days)) {
    for (const entry of [...day.runs, ...day.lifts, ...day.activities]) present.add(categoryFor(entry))
  }
  const sports = CATEGORIES.filter(category => present.has(category.key))
  const event = { key: "event", label: "Event", color: categoryDetails("competition").color } as const
  return events.length ? [event, ...sports] : sports
}
