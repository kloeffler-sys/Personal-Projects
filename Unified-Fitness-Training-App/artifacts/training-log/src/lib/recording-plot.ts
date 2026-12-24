import type { RecordingReadings, WorkoutRecording } from "@workspace/devices"
import { formatWorkoutDuration as clock } from "./workout-duration.ts"

export type SportUnits = { sport: string; distanceUnit?: string | null }
export type Metric = "heartRate" | "speed" | "elevation" | "cadence" | "power"
const mile = 1609.344
export function unitsFor({ sport, distanceUnit }: SportUnits) {
  const cycling = sport === "cycling"
  const swim = sport === "swimming"
  const yards = swim && distanceUnit !== "m"
  const meters = swim || sport === "rowing"
  const unit = yards ? "yd" : meters ? "m" : "mi"
  const step = yards ? 0.9144 : meters ? 1 : mile
  const length = swim ? 100 : sport === "rowing" ? 500 : 1
  const rate = cycling ? "mph" : "/" + (length > 1 ? length + " " : "") + unit
  return {
    cycling, unit, rate, step,
    cadence: cycling ? "rpm" : "spm",
    distance: (m: number) => Number((m / step).toFixed(meters ? 0 : 2)).toLocaleString("en-US"),
    speed: (mps: number) => mps <= 0 ? "—" : cycling ? (mps * 3600 / mile).toFixed(1) : clock(Math.round(step * length / mps)),
  }
}

// Interpolate missing distances between known points for positioning only.
// Cadence and other sensor data are never imputed.
export function distanceAxis({ distance, time }: RecordingReadings) {
  const axis: number[] = []
  let prior = -1
  for (let i = 0; i < distance.length; i++) {
    const m = distance[i]
    if (m == null) continue
    const start = axis[prior] ?? 0
    const end = Math.max(m, start)
    const before = time[prior] ?? 0
    for (let j = prior + 1; j < i; j++) axis[j] = start + (end - start) * (time[j] - before) / (time[i] - before || 1)
    axis[i] = end
    prior = i
  }
  while (axis.length < time.length) axis.push(axis[prior] ?? 0)
  return axis
}

export function cursorAt(axis: number[], fraction: number) {
  const x = fraction * axis[axis.length - 1]
  let lo = 0, hi = axis.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (axis[mid] < x) lo = mid + 1
    else hi = mid
  }
  return lo > 0 && x - axis[lo - 1] < axis[lo] - x ? lo - 1 : lo
}

function smoothSpeed({ time, speed, breaks }: RecordingReadings) {
  const cut = new Set(breaks)
  return speed.map((v, i) => {
    if (v == null || v <= 0) return null
    let sum = v, n = 1
    for (const direction of [-1, 1]) {
      for (let j = i + direction; j >= 0 && j < time.length && Math.abs(time[j] - time[i]) <= 7.5; j += direction) {
        const s = speed[j]
        if (s == null || s <= 0 || cut.has(direction === 1 ? j : j + 1)) break
        sum += s
        n++
      }
    }
    return sum / n
  })
}

export function plotSeries(recording: WorkoutRecording, key: Metric, sport: SportUnits) {
  const { readings: r, stats } = recording
  const units = unitsFor(sport)
  const pace = key === "speed" && !units.cycling
  // Higher on the chart always means faster. Negative seconds make the pace
  // axis linear without forcing a shared scale for speed and pace.
  const convert = (v: number) => pace ? -1 / v : key === "elevation" ? v / 0.3048 : v
  const format = (n: number) => key === "speed" ? units.speed(pace ? -1 / n : n) : Math.round(n).toString()
  const raw = key === "speed" ? smoothSpeed(r) : r[key]
  const data = raw.map(v => v == null ? null : convert(v))
  const sorted = data.filter((v): v is number => v != null).sort((a,b) => a - b)
  if (!sorted.length) return
  const quantile = (p: number) => sorted[Math.floor(p * (sorted.length - 1))]
  // Exclude the slow tail when a walk down to a stop is long enough
  // to shift the fifth percentile. Keep slow values on the lower edge.
  const middle = quantile(0.5)
  const fast = quantile(0.95), slow = Math.max(quantile(0.05), middle - Math.abs(middle) * 0.55)
  const span = Math.max(fast - slow, Math.abs(middle) * 0.18)
  const bottom = key === "speed" ? Math.max(sorted[0], slow - span) : sorted[0]
  const top = key === "speed" ? Math.min(sorted[sorted.length - 1], fast + span) : sorted[sorted.length - 1]
  const pad = Math.max((top - bottom) * 0.1, key === "speed" ? Math.abs(top) * 0.04 : 2)
  const min = key === "speed" && !pace ? Math.max(0, bottom - pad) : bottom - pad
  const max = pace ? Math.min(top / 2, top + pad) : top + pad
  const avg = key === "heartRate" ? stats.averageHeartRate : key === "cadence" ? stats.averageCadence
    : key === "power" ? stats.averagePower : key === "speed" && stats.distanceMeters && stats.durationSeconds
      ? stats.distanceMeters / stats.durationSeconds : undefined
  const mean = avg ?? raw.reduce<number>((total, n) => total + (n ?? 0), 0) / sorted.length
  const average = convert(mean)
  const [title, unit] = {
    heartRate: ["Heart rate", "bpm"], speed: [units.cycling ? "Speed" : "Pace", units.rate],
    elevation: ["Elevation", "ft"], cadence: ["Cadence", units.cadence], power: ["Power", "W"],
  }[key]
  return { key, title, unit, data, min, max, average, format, low: format(sorted[0]), high: format(sorted.at(-1)!) }
}

export type Series = NonNullable<ReturnType<typeof plotSeries>>
export const heightAt = (line: Series, v: number) => 100 * Math.max(0, Math.min(1, (line.max - v) / (line.max - line.min)))
export const positionAt = (axis: number[], i: number) => 100 * axis[i] / (axis.at(-1) || 1)
export function plotPath(line: Series, r: RecordingReadings, axis: number[]) {
  const breaks = new Set(r.breaks)
  let last = -1, path = ""
  for (let i = 0; i < axis.length; i++) {
    if (breaks.has(i)) last = -1
    const v = line.data[i]
    if (v == null) {
      if (line.key === "speed" && r.speed[i] === 0) last = -1
      continue
    }
    const gap = last < 0 || (i > last + 1 && r.time[i] - r.time[last] > 30)
    path += (gap ? "M" : "L") + (positionAt(axis,i)*10).toFixed(2) + " " + (heightAt(line,v)*2).toFixed(2)
    last = i
  }
  return path
}
