import { trackEvents, trackEvent, trackKeys, trackMeasure, validTrackValue, type TrackTiming } from "./track.ts"
import { z } from "zod"
import { validDate, type EventDistanceUnit, type workoutTypes } from "./index.ts"

export type WorkoutType = typeof workoutTypes[number]
export const metricInfo = {
  time: { label: "Time for a distance", unit: "sec", direction: "lower" },
  distance: { label: "Longest distance", unit: "m", direction: "higher" },
  duration: { label: "Longest session", unit: "sec", direction: "higher" },
  weight: { label: "Weight for reps", unit: "lb", direction: "higher" },
  jump: { label: "Jump", unit: "cm", direction: "higher" },
  rsi: { label: "Reactive strength", unit: "", direction: "higher" },
  peak_power: { label: "Peak power", unit: "W", direction: "higher" },
  floors: { label: "Most floors", unit: "floors", direction: "higher" },
  steps: { label: "Most steps", unit: "steps", direction: "higher" },
  carried_weight: { label: "Heaviest ruck", unit: "lb", direction: "higher" },
} as const
export type Metric = keyof typeof metricInfo

const endurance = ["time", "distance", "duration"] as const
const measures = {
  strength: ["weight"], run: endurance, track: ["time","jump","rsi","peak_power"], cycling: endurance, swimming: endurance, rowing: endurance,
  skiing: endurance, hiking: [...endurance, "carried_weight"], elliptical: ["distance", "duration"],
  stairmaster: ["floors", "steps", "duration"],
} as const satisfies Partial<Record<WorkoutType, readonly Metric[]>>
export const goalSports = Object.keys(measures) as [keyof typeof measures, ...(keyof typeof measures)[]]
export function metricsFor(sport: string): readonly Metric[] {
  return Object.hasOwn(measures, sport) ? measures[sport as keyof typeof measures] : []
}
export const measureDetails = { track: trackKeys, skiing: ["ski-erg"], hiking: ["ruck"] } as const
const precision = (n: number, digits: number) => Number(n.toFixed(digits)) === n
const date = z.string().refine(value => validDate(value))
const fields = {
  sport: z.enum(goalSports), metric: z.enum(Object.keys(metricInfo) as [Metric, ...Metric[]]),
  activityDetail: z.enum(["ski-erg", "ruck", ...trackKeys]).nullish(),
  distanceMeters: z.number().nullish(),
  exerciseName: z.string().trim().min(1).max(150).nullish(), reps: z.number().int().min(1).max(1000).nullish(),
}
type Fields = z.infer<z.ZodObject<typeof fields>>
export type Measure = Omit<Fields, "sport"> & { sport: WorkoutType }
function allowed(m: Measure) {
  const {sport, metric, activityDetail: detail, distanceMeters, exerciseName, reps} = m
  if (sport === "track") {
    const event = trackEvent(detail)
    if (!event || metric !== event.metric || exerciseName != null || reps != null) return false
    // Zod has cloned the request. Event identity alone determines the stored distance.
    m.distanceMeters = trackMeasure(event.key).distanceMeters
    return true
  }
  if (distanceMeters != null && (!(distanceMeters > 0) || distanceMeters > 99999999.99 || !precision(distanceMeters,2))) return false
  const options: readonly string[] = measureDetails[sport as keyof typeof measureDetails] ?? []
  return metricsFor(sport).includes(metric) && (detail == null || options.includes(detail))
    && (metric !== "carried_weight" || detail === "ruck")
    && (metric === "time") === (distanceMeters != null)
    && (metric === "weight") === (exerciseName != null)
    && (metric === "weight") === (reps != null)
}
const valueSchema = z.number().min(0).max(999999999.999)
function validValue(m: Measure, value: number) {
  if (!allowed(m) || (value === 0 && m.metric !== "weight")) return false
  if (m.sport === "track") return validTrackValue(trackEvent(m.activityDetail)!.key,value)
  if (metricInfo[m.metric].unit === "sec") return value < 360000 && precision(value, 2)
  if (m.metric === "steps" || m.metric === "floors") return Number.isInteger(value)
  return precision(value, 3)
}
export const measureSchema = z.object(fields).refine(allowed)
export const goalInputSchema = z.object({ ...fields, targetValue: valueSchema, targetDate: date.nullish() })
  .refine(m => validValue(m, m.targetValue))
export const resultInputSchema = z.object({ ...fields, value: valueSchema, date, timing: z.enum(["hand","gates"]).nullish(), notes: z.string().trim().max(2000).nullish() })
  .refine(m => validValue(m, m.value) && (m.timing == null || (m.sport === "track" && m.metric === "time")))

type DistanceBenchmark = {
  sport: Exclude<WorkoutType, "track">; activityDetail?: Measure["activityDetail"]
  label: string; meters: number; unit: EventDistanceUnit
}
export const mileMeters = 1609.344
const rounded = (n: number) => Number(n.toFixed(2))
const num = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 })
export type Benchmark = DistanceBenchmark | typeof trackEvents[number]
function distances(sport: DistanceBenchmark["sport"], unit: "m" | "yd" | "mi", values: number[], activityDetail?: Measure["activityDetail"]): Benchmark[] {
  return values.map(n => ({sport, activityDetail, unit, label: num(n) + " " + unit,
    meters: rounded(n * (unit === "m" ? 1 : unit === "mi" ? mileMeters : 0.9144))}))
}
export const benchmarks: Benchmark[] = [
  { sport: "run", label: "1 Mile", unit: "mi", meters: rounded(mileMeters) },
  { sport: "run", label: "2 Mile", unit: "mi", meters: rounded(2 * mileMeters) },
  { sport: "run", label: "5K", unit: "km", meters: 5000 }, { sport: "run", label: "10K", unit: "km", meters: 10000 },
  { sport: "run", label: "Half Marathon", unit: "km", meters: 21097.5 }, { sport: "run", label: "Marathon", unit: "km", meters: 42195 },
  ...trackEvents,
  ...distances("swimming", "m", [50,100,200,400,800,1500]),
  ...distances("swimming", "yd", [50,100,200,500,1000,1650]),
  ...distances("rowing", "m", [500,1000,2000,5000,6000,10000]),
  { sport: "rowing", label: "Half Marathon", unit: "m", meters: 21097 },
  ...distances("skiing", "m", [500,1000,2000,5000], "ski-erg"),
  ...distances("cycling", "mi", [10]), { sport: "cycling", label: "40K", unit: "km", meters: 40000 },
  ...distances("cycling", "mi", [50,100]), ...distances("hiking", "mi", [6,12], "ruck"),
]
export function benchmarkLabel(m: Measure) {
  if (m.sport === "track") return trackEvent(m.activityDetail)?.label ?? "Track & Jumps"
  const n = m.distanceMeters ?? 0
  const match = benchmarks.find(b => b.sport === m.sport && (b.activityDetail ?? null) === (m.activityDetail ?? null)
    && rounded(n) === b.meters)
  if (match) return match.label
  return m.sport === "swimming" || m.sport === "rowing" || m.activityDetail === "ski-erg" || n < 16
    ? num(n) + " m" : num(n / mileMeters) + " mi"
}
export function defaultMeasure(sport: WorkoutType): Measure {
  if (sport === "track") return trackMeasure(trackEvents[0].key)
  const metric = metricsFor(sport)[0] ?? "duration"
  if (metric === "weight") return {sport,metric,reps:1,exerciseName:""}
  if (metric !== "time") return {sport,metric}
  const b = benchmarks.find(b => b.sport === sport && b.meters === 5000) ?? benchmarks.find(b => b.sport === sport)
  return { sport, metric, activityDetail: b?.activityDetail, distanceMeters: b?.meters }
}
export const exerciseKey = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase()
export type GoalMatch = { source: "run" | "lift" | "activity" | "result"; sourceId: number; date: string; value: number; timing?: TrackTiming | null }
export type Performance = Omit<GoalMatch,"value"> & {
  sport: WorkoutType; activityDetail?: string | null; metric?: Metric | null; value?: number | null
  distanceMeters?: number | null; duration?: number | null; weight?: number | null; reps?: number | null
  exerciseName?: string | null; floors?: number | null; steps?: number | null; carried_weight?: number | null
  distanceUnit?: "m" | "yd" | null; runType?: string | null
}
export function matchesDistance(m: Measure, meters: number) {
  if (m.sport === "track") return false
  const target = m.distanceMeters
  if (!target) return false
  const precise = m.sport === "swimming" || m.sport === "rowing" || m.activityDetail === "ski-erg"
  return meters * 1000 >= target * (precise ? 995 : 990) - 1e-7 && meters * 1000 <= target * 1065 + 1e-7
}
function measurement(m: Measure, p: Performance, bodyweight: boolean) {
  if (p.sport !== m.sport) return
  if (m.sport === "track") return m.activityDetail && m.activityDetail === p.activityDetail && m.metric === p.metric ? p.value : undefined
  if (m.sport === "skiing" && (p.activityDetail === "ski-erg") !== (m.activityDetail === "ski-erg")) return
  if (m.activityDetail && p.activityDetail !== m.activityDetail) return
  const manual = p.source === "result"
  if (manual && p.metric !== m.metric) return
  if (m.metric === "weight") {
    if (exerciseKey(p.exerciseName ?? "") !== exerciseKey(m.exerciseName ?? "")) return
    if (bodyweight) return p.reps
    if ((p.reps ?? 0) < (m.reps ?? 1)) return
    return manual ? p.value : p.weight
  }
  if (m.metric === "time") {
    if (p.distanceMeters == null || !matchesDistance(m, p.distanceMeters)) return
    return manual ? p.value : p.duration
  }
  if (manual) return p.value
  if (m.metric === "distance") return p.distanceMeters
  if (m.metric === "jump" || m.metric === "rsi" || m.metric === "peak_power") return
  return p[m.metric]
}

export function goalProgress(m: Measure & { targetValue: number }, entries: readonly Performance[], today: string) {
  const bodyweight = m.metric === "weight" && m.targetValue === 0
  const target = bodyweight ? m.reps! : m.targetValue
  const lower = metricInfo[m.metric].direction === "lower"
  let best: GoalMatch | null = null, reached: GoalMatch | null = null
  for (const p of entries) {
    if (p.date > today) continue
    const value = measurement(m, p, bodyweight)
    if (value == null || !Number.isFinite(value) || (value <= 0 && m.metric !== "weight")) continue
    const match = { source: p.source, sourceId: p.sourceId, date: p.date, value, ...(m.sport === "track" && { timing: p.timing ?? null }) }
    if (!best || (lower ? value < best.value : value > best.value) ||
        (value === best.value && p.date < best.date)) best = match
    if ((lower ? value <= target : value >= target) && (!reached || p.date < reached.date)) reached = match
  }
  return { best, reached }
}
export function bestPerformance(m: Measure, entries: readonly Performance[], today: string, targetValue = -1) {
  return goalProgress({ ...m, targetValue }, entries, today).best
}
