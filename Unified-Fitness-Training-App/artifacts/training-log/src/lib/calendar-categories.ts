import type { CalendarActivity, CalendarLift, CalendarRun } from "@workspace/api-client-react"
import { sportsLabel, type PlanSession } from "@workspace/planning"

export const CATEGORIES = [
  { key: "run", label: "Run", color: "#4FA3A5" },
  { key: "competition", label: "Race/Competition", color: "#D9534F" },
  { key: "lift", label: "Lift", color: "#9B7BD4" },
  { key: "swimming", label: "Swim", color: "#5AB4E5" },
  { key: "cycling", label: "Bike", color: "#A8B060" },
  { key: "elliptical", label: "Elliptical", color: "#D08BC4" },
  { key: "stairmaster", label: "StairMaster", color: "#B98A6A" },
  { key: "sports", label: "Sports", color: "#C257A8" },
  { key: "sauna", label: "Sauna", color: "#E07B8A" },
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
  return entry.activityType === "sports" ? sportsLabel(entry) : activityCategory(entry.activityType).label
}

export function categoryFor(entry: CalendarRun | CalendarLift | CalendarActivity | PlanSession): CategoryKey {
  if ("type" in entry) return entry.type === "Race" ? "competition" : "run"
  if (entry.competition) return "competition"
  if ("sport" in entry) return sportCategory(entry.sport)
  return "activityType" in entry ? activityCategory(entry.activityType).key : "lift"
}
