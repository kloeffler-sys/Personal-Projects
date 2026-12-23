import type { TrainingProfile } from "@workspace/api-client-react"

export type DashboardModality = TrainingProfile["favoriteModalities"][number]

export const defaultCharts: DashboardModality[] = ["running", "strength"]
export const chartLabels: Record<DashboardModality, string> = {
  running: "Running", strength: "Lifting", cycling: "Cycling", swimming: "Swimming",
  elliptical: "Elliptical", stairmaster: "StairMaster", sports: "Sports", sauna: "Sauna",
}

export const statLabels = { miles: "Distance", seconds: "Time", volume: "Volume", floors: "Floors", steps: "Steps" }
export type GlanceStat = keyof typeof statLabels

// Stats are in summary priority order. The chart can start on a different stat.
export const glanceStats: Record<DashboardModality, { stats: GlanceStat[]; bars: GlanceStat }> = {
  running: { stats: ["miles", "seconds"], bars: "miles" },
  strength: { stats: ["volume"], bars: "volume" },
  cycling: { stats: ["miles", "seconds"], bars: "seconds" },
  swimming: { stats: ["miles", "seconds"], bars: "seconds" },
  elliptical: { stats: ["miles", "seconds"], bars: "seconds" },
  stairmaster: { stats: ["floors", "steps", "seconds"], bars: "seconds" },
  sports: { stats: ["seconds"], bars: "seconds" },
  sauna: { stats: ["seconds"], bars: "seconds" },
}

export function statHint(modality: DashboardModality) {
  const { stats } = glanceStats[modality]
  return statLabels[stats[0]] + (stats.length > 1 ? " + time" : "")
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
