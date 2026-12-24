import { z } from "zod"
import type { RecordingLap, RecordingReadings, WorkoutRecording, Sample } from "./recording.ts"

export const detectionVersion = 1
const sec = z
  .number()
  .finite()
  .min(0)
  .max(31 * 86400)
const bpm = z.number().finite().min(25).max(250)
const block = z.object({ start: sec, duration: sec.positive() }).strict()
const repeat = block.extend({
  distance: z.number().min(0).max(160934400).optional(),
  averageHeartRate: bpm.optional(),
  maxHeartRate: bpm.optional(),
  recovery: sec.optional(),
})
export const detectionSchema = z
  .object({
    version: z.literal(detectionVersion),
    sport: z.enum(["run", "cycling", "rowing"]),
    maxHeartRate: z.number().int().min(120).max(230).nullable(),
    highestHeld: bpm.optional(),
    pattern: z.enum(["Intervals", "Repeats", "Varied pace", "Tempo", "Easy", "Long Run", "Not clear"]),
    suggestedType: z.enum(["Interval", "Tempo", "Easy", "Long Run"]).nullable(),
    reliable: z.boolean(),
    method: z.enum(["laps", "speed", "heartRate"]).optional(),
    repeats: z.array(repeat).max(2000),
    blocks: z.array(block).max(2000),
    easyPercent: z.number().min(0).max(100).optional(),
    drift: z.object({ percent: z.number().finite(), first: bpm, second: bpm }).strict().optional(),
    reasons: z.array(z.enum(["cadence", "missing", "hills", "noMax", "unclear", "approximate"])).max(6),
  })
  .strict()

export type WorkoutDetection = z.infer<typeof detectionSchema>
export type DetectedRepeat = z.infer<typeof repeat>
type Block = z.infer<typeof block>
type Compute = (maxHeartRate: number | null, previousMiles?: number[], distanceMiles?: number) => WorkoutDetection
const analysis = Symbol("analysis")
export function transientDetection(recording: WorkoutRecording): Compute | undefined {
  return (recording as WorkoutRecording & { [analysis]?: Compute })[analysis]
}
// These limits are product choices, not individual physiological thresholds.
// Background: doi:10.3390/sports14010029 and doi:10.1007/s00421-024-05622-z.
// The variation between athletes is why 80–85% is left unclassified.
export const detectionLimits = {
  maxGap: 30,
  radius: 5,
  missing: 0.2,
  cadenceDelta: 3,
  lockFraction: 0.25,
  hold: 10,
  standing: 0.8,
  levelRatio: 1.15,
  levelDelta: 0.35,
  enter: 0.65,
  exit: 0.35,
  minPiece: 15,
  minRepeats: 3,
  totalWork: 300,
  rise: 8,
  lag: 25,
  fraction: 2 / 3,
  similarMin: 0.6,
  similarMax: 1.67,
  warmup: 300,
  heartDelta: 14,
  heartPiece: 25,
  heartRepeats: 4,
  hard: 0.85,
  tempoTop: 0.94,
  tempoGap: 60,
  tempoMin: 600,
  tempoTotal: 900,
  tempoSteady: 0.85,
  easy: 0.8,
  easyFraction: 0.8,
  longTime: 3600,
  longRatio: 1.5,
  priorRuns: 6,
  historyDays: 42,
  driftWarmup: 600,
  driftTime: 1200,
  steadyFraction: 0.9,
  paceTolerance: 0.08,
  halfDelta: 0.05,
  climbPerKm: 15,
  climbDelta: 5,
  minute: 60,
} as const
const L = detectionLimits
type Sport = WorkoutDetection["sport"]
type Frame = {
  t: number
  segment: number
  speed: number
  hr: number
  power: number
  elevation: number
  distance: number
  cadence: number
}
type Stretch = { from: number; to: number; lap?: RecordingLap }
const finite = Number.isFinite
function middle(values: number[]) {
  values.sort((a, b) => a - b)
  const i = values.length >> 1
  return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2
}
function mean(values: number[]) {
  return values.reduce((n, v) => n + v, 0) / values.length
}
const median = (values: number[]) => middle(values.filter(finite))
const stable = (n: number, reference: number, fraction: number) => Math.abs(n - reference) <= reference * fraction

// Each row represents one second. A new segment restarts interpolation, the
// median window and every candidate effort, even when a pause was short.
function seconds(points: Sample[]) {
  const rows: Frame[] = []
  let segment = 0,
    previous: Sample | undefined
  const interpolate = (a: number | undefined, b: number | undefined, f: number) =>
    f === 1 ? (b ?? NaN) : a == null || b == null ? NaN : a + f * (b - a)
  for (const p of points) {
    if (previous && p.time <= previous.time) continue
    const restart = !previous || p.breakBefore || p.time - previous.time > L.maxGap
    if (restart) segment++
    const a = restart ? p : previous!
    const first = restart ? Math.ceil(p.time) : Math.floor(a.time) + 1
    for (let t = first; t <= p.time; t++) {
      const f = p.time === a.time ? 1 : (t - a.time) / (p.time - a.time)
      rows.push({
        t,
        segment,
        speed: interpolate(a.speed, p.speed, f),
        hr: interpolate(a.heartRate, p.heartRate, f),
        cadence: interpolate(a.cadence, p.cadence, f),
        power: interpolate(a.power, p.power, f),
        elevation: interpolate(a.elevation, p.elevation, f),
        distance: interpolate(a.distance, p.distance, f),
      })
    }
    previous = p
  }
  return rows
}

function reliability(rows: Frame[], sport: string) {
  let missing = 0,
    locked = 0,
    held = 0
  for (let i = 0; i < rows.length; i++) {
    const { hr, cadence, segment } = rows[i]
    if (!finite(hr)) {
      missing++
      continue
    }
    if (sport === "run" && Math.abs(hr - cadence) <= L.cadenceDelta) locked++
    if (i >= L.hold - 1 && rows[i - L.hold + 1].segment === segment) {
      let low = hr
      for (let j = i - 1; j > i - L.hold; j--) low = Math.min(low, rows[j].hr)
      if (low > held) held = low
    }
  }
  const reasons: WorkoutDetection["reasons"] = []
  if (!rows.length || missing > L.missing * rows.length) reasons.push("missing")
  if (locked > L.lockFraction * rows.length) reasons.push("cadence")
  return { reasons, reliable: !reasons.length, highestHeld: !reasons.length && held ? Math.floor(held) : undefined }
}

function smooth(rows: Frame[]) {
  // A pace median is the reciprocal of the speed median.
  const cleaned: Frame[] = []
  for (let i = 0; i < rows.length; i++) {
    const window = rows.slice(Math.max(0, i - L.radius), i + L.radius + 1).filter((x) => x.segment === rows[i].segment)
    cleaned.push({
      ...rows[i],
      speed: finite(rows[i].speed) ? median(window.map((x) => x.speed)) : NaN,
      hr: finite(rows[i].hr) ? median(window.map((x) => x.hr)) : NaN,
    })
  }
  return cleaned
}

// Estimate two levels with a one-dimensional two-means fit. Hysteresis
// prevents noisy samples around the midpoint from generating extra reps.
function levels(values: number[]) {
  if (values.length < 2) return
  let low = Infinity,
    high = -Infinity
  for (const v of values) {
    low = Math.min(v, low)
    high = Math.max(v, high)
  }
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2
    let a = 0,
      b = 0,
      na = 0,
      nb = 0
    for (const v of values) {
      if (v < mid) {
        a += v
        na++
      } else {
        b += v
        nb++
      }
    }
    if (!na || !nb) return
    if (a / na === low && b / nb === high) break
    low = a / na
    high = b / nb
  }
  return { low, high }
}

function efforts(rows: Frame[], heart: boolean): Stretch[] {
  // Exclude the slowdown and acceleration on either side of a stop as
  // well as stationary readings. At sparse sample rates interpolating
  // through zero would otherwise create a fictitious walking recovery.
  const stopped = new Set<number>()
  for (let i = 0; i < rows.length; i++)
    if (rows[i].speed < L.standing) {
      for (let j = Math.max(0, i - L.radius); j <= Math.min(rows.length - 1, i + L.radius); j++) stopped.add(rows[j].t)
    }
  const eligible = (r: Frame) => (stopped.has(r.t) ? NaN : heart ? (r.t >= L.warmup ? r.hr : NaN) : r.speed)
  const groups = levels(rows.map(eligible).filter(finite))
  if (!groups) return []
  const { low, high } = groups
  if (heart ? high - low < L.heartDelta : high - low < L.levelDelta || high < low * L.levelRatio) return []
  const piece = heart ? L.heartPiece : L.minPiece
  const spans: Stretch[] = []
  let start = -1
  let restart = false
  for (let i = 0; i <= rows.length; i++) {
    const r = rows[i]
    const value = r ? eligible(r) : NaN
    const gap = !r || (i > 0 && rows[i - 1].segment !== r.segment)
    const slow = value <= low + (high - low) * L.exit
    const interrupted = !finite(value) || gap
    if (start >= 0 && (interrupted || slow)) {
      const last = spans.at(-1)
      if (
        last &&
        start - last.to < piece &&
        rows[last.from].segment === rows[start].segment &&
        rows.slice(last.to, start).every((r) => finite(eligible(r)))
      )
        last.to = i
      else if (i - start >= piece) spans.push({ from: start, to: i })
      // A long stop ends work, but is not itself a recovery. Require a
      // real slow reading before starting a new repeat after a stop.
      restart = interrupted
      start = -1
    }
    if (slow) restart = false
    if (!restart && start < 0 && value >= low + (high - low) * L.enter) start = i
  }
  return spans
}

function structured(laps: RecordingLap[], rows: Frame[]): Stretch[] {
  const active = (lap: RecordingLap) => lap.intensity === "active" || lap.intensity === "interval"
  const efforts = laps.filter(active)
  if (
    efforts.length < 2 ||
    !laps.some(
      (l) =>
        (l.intensity === "rest" || l.intensity === "recovery") &&
        l.start > efforts[0].start &&
        l.start < efforts.at(-1)!.start,
    )
  )
    return []
  let i = 0
  return efforts.flatMap((l) => {
    while (i < rows.length && rows[i].t < l.start) i++
    const from = i
    while (i < rows.length && rows[i].t < l.start + l.duration) i++
    return [{ from, to: i, lap: l }]
  })
}

function intervalStats(rows: Frame[], span: Stretch, next: Stretch | undefined, reliable: boolean) {
  const { from, to } = span
  const start = span.lap?.start ?? rows[from].t
  const slice = rows.slice(from, to)
  const speed = slice.map((r) => r.speed).filter(finite)
  const distance =
    span.lap?.distance ??
    (rows[from] && rows[to]?.segment === rows[from].segment ? rows[to].distance - rows[from].distance : NaN)
  const hr = reliable ? slice.map((r) => r.hr).filter(finite) : []
  const nextTime = next ? (next.lap?.start ?? rows[next.from].t) : undefined
  const duration = span.lap?.duration ?? to - from
  const repeat: DetectedRepeat = {
    start,
    duration,
    distance: distance > 0 ? distance : speed.length === duration ? mean(speed) * duration : undefined,
    averageHeartRate: (reliable && span.lap?.averageHeartRate) || (hr.length ? Math.round(mean(hr)) : undefined),
    maxHeartRate:
      (reliable && span.lap?.maxHeartRate) || (hr.length ? Math.round(hr.reduce((a, b) => Math.max(a, b))) : undefined),
    recovery: nextTime != null ? Math.max(0, nextTime - start - duration) : undefined,
  }
  // A delayed HR peak confirms effort but doesn't move the pace boundaries.
  let peak = repeat.maxHeartRate ?? 0
  for (let i = to; i < Math.min(rows.length, next?.from ?? Infinity, to + L.lag); i++) {
    if (rows[i].segment !== rows[from].segment) break
    if (finite(rows[i].hr)) peak = Math.max(peak, rows[i].hr)
  }
  const rise = peak - (rows[from]?.hr ?? NaN)
  return { repeat, peak, rise }
}

function repetitions(rows: Frame[], laps: RecordingLap[], reliable: boolean) {
  for (const method of ["laps", "speed", "heartRate"] as const) {
    const heart = method === "heartRate"
    if (heart && !reliable) return undefined
    const spans = method === "laps" ? structured(laps, rows) : efforts(rows, heart)
    const duration = spans.map((s) => s.lap?.duration ?? s.to - s.from)
    const center = middle(duration.slice())
    const alike = duration.filter((v) => v >= center * L.similarMin && v <= center * L.similarMax).length
    const similar = alike >= spans.length * L.fraction
    if (method === "laps" && spans.length < 2) continue
    if (
      method !== "laps" &&
      (spans.length < (heart ? L.heartRepeats : L.minRepeats) ||
        duration.reduce((a, b) => a + b, 0) < L.totalWork ||
        (heart && (!similar || alike < L.heartRepeats)))
    )
      continue
    const stats = spans.map((s, i) => intervalStats(rows, s, spans[i + 1], reliable))
    if (method === "speed" && reliable && stats.filter((s) => s.rise >= L.rise).length < stats.length * L.fraction)
      continue
    return { method, stats, similar: similar || method === "laps" }
  }
  return undefined
}
// Steadiness compares complete minutes, so individual strides cannot make
// a long effort look like a tempo. Never average across recording breaks.
function steady(rows: Frame[], fraction: number, power = false, tempo = false) {
  const minutes: number[] = []
  let total = 0,
    n = 0,
    segment = -1,
    covered = 0,
    attempted = 0
  for (const row of rows) {
    if (segment !== row.segment) {
      n = 0
      total = 0
      covered = 0
      segment = row.segment
    }
    const load = power ? row.power : row.speed
    n++
    if (finite(load) && (power ? load > 0 : load >= L.standing)) {
      covered++
      total += load
    }
    if (n === L.minute) {
      attempted++
      if (covered >= fraction * L.minute) minutes.push(power ? total / covered : covered / total)
      total = 0
      n = 0
      covered = 0
    }
  }
  // A continuous progression can pass the middle-pace test while just
  // passing through tempo HR. Check the end minutes against each other.
  if (tempo && !stable(minutes[0], minutes.at(-1)!, L.paceTolerance)) return false
  const center = middle(minutes)
  return minutes.length > 0 && minutes.filter((m) => stable(m, center, L.paceTolerance)).length >= attempted * fraction
}
function tempos(rows: Frame[], max: number) {
  const blocks: Block[] = []
  let start = -1,
    last = -1
  for (let i = 0; i <= rows.length; i++) {
    const r = rows[i]
    if (start >= 0 && (!r || r.segment !== rows[start].segment || i - last > L.tempoGap + 1)) {
      const duration = last - start + 1
      if (duration >= L.tempoMin && steady(rows.slice(start, last + 1), L.tempoSteady, false, true))
        blocks.push({ start: rows[start].t, duration })
      start = -1
    }
    if (r && r.hr >= L.hard * max && r.hr <= L.tempoTop * max) {
      if (start < 0) start = i
      last = i
    }
  }
  return blocks.reduce((s, b) => s + b.duration, 0) >= L.tempoTotal ? blocks : []
}

function drift(rows: Frame[], result: WorkoutDetection, treadmill: boolean) {
  const power = result.sport === "cycling"
  const block = result.blocks.length === 1 ? result.blocks[0] : undefined
  if (result.blocks.length > 1 || (block && block.duration < L.driftTime)) return
  const from = block ? block.start + L.warmup : L.driftWarmup
  const to = block ? block.start + block.duration : Infinity
  const available = rows.filter(
    (r) => r.t >= from && r.t < to && (power ? r.power > 0 : r.speed >= L.standing) && finite(r.hr),
  )
  if (available.length < (block ? L.driftTime - L.warmup : L.driftTime) || !steady(available, L.steadyFraction, power))
    return
  const halves = [available.slice(0, available.length >> 1), available.slice(available.length >> 1)]
  const [a, b] = halves.map((half) => {
    const load = mean(half.map((r) => (power ? r.power : r.speed)))
    const hr = mean(half.map((r) => r.hr))
    let gain = 0
    if (!treadmill && !power)
      for (let i = 1; i < half.length; i++) {
        const step = half[i].elevation - half[i - 1].elevation
        if (step > 0 && half[i].segment === half[i - 1].segment && half[i].t === half[i - 1].t + 1) gain += step
      }
    return { load, hr, climb: (gain * 1000) / (half.length * load) }
  })
  if (!stable(a.load, b.load, L.halfDelta)) return
  if ((a.climb + b.climb) / 2 > L.climbPerKm || Math.abs(a.climb - b.climb) > L.climbDelta) {
    result.reasons.push("hills")
    return
  }
  result.drift = {
    percent: Math.round((1 - b.load / b.hr / (a.load / a.hr)) * 1000) / 10,
    first: Math.round(a.hr),
    second: Math.round(b.hr),
  }
}

// Evaluate the full recording before graph reduction. Keep the prepared
// analysis local to this import while the caller looks up the athlete.
// Only the small result and compact chart lines can be serialized.
export function prepareDetection(
  points: Sample[],
  laps: RecordingLap[],
  sport: Sport,
  treadmill: boolean,
  duration?: number,
  meters?: number,
): Compute {
  const raw = seconds(points)
  const check = reliability(raw, sport)
  const rows = smooth(raw)
  const efforts = repetitions(rows, laps, check.reliable)
  return (maxHeartRate, previousMiles = [], distanceMiles) => {
    const result: WorkoutDetection = {
      ...check,
      version: detectionVersion,
      sport,
      maxHeartRate,
      reasons: [...check.reasons],
      pattern: "Not clear",
      suggestedType: null,
      repeats: [],
      blocks: [],
    }
    if (efforts) {
      result.method = efforts.method
      result.repeats = efforts.stats.map((s) => s.repeat)
      if (efforts.method === "heartRate") result.reasons.push("approximate")
      const hard =
        maxHeartRate &&
        check.reliable &&
        efforts.stats.filter((s) => s.peak >= maxHeartRate * L.hard).length >= efforts.stats.length * L.fraction
      result.pattern = !efforts.similar ? "Varied pace" : hard ? "Intervals" : "Repeats"
      if (result.pattern === "Intervals" && sport === "run") result.suggestedType = "Interval"
      return result
    }
    if (!check.reliable) return result
    if (!maxHeartRate) result.reasons.push("noMax")
    else {
      result.blocks = tempos(rows, maxHeartRate)
      const after = rows.filter((r) => r.t >= L.warmup)
      const easy = after.filter((r) => r.hr < maxHeartRate * L.easy).length / after.length
      if (result.blocks.length) result.pattern = "Tempo"
      else if (easy >= L.easyFraction) {
        const long =
          sport === "run" &&
          isLongRun(duration ?? rows.length, previousMiles, distanceMiles ?? (meters ?? 0) / 1609.344)
        result.pattern = long ? "Long Run" : "Easy"
        result.easyPercent = Math.round(easy * 100)
      } else result.reasons.push("unclear")
      if (sport === "run" && (result.pattern === "Easy" || result.pattern === "Long Run" || result.pattern === "Tempo"))
        result.suggestedType = result.pattern
    }
    drift(rows, result, treadmill)
    return result
  }
}

export function withAnalysis(recording: WorkoutRecording, fn?: Compute) {
  if (fn) Object.defineProperty(recording, analysis, { value: fn })
  return recording
}

function samples(r: RecordingReadings) {
  const gaps = new Set(r.breaks)
  return r.time.map((time, i) => ({
    time,
    breakBefore: gaps.has(i),
    distance: r.distance[i] ?? undefined,
    speed: r.speed[i] ?? undefined,
    heartRate: r.heartRate[i] ?? undefined,
    cadence: r.cadence[i] ?? undefined,
    power: r.power[i] ?? undefined,
    elevation: r.elevation[i] ?? undefined,
  }))
}

export function highestSustainedHeartRate(recording: WorkoutRecording, sport: string): number | null {
  return reliability(seconds(samples(recording.readings)), sport).highestHeld ?? null
}

export function detectWorkout(
  recording: WorkoutRecording,
  sport: string,
  treadmill: boolean,
  maxHeartRate: number | null,
  previousMiles: number[] = [],
  distanceMiles?: number,
): WorkoutDetection {
  if (sport !== "run" && sport !== "rowing" && sport !== "cycling") throw new Error("Unsupported activity")
  const { stats } = recording
  return prepareDetection(
    samples(recording.readings),
    recording.splitType === "laps" ? recording.laps : [],
    sport,
    treadmill,
    stats.durationSeconds,
    stats.distanceMeters,
  )(maxHeartRate, previousMiles, distanceMiles)
}

export function isLongRun(durationSeconds: number, previousMiles: number[], distanceMiles: number) {
  const history = previousMiles.filter((n) => n > 0 && finite(n))
  return (
    durationSeconds >= L.longTime && history.length >= L.priorRuns && distanceMiles >= L.longRatio * middle(history)
  )
}
