import type { CalendarActivity, CalendarLift, CalendarRun } from "@workspace/api-client-react"
import type { PlanSession } from "@workspace/planning"

export const CATEGORIES = [
  { key: "run", label: "Run", color: "#3b82f6" },
  { key: "competition", label: "Race/Competition", color: "#ef4444" },
  { key: "lift", label: "Lift", color: "#f97316" },
  { key: "swimming", label: "Swim", color: "#06b6d4" },
  { key: "cycling", label: "Bike", color: "#84cc16" },
  { key: "elliptical", label: "Elliptical", color: "#a78bfa" },
  { key: "stairmaster", label: "StairMaster", color: "#eab308" },
  { key: "sauna", label: "Sauna", color: "#ec4899" },
] as const

const unknown = { key: "unknown", label: "Activity", color: "#64748b" } as const
type CategoryKey = typeof CATEGORIES[number]["key"] | "unknown"

export function categoryDetails(key: CategoryKey) {
  return CATEGORIES.find(category => category.key === key) ?? unknown
}

// Keep the underlying sport in event titles even for competitions.
export function activityCategory(activityType: string) {
  const sport = CATEGORIES.find(category => category.key === activityType)
  return sport && sport.key !== "run" && sport.key !== "lift" && sport.key !== "competition"
    ? sport : { ...unknown, label: activityType }
}

export function categoryFor(entry: CalendarRun | CalendarLift | CalendarActivity | PlanSession): CategoryKey {
  if ("type" in entry) return entry.type === "Race" ? "competition" : "run"
  if (entry.competition) return "competition"
  if ("sport" in entry) return entry.sport === "strength" ? "lift" : entry.sport
  return "activityType" in entry ? activityCategory(entry.activityType).key : "lift"
}
