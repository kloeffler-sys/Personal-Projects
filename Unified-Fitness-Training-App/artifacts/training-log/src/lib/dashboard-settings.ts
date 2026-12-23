import type { TrainingProfile } from "@workspace/api-client-react"

export type DashboardModality = TrainingProfile["favoriteModalities"][number]

export const defaultCharts: DashboardModality[] = ["running", "strength"]
export const chartLabels: Record<DashboardModality, string> = {
  running: "Running", strength: "Lifting", cycling: "Cycling", swimming: "Swimming",
  elliptical: "Elliptical", stairmaster: "StairMaster", sports: "Sports", sauna: "Sauna",
}

export function dashboardCharts(selected?: DashboardModality[]): DashboardModality[] {
  const valid = [...new Set(selected?.filter(key => Object.hasOwn(chartLabels, key)))]
  return valid.length ? valid : [...defaultCharts]
}

export function initials(name?: string | null) {
  const parts = name?.trim().split(/\s+/).filter(Boolean) ?? []
  if (!parts.length) return ""
  return (Array.from(parts[0])[0] + (parts.length > 1 ? Array.from(parts[parts.length - 1])[0] : "")).toUpperCase()
}
