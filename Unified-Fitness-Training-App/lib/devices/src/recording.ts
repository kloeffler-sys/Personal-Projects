import { prepareDetection, withAnalysis } from "./detection.ts"
import { metersPerMile, type DeviceSport } from "./sessions.ts"

// Metric units throughout. Times are seconds, distances and elevations meters,
// speed m/s, averagePace seconds/km and time zero is the session's start.
export type RecordingStats = {
  durationSeconds?: number
  averageHeartRate?: number
  maxHeartRate?: number
  movingSeconds?: number
  elapsedSeconds?: number
  elevationGain?: number
  elevationLoss?: number
  averageCadence?: number
  averagePower?: number
  maxPower?: number
  calories?: number
  distanceMeters?: number
}

export const lapIntensities = ['active','interval','rest','recovery','warmup','cooldown','other'] as const
export type RecordingLap = {
  intensity?: typeof lapIntensities[number]
  start: number
  duration: number
  distance?: number
  averageHeartRate?: number
  maxHeartRate?: number
  averageCadence?: number
  averagePace?: number
}

export type RecordingReadings = {
  time: number[]
  distance: (number | null)[]
  heartRate: (number | null)[]
  speed: (number | null)[]
  cadence: (number | null)[]
  elevation: (number | null)[]
  power: (number | null)[]
  // Indices where a new segment begins, e.g. [4] means no line from 3 to 4.
  breaks: number[]
}

export type WorkoutRecording = {
  version: 1
  stats: RecordingStats
  laps: RecordingLap[]
  splitType: "laps" | "splits"
  readings: RecordingReadings
}

export type Sample = {
  time: number; distance?: number; heartRate?: number; speed?: number
  cadence?: number; elevation?: number; power?: number; breakBefore?: boolean
}
export type Pause = { start: number; end: number }
type Input = {
  sport: DeviceSport | null; treadmill?: boolean; samples: Sample[]; pauses?: Pause[]
  stats: RecordingStats; laps: RecordingLap[]
}

const maxSeconds = 31 * 86400
const maxDistance = 100000 * metersPerMile
const maxRows = 2000
const round = (n: number) => Math.round(n * 1000) / 1000
function within(n: number | undefined, max: number, min = 0) {
  return n != null && n >= min && n <= max ? round(n) : undefined
}
const bpm = (n?: number) => within(n, 250, 25)

// Only carry the named numeric fields into storage. Neither the original
// message nor any developer, route, location or file metadata is retained.
function clean(samples: Sample[], pauses: Pause[]) {
  const points: Sample[] = []
  let pause = 0, lastDistance = 0
  for (const raw of samples) {
    const time = within(raw.time, maxSeconds)
    const prev = points.at(-1)
    if (time == null || (prev && time <= prev.time)) continue
    let gap = !!raw.breakBefore || !!prev && time - prev.time > 30
    while (pause < pauses.length && pauses[pause].end <= time) {
      gap = true
      pause++
    }
    if (pause < pauses.length && time > pauses[pause].start) continue
    const distance = within(raw.distance, maxDistance, lastDistance)
    lastDistance = distance ?? lastDistance
    let speed = within(raw.speed, 200)
    if (speed == null && distance != null && prev?.distance != null && !gap) {
      speed = within((distance - prev.distance) / (time - prev.time), 200)
    }
    points.push({
      time, distance, speed, heartRate: bpm(raw.heartRate), breakBefore: !!prev && gap,
      cadence: within(raw.cadence, 600), elevation: within(raw.elevation, 20000, -1000), power: within(raw.power, 10000),
    })
  }
  return points
}

type Metric = "heartRate" | "power" | "speed" | "cadence" | "distance" | "elevation"

// Time weighting avoids giving an unevenly sampled interval extra influence.
function measurements(points: Sample[], key: Metric) {
  let total = 0, count = 0, weighted = 0, seconds = 0, max: number | undefined
  for (let i = 0; i < points.length; i++) {
    const value = points[i][key]
    if (value == null) continue
    total += value
    count++
    max = Math.max(max ?? value, value)
    const prev = points[i - 1]
    if (!points[i].breakBefore && prev?.[key] != null) {
      const dt = points[i].time - prev.time
      seconds += dt
      weighted += (prev[key] + value) / 2 * dt
    }
  }
  return { max, avg: count ? round(seconds ? weighted / seconds : total / count) : undefined }
}

function summarize(raw: RecordingStats, points: Sample[], pauses: Pause[]): RecordingStats {
  const hr = measurements(points, "heartRate")
  const power = measurements(points, "power")
  let moving = 0, coverage = 0, gain = 0, loss = 0, elevation = false
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]
    if (b.breakBefore) continue
    if (b.speed != null) {
      coverage += b.time - a.time
      if (b.speed > 0) moving += b.time - a.time
    }
    if (a.elevation != null && b.elevation != null) {
      elevation = true
      gain += Math.max(0, b.elevation - a.elevation)
      loss += Math.max(0, a.elevation - b.elevation)
    }
  }
  const elapsed = within(raw.elapsedSeconds, maxSeconds) || Math.max(points.at(-1)?.time ?? 0,
    within(raw.durationSeconds, maxSeconds) ?? 0)
  const paused = pauses.reduce((sum, p) => sum + Math.max(0, Math.min(p.end, elapsed) - p.start), 0)
  const active = within(raw.durationSeconds, maxSeconds) || within(elapsed - paused, maxSeconds)
  return {
    durationSeconds: active, elapsedSeconds: elapsed, distanceMeters: within(raw.distanceMeters, maxDistance)
      ?? measurements(points, "distance").max,
    movingSeconds: within(raw.movingSeconds, maxSeconds) ??
      (coverage > 0 && active && Math.abs(active - coverage) <= 1 ? round(moving) : undefined),
    averageHeartRate: bpm(raw.averageHeartRate) ?? hr.avg, maxHeartRate: bpm(raw.maxHeartRate) ?? hr.max,
    elevationGain: within(raw.elevationGain, 1e7) ?? (elevation ? within(gain, 1e7) : undefined),
    elevationLoss: within(raw.elevationLoss, 1e7) ?? (elevation ? within(loss, 1e7) : undefined),
    averageCadence: within(raw.averageCadence, 600) ?? measurements(points, "cadence").avg,
    averagePower: within(raw.averagePower, 10000) ?? power.avg, maxPower: within(raw.maxPower, 10000) ?? power.max,
    calories: within(raw.calories, 1e7),
  }
}

// Interpolate each crossing between the two surrounding distance samples.
// A summary alone cannot tell us when the athlete reached an intermediate mile.
function splits(points: Sample[], stats: RecordingStats, step: number) {
  const total = stats.distanceMeters, elapsed = stats.elapsedSeconds
  if (!total || !elapsed || total > step * maxRows) return []
  const rows: RecordingLap[] = []
  let start = 0, prevTime = 0, prevDistance = 0
  for (const point of points) {
    const distance = point.distance
    if (distance == null || distance <= prevDistance) continue
    let mark = (rows.length + 1) * step
    while (mark <= distance && mark < total - 0.01) {
      const time = round(prevTime + (point.time - prevTime) * (mark - prevDistance) / (distance - prevDistance))
      if (time <= start || time >= elapsed) return []
      rows.push({ start, duration: round(time - start), distance: step })
      start = time
      mark += step
    }
    prevTime = point.time
    prevDistance = distance
  }
  const remaining = total - step * rows.length
  if (remaining > step + 0.01) return []
  rows.push({ start, duration: round(elapsed - start), distance: round(remaining) })
  return rows
}

function addLapStats(rows: RecordingLap[], points: Sample[]): RecordingLap[] {
  const laps: RecordingLap[] = []
  let cursor = 0
  for (const row of rows) {
    const start = within(row.start, maxSeconds), duration = within(row.duration, maxSeconds)
    if (start == null || !duration || start <= (laps.at(-1)?.start ?? -1)) continue
    while (cursor < points.length && points[cursor].time < start) cursor++
    const first = cursor
    while (cursor < points.length && points[cursor].time < start + duration) cursor++
    const last = cursor === points.length - 1 && points[cursor].time === start + duration ? cursor + 1 : cursor
    const samples = points.slice(first, last)
    const hr = measurements(samples, "heartRate")
    const distance = within(row.distance, maxDistance)
    laps.push({
      start, duration, distance, ...(row.intensity && { intensity: row.intensity }),
      averagePace: within(row.averagePace, maxSeconds) ?? (distance ? within(duration * 1000 / distance, maxSeconds) : undefined),
      averageHeartRate: bpm(row.averageHeartRate) ?? hr.avg, maxHeartRate: bpm(row.maxHeartRate) ?? hr.max,
      averageCadence: within(row.averageCadence, 600) ?? measurements(samples, "cadence").avg,
    })
    if (laps.length === maxRows) break
  }
  return laps
}

// Reserve boundaries for gaps and singleton buckets for the extrema. Divide
// the remaining budget across elapsed time, not record count. This preserves
// an isolated spike even in a densely sampled part of a long workout.
function bucketStarts(points: Sample[]) {
  if (points.length <= maxRows) return { starts: points.map((_, i) => i), isolated: false }
  const last = points.length - 1
  let low = 0, high = 0
  const gaps: number[] = []
  for (let i = 0; i <= last; i++) {
    if (points[i].breakBefore) gaps.push(i)
    if ((points[i].heartRate ?? Infinity) < (points[low].heartRate ?? Infinity)) low = i
    if ((points[i].heartRate ?? 0) > (points[high].heartRate ?? 0)) high = i
  }
  const cuts = new Set([0, 1, last, low, high, Math.min(last, low + 1), Math.min(last, high + 1)])
  for (const gap of gaps) cuts.add(gap)
  if (cuts.size > maxRows) {
    // More disconnected fragments than pixels. Keep the extrema and sample
    // only isolated points, never averaging across one of the omitted gaps.
    const subset = new Set([0, last, low, high])
    const count = maxRows - subset.size
    for (let i = 0; i < count; i++) subset.add(gaps[Math.floor(i * gaps.length / count)])
    return { starts: [...subset].sort((a, b) => a - b), isolated: true }
  }
  const missing = gaps.reduce((sum, i) => sum + points[i].time - points[i - 1].time, 0)
  const width = (points[last].time - points[0].time - missing) / (maxRows - cuts.size + 1)
  let elapsed = 0, threshold = width
  for (let i = 1; i < last && cuts.size < maxRows; i++) {
    if (points[i].breakBefore) continue
    elapsed += points[i].time - points[i - 1].time
    if (elapsed < threshold || cuts.has(i)) continue
    cuts.add(i)
    threshold += width
  }
  return { starts: [...cuts].sort((a, b) => a - b), isolated: false }
}

function compact(points: Sample[]): RecordingReadings {
  const readings: RecordingReadings = {
    time: [], distance: [], heartRate: [], speed: [], cadence: [], elevation: [], power: [], breaks: [],
  }
  const { starts, isolated } = bucketStarts(points)
  for (const [i, start] of starts.entries()) {
    const end = isolated ? start + 1 : starts[i + 1] ?? points.length
    if (i && (isolated || points[start].breakBefore)) readings.breaks.push(i)
    function mean(key: Metric | "time") {
      let sum = 0, count = 0
      for (let j = start; j < end; j++) {
        const value = points[j][key]
        if (value != null) { sum += value; count++ }
      }
      return count ? round(sum / count) : null
    }
    readings.time.push(mean("time")!)
    for (const key of ["distance", "heartRate", "speed", "cadence", "elevation", "power"] as const) {
      readings[key].push(mean(key))
    }
  }
  return readings
}

export function normalizeRecording({ sport, treadmill = false, samples, pauses = [], stats: raw, laps }: Input): WorkoutRecording | null {
  const points = clean(samples, pauses)
  if (!points.length && !laps.length) return null
  const stats = summarize(raw, points, pauses)
  const step = sport === "rowing" ? 500 : sport === "cycling" ? 5 * metersPerMile :
    sport === "run" || sport === "hiking" ? metersPerMile : 0
  const generated = laps.length <= 1 && step ? splits(points, stats, step) : []
  let analyze
  if (sport === "run" || sport === "rowing" || sport === "cycling") {
    try { analyze = prepareDetection(points, laps, sport, treadmill, stats.durationSeconds, stats.distanceMeters) }
    catch { /* Optional analysis must never prevent saving an activity. */ }
  }
  return withAnalysis({
    version: 1, stats, splitType: generated.length ? "splits" : "laps",
    laps: addLapStats(generated.length ? generated : laps, points), readings: compact(points),
  }, analyze)
}
