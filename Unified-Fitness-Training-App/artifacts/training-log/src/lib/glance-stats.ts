import { formatActivityDistance } from "@workspace/planning"
import type { GlanceTotals } from "./dashboard-activities.ts"
import { glanceStats, statLabels, type DashboardModality, type GlanceStat } from "./dashboard-settings.ts"
import { formatWorkoutDuration } from "./workout-duration.ts"

export function sessionCount(count: number) {
  return count + (count === 1 ? " session" : " sessions")
}

export function chartStats(modality: DashboardModality, total: GlanceTotals) {
  return glanceStats[modality].stats.filter(stat => {
    if (modality === "track" && stat === "seconds") return total.seconds > 0
    if (stat === "steps") return total.recorded.steps > 0
    if (stat === "floors") return total.recorded.floors > 0 || total.recorded.steps === 0
    return true
  })
}

export function hasReading(stat: GlanceStat, total: GlanceTotals) {
  return stat === "seconds" || stat === "volume" || stat === "results" || total.recorded[stat] > 0
}

export function coverageNote(stat: GlanceStat, total: GlanceTotals) {
  if (stat === "seconds" || stat === "volume" || stat === "results") return
  const count = total.recorded[stat]
  if (!count) return "No " + statLabels[stat].toLowerCase() + " logged"
  if (count < total.sessions) return statLabels[stat] + " in " + count + " of " + sessionCount(total.sessions)
  return undefined
}

export function statValue(stat: GlanceStat, total: GlanceTotals, modality: DashboardModality, compact = false) {
  if (!hasReading(stat, total)) return "—"
  const value = total[stat]
  if (stat === "seconds") return formatWorkoutDuration(value)
  const number = value.toLocaleString("en-US", { maximumFractionDigits: stat === "miles" ? 2 : 3 })
  if (stat === "volume") return number + " lbs"
  if (stat === "miles") return formatActivityDistance(value, modality, null, number)
  return compact ? number : number + " " + (value === 1 ? stat.slice(0, -1) : stat)
}

export function summaryText(modality: DashboardModality, total: GlanceTotals) {
  const [main, ...extras] = chartStats(modality, total).filter(stat => hasReading(stat, total))
  const detail = extras.map(stat => statValue(stat, total, modality))
  detail.push(sessionCount(total.sessions))
  return { value: statValue(main, total, modality), detail: detail.join(" · ") }
}
