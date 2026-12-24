import type { TrainingProfile } from "@workspace/api-client-react"
import type { PrebuiltTemplate } from "./plans.ts"

type Preferences = Pick<TrainingProfile, "primarySport" | "focusAreas">

export function templateScore(template: PrebuiltTemplate, profile?: Preferences) {
  const preferred = profile?.primarySport
  const match = preferred === "running" ? template.focusAreas.includes("Endurance")
    : preferred === "strength" ? template.focusAreas.includes("Strength") : preferred === "hybrid" && template.key === "hybrid-athlete"
  return (match ? 3 : 0) + (profile?.focusAreas ?? []).filter(f => template.focusAreas.includes(f)).length * 2
}

export function rankedTemplates(templates: PrebuiltTemplate[], profile?: Preferences) {
  return [...templates].sort((a, b) => templateScore(b, profile) - templateScore(a, profile) || a.name.localeCompare(b.name))
}

export function builderTemplate(templates: PrebuiltTemplate[], params: URLSearchParams) {
  if (params.get("new") !== "1" || params.has("from") || params.has("event") || params.has("edit")) return
  return templates.find(template => template.key === params.get("template"))
}
