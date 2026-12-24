import { formatTrack, trackEvent, benchmarkLabel, exerciseKey, metricInfo, mileMeters, type Measure } from "@workspace/planning"

export function sameMeasure(a: Measure, b: Measure) {
  return a.sport === b.sport && a.metric === b.metric &&
    (a.activityDetail ?? null) === (b.activityDetail ?? null) && (a.distanceMeters ?? null) === (b.distanceMeters ?? null) &&
    (a.reps ?? null) === (b.reps ?? null) && exerciseKey(a.exerciseName ?? "") === exerciseKey(b.exerciseName ?? "")
}
const num = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 })
export function formatClock(seconds: number) {
  const ticks = Math.round(seconds * 100)
  const h = Math.floor(ticks / 360000)
  const m = Math.floor(ticks / 6000) % 60
  const s = (Math.floor(ticks / 100) % 60).toString().padStart(2, "0")
  const fraction = ticks % 100 ? "." + String(ticks % 100).padStart(2, "0") : ""
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + s + fraction
}
export function naturalUnit(m: Measure) {
  if (m.sport === "swimming" && m.metric === "time" && benchmarkLabel(m).endsWith(" yd")) return "yd"
  return m.sport === "swimming" || m.sport === "rowing" || m.activityDetail === "ski-erg" ? "m" : "mi"
}
export const unitMeters = { mi: mileMeters, km: 1000, yd: 0.9144, m: 1 }

export function clockInputs(seconds?: number | null) {
  return seconds == null ? ["", "", ""] :
    [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Number((seconds % 60).toFixed(2))].map(String)
}

export function formatValue(m: Measure, value: number, targetValue?: number) {
  if (m.sport === "track") return formatTrack(trackEvent(m.activityDetail)!.key,value)
  if (m.metric === "weight" && targetValue === 0) return num(value) + (value === 1 ? " rep" : " reps")
  const {unit} = metricInfo[m.metric]
  if (unit === "sec") return formatClock(value)
  if (m.metric === "distance") {
    const unit = naturalUnit(m)
    const distance = value / unitMeters[unit]
    const minimum = unit === "mi" ? 0.01 : 0.1
    if (distance > 0 && distance < minimum) return "<" + minimum + " " + unit
    return num(Number(distance.toFixed(unit === "mi" ? 2 : 1))) + " " + unit
  }
  return num(value) + " " + unit
}

export function measureTitle(m: Measure) {
  if (m.sport === "track") return benchmarkLabel(m)
  const prefix = m.activityDetail === "ski-erg" ? "SkiErg " : m.activityDetail === "ruck" ? "Ruck " : ""
  if (m.metric === "weight") return m.exerciseName?.trim() || "Strength"
  if (m.metric === "time") return prefix + benchmarkLabel(m)
  if (m.metric === "carried_weight") return metricInfo[m.metric].label
  if (m.sport === "run") return m.metric === "distance" ? "Longest run" : "Longest run by time"
  return prefix + metricInfo[m.metric].label
}

export function goalTitle(goal: Measure & {targetValue: number}) {
  const name = measureTitle(goal)
  if (goal.metric === "weight" && !goal.targetValue) return name + " × " + goal.reps + (goal.reps === 1 ? " rep" : " reps")
  const reps = goal.metric === "weight" && (goal.reps ?? 1) > 1 ? " × " + goal.reps : ""
  const join = metricInfo[goal.metric].direction === "lower" ? " under " : " "
  const formatted = formatValue(goal, goal.targetValue)
  const target = goal.sport === "track" && formatted.endsWith(" s") ? parseFloat(formatted) + " s" : formatted
  return name + join + target + reps
}

export function paceLabel(m: Measure, value: number, poolUnit?: "yd" | "m") {
  if (m.sport === "track" || m.metric !== "time" || !m.distanceMeters || !(value > 0)) return ""
  const speed = m.distanceMeters / value
  if (m.sport === "cycling") return (speed * 3600 / mileMeters).toFixed(1) + " mph"
  const unit = m.sport === "swimming" && poolUnit ? poolUnit : naturalUnit(m)
  const length = m.sport === "swimming" ? 100 : unit === "m" ? 500 : 1
  return formatClock(Math.round(length * unitMeters[unit] / speed)) + " /" + (length === 1 ? "" : length + " ") + unit
}
