import { z } from "zod"

export const trackGroups = ["Sprints", "Track", "Jumps", "Power"] as const

function event<K extends string, M extends "time" | "jump" | "rsi" | "peak_power">(
  group: typeof trackGroups[number], key: K, label: string, metric: M, meters: number | null = null,
) {
  return { sport: "track", group, key, activityDetail: key, label, metric, meters } as const
}

export const trackEvents = [
  event("Sprints", "fly-10m", "10 m fly", "time", 10),
  event("Sprints", "10m", "10 m", "time", 10),
  event("Sprints", "20m", "20 m", "time", 20),
  event("Sprints", "30m", "30 m", "time", 30),
  event("Sprints", "40yd", "40 yd", "time", 36.576),
  event("Sprints", "60m", "60 m", "time", 60),
  event("Track", "100m", "100 m", "time", 100),
  event("Track", "200m", "200 m", "time", 200),
  event("Track", "400m", "400 m", "time", 400),
  event("Track", "800m", "800 m", "time", 800),
  event("Track", "1500m", "1500 m", "time", 1500),
  event("Jumps", "vertical-jump", "Vertical jump", "jump"),
  event("Jumps", "approach-jump", "Approach jump", "jump"),
  event("Jumps", "broad-jump", "Broad jump", "jump"),
  event("Jumps", "long-jump", "Long jump", "jump"),
  event("Jumps", "triple-jump", "Triple jump", "jump"),
  event("Jumps", "high-jump", "High jump", "jump"),
  event("Power", "rsi", "Reactive strength (RSI)", "rsi"),
  event("Power", "peak-power", "Peak power", "peak_power"),
]

export type TrackEvent = typeof trackEvents[number]
export type TrackKey = TrackEvent["key"]
export const trackKeys = trackEvents.map(e => e.key) as [TrackKey, ...TrackKey[]]
export function trackEvent(key?: string | null) {
  return trackEvents.find(e => e.key === key)
}

export function trackMeasure(key: TrackKey) {
  const e = trackEvent(key)!
  return { sport: e.sport, metric: e.metric, activityDetail: key,
    distanceMeters: e.meters == null ? null : Number(e.meters.toFixed(2)) }
}

const limits = { time: 3600, jump: 2000, rsi: 20, peak_power: 20000 }
const precision = { time: 3, jump: 3, rsi: 2, peak_power: 0 }
const timing = z.enum(["hand","gates"])
export type TrackTiming = z.infer<typeof timing>
export function validTrackValue(key: TrackKey, value: number) {
  const {metric} = trackEvent(key)!
  return value > 0 && value <= limits[metric] && Number(value.toFixed(precision[metric])) === value
}
export const trackResultSchema = z.object({
  event: z.enum(trackKeys), value: z.number(), timing: timing.nullish(),
}).refine(r => validTrackValue(r.event,r.value) && (!r.timing || trackEvent(r.event)?.metric === "time"))
export type TrackResult = z.infer<typeof trackResultSchema>

export type TrackText = { major: string; minor: string }
export function trackFields(key: TrackKey): string[] {
  const e = trackEvent(key)!
  if (e.metric === "time") return e.meters! >= 400 ? ["Min", "Sec"] : ["Sec"]
  if (e.metric === "jump") return key === "vertical-jump" || key === "approach-jump" ? ["In"] : ["Ft","In"]
  return e.metric === "rsi" ? ["RSI"] : ["W"]
}
const round = (n: number, places: number) => Number(n.toFixed(places))
const limitsMessage = {
  time: "Enter a time of one hour or less.", jump: "Jump must be at most 2,000 cm.",
  rsi: "RSI must be 20 or less.", peak_power: "Enter up to 20,000 whole watts.",
}

// The draft keeps both input strings. A completely empty row is the only one skipped.
export function parseTrack(key: TrackKey, text: TrackText): { value?: number; error?: string } {
  const major = text.major.trim(), minor = text.minor.trim()
  if (!major && !minor) return {}
  const [first,second] = trackFields(key)
  const {metric} = trackEvent(key)!
  if (second && (!major || !minor)) return { error: "Fill in both fields. Use 0 if needed." }
  const digits = metric === "jump" ? 2 : precision[metric]
  const number = digits ? new RegExp("^(?:[0-9]+(?:\\.[0-9]{1," + digits + "})?|\\.[0-9]{1," + digits + "})$") : /^[0-9]+$/
  if (second && !/^[0-9]+$/.test(major)) return { error: "Enter whole " + (first === "Min" ? "minutes." : "feet.") }
  if (!number.test(second ? minor : major) || (!second && minor)) {
    return { error: digits ? "Use a positive number with up to " + digits + " decimal places." : "Enter whole watts." }
  }
  if (second === "Sec" && +minor >= 60) return { error: "Seconds must be under 60." }
  if (second === "In" && +minor >= 12) return { error: "Inches must be under 12." }
  const amount = second ? Number(major) * (first === "Min" ? 60 : 12) + Number(minor) : Number(major)
  const value = round(metric === "jump" ? amount * 2.54 : amount, 3)
  if (value <= 0) return { error: "Enter a result above zero." }
  return validTrackValue(key,value) ? { value } : { error: limitsMessage[metric] }
}

export function trackAxis(key: TrackKey) {
  return ({time:"s",jump:"in",rsi:"RSI",peak_power:"W"} as const)[trackEvent(key)!.metric]
}
export function trackChartValue(key: TrackKey, value: number) {
  return trackAxis(key) === "in" ? round(value / 2.54, 2) : value
}
const seconds = (n: number) => n.toFixed(Math.round(n * 1000) % 10 ? 3 : 2)
export function trackText(key: TrackKey, value: number): TrackText {
  const [first] = trackFields(key)
  const amount = trackChartValue(key, value)
  if (first === "Ft") return { major: String(Math.floor(amount / 12)), minor: String(round(amount % 12, 2)) }
  if (first === "Min") return { major: String(Math.floor(amount / 60)), minor: seconds(round(amount % 60,3)) }
  return { major: first === "Sec" ? seconds(amount) : String(amount), minor: "" }
}

export function formatTrack(key: TrackKey, value: number) {
  const {major, minor} = trackText(key, value)
  switch (trackFields(key)[0]) {
    case "Ft": return major + " ft " + minor + " in"
    case "In": return major + " in"
    case "W": return value.toLocaleString("en-US") + " W"
    case "Min": return +major ? major + ":" + (+minor < 10 ? "0" : "") + minor : minor + " s"
    case "Sec": return major + " s"
    default: return major
  }
}

export function trackSpeed(key: TrackKey, value: number) {
  const meters = trackEvent(key)?.meters
  return meters && meters <= 200 && value > 0 ? (meters / value / 0.44704).toFixed(1) + " mph" : ""
}

export function bestTrack<T extends TrackResult>(results: readonly T[]) {
  const best = new Map<TrackKey,T>()
  for (const result of results) {
    const previous = best.get(result.event)
    if (!previous || (trackEvent(result.event)?.metric === "time" ? result.value < previous.value : result.value > previous.value))
      best.set(result.event,result)
  }
  return [...best.values()]
}

export function trackSummary(results: readonly TrackResult[], limit = Infinity) {
  const best = bestTrack(results)
  const names = best.slice(0,limit).map(r => trackEvent(r.event)!.label + " " + formatTrack(r.event,r.value))
  if (best.length > limit) names.push("+" + (best.length - limit) + " more")
  return names.join(" · ")
}
