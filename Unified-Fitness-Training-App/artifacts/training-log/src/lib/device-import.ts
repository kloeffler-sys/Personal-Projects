import { sportTypes, type ActivityDetail, type SportType, type SportsDetails } from "@workspace/planning"
import type { Sport } from "../workout/model.ts"
import { localDateInput } from "./training.ts"

export type DeviceProvider = "garmin" | "coros"
export type DeviceSport = Exclude<Sport, "sauna">
export type DeviceSession = SportsDetails & {
  sourceId?: string
  startTime: string
  date: string
  sport: DeviceSport | null
  activityDetail?: ActivityDetail | null
  sportLabel: string
  durationSeconds: number
  distanceMeters?: number
  avgHr?: number
  maxHr?: number
  elevationMeters?: number
  name?: string
  treadmill?: boolean
}

export const deviceNames = { garmin: "Garmin", coros: "COROS" }
export const metersPerMile = 1609.344

const key = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, "")
// "Other" in a TCX file can mean any activity. Only the athlete may classify
// it as an unlisted sport.
const sports = new Map<string, SportType>([
  ["americanfootball", "football"], ["boxing", "martial-arts"], ["mixedmartialarts", "martial-arts"],
  ["hockeyice", "ice-hockey"], ["hockeyfield", "field-hockey"], ["ultimatefrisbee", "ultimate"],
])
for (const { value } of sportTypes) if (value !== "other") sports.set(key(value), value)

type DeviceMatch = Pick<DeviceSession, "sport" | "sportType" | "activityDetail">

export function deviceSport(label: string, subSport = ""): DeviceMatch {
  const parent = key(label)
  const sub = key(subSport)
  // FIT's ice, field and match modifiers have no meaning by themselves.
  if (parent === "hockey") {
    if (sub === "ice" || sub === "field") return { sport: "sports", sportType: sub === "ice" ? "ice-hockey" : "field-hockey" }
    return { sport: "sports" }
  }
  if (parent === "racket" || parent === "teamsport") {
    const type = sports.get(sub)
    if (type && (parent === "teamsport" || type === "tennis" || type === "pickleball")) {
      return { sport: "sports", sportType: type }
    }
    return { sport: "sports" }
  }
  const sportType = sports.get(parent)
  if (sportType) return { sport: "sports", sportType }
  // Specific FIT labels take precedence. Ambiguous modifiers like "backcountry"
  // fall through to the parent, e.g. alpineSkiing or snowboarding.
  return activity(sub) ?? activity(parent) ?? { sport: null }
}

function activity(label: string): DeviceMatch | undefined {
  switch (label) {
    case "run": case "running": case "trailrun": case "trailrunning": case "trackrun":
    case "treadmill": case "treadmillrunning": case "indoorrun": case "indoorrunning": case "virtualrun":
    case "roadrunning": case "roadrun": case "outdoorrun": case "trackrunning":
      return { sport: "run" }
    case "cycling": case "biking": case "bicycling": case "bike": case "ride": case "spin":
    case "indoorcycling": case "roadcycling": case "mountainbiking": case "virtualride":
    case "indoorbike": case "indoorride": case "bikeride": case "gravelcycling": case "spinning":
      return { sport: "cycling" }
    case "swim": case "swimming": case "lapswimming": case "poolswimming": case "openwaterswimming":
    case "poolswim": case "openwaterswim":
      return { sport: "swimming" }
    case "weighttraining": case "weightlifting": case "strength": case "strengthtraining":
      return { sport: "strength" }
    case "elliptical": case "ellipticaltrainer": return { sport: "elliptical" }
    case "stairclimbing": case "stairclimber": case "stairmaster": case "stairstepper":
      return { sport: "stairmaster" }
    case "rowing": return { sport: "rowing" }
    case "indoorrowing": case "indoorrow": case "rowerg":
      return { sport: "rowing", activityDetail: "indoor-row" }
    case "waterrow": case "onwaterrow": case "outdoorrowing": case "onwaterrowing":
      return { sport: "rowing", activityDetail: "water-row" }
    case "skiing": return { sport: "skiing" }
    case "crosscountryskiing": case "crosscountryski": case "skateskiing":
      return { sport: "skiing", activityDetail: "cross-country-ski" }
    case "alpineskiing": case "downhillski": case "downhillskiing":
      return { sport: "skiing", activityDetail: "downhill-ski" }
    case "snowboarding": case "snowboard": return { sport: "skiing", activityDetail: "snowboard" }
    case "indoorskiing": case "skierg": return { sport: "skiing", activityDetail: "ski-erg" }
    case "hike": case "hiking": return { sport: "hiking", activityDetail: "hike" }
    case "ruck": case "rucking": return { sport: "hiking", activityDetail: "ruck" }
    case "walk": case "walking": case "indoorwalking": case "casualwalking": case "speedwalking":
      return { sport: "hiking", activityDetail: "walk" }
    case "yoga": case "pilates": case "mobility": return { sport: "mobility", activityDetail: label }
    case "flexibilitytraining": case "stretching": return { sport: "mobility", activityDetail: "stretching" }
    case "conditioning": return { sport: "conditioning" }
    case "hiit": case "amrap": case "emom": case "tabata": return { sport: "conditioning", activityDetail: "hiit" }
    case "crossfit": case "hyrox": case "circuit": return { sport: "conditioning", activityDetail: label }
    default: return undefined
  }
}

// FIT's localTimestamp is the device's wall clock encoded in FIT epoch seconds.
// Take its difference from the matching UTC timestamp, not the importer's offset.
async function parseFit(file: File): Promise<DeviceSession[]> {
  const { Decoder, Stream, Utils } = await import("@garmin/fitsdk")
  const decoder = new Decoder(Stream.fromArrayBuffer(await file.arrayBuffer()))
  if (!decoder.isFIT() || !decoder.checkIntegrity()) throw new Error("Invalid or damaged FIT file.")
  const { messages, errors } = decoder.read({ mergeHeartRates: false })
  if (errors.length) throw new Error("Couldn’t decode the FIT activity.")
  const asDate = (time: number | Date | "min") =>
    time instanceof Date ? time : time === "min" ? new Date(NaN) : Utils.convertDateTimeToDate(time)
  const activity = messages.activityMesgs?.[0]
  const offset = activity?.localTimestamp != null && activity.timestamp != null
    ? asDate(activity.localTimestamp).getTime() - asDate(activity.timestamp).getTime() : NaN
  return (messages.sessionMesgs ?? []).map(session => {
    if (session.startTime == null) throw new Error("FIT session is missing its start time.")
    const start = asDate(session.startTime)
    const sub = String(session.subSport ?? "generic")
    const sportLabel = String(session.sport ?? "Unknown")
    return {
      startTime: start.toISOString(),
      date: Math.abs(offset) <= 14 * 3600_000
        ? new Date(start.getTime() + offset).toISOString().slice(0, 10) : localDateInput(start),
      ...deviceSport(sportLabel, sub),
      sportLabel: sub === "generic" ? sportLabel : sub,
      durationSeconds: Math.round(session.totalTimerTime || session.totalElapsedTime || 0),
      distanceMeters: session.totalDistance,
      avgHr: session.avgHeartRate,
      maxHr: session.maxHeartRate,
      elevationMeters: session.totalAscent,
      treadmill: sub === "treadmill",
    }
  })
}

const elements = (parent: Document | Element, tag: string) =>
  Array.from(parent.getElementsByTagNameNS("*", tag))
// Lap totals and track names must come from direct children. Trackpoints
// nested below a lap can contain fields with the very same names.
function value(parent: Element, tag: string) {
  for (let node = parent.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1 && (node as Element).localName === tag) return node.textContent?.trim() ?? ""
  }
  return ""
}

function startInfo(text: string) {
  const start = new Date(text)
  const day = text.slice(0, 10)
  if (!/^\d{4}-\d\d-\d\dT/.test(text) || !Number.isFinite(start.getTime()) ||
    new Date(day + "T00:00:00Z").toISOString().slice(0, 10) !== day) {
    throw new Error("Missing or invalid start time.")
  }
  return {
    startTime: start.toISOString(),
    date: /[+-]\d\d:\d\d$/.test(text) ? text.slice(0, 10) : localDateInput(start),
  }
}

function parseTcx(activity: Element): DeviceSession {
  const laps = elements(activity, "Lap")
  if (!laps.length) throw new Error("TCX activity has no recorded laps.")
  const sportLabel = activity.getAttribute("Sport") || "Unknown"
  let seconds = 0, meters = 0, weightedHr = 0, hrSeconds = 0, maxHr = 0
  for (const lap of laps) {
    const duration = Number(value(lap, "TotalTimeSeconds"))
    const distance = Number(value(lap, "DistanceMeters"))
    if (!(duration > 0) || !(distance >= 0)) throw new Error("Invalid TCX lap duration or distance.")
    seconds += duration
    meters += distance
    const average = Number(value(lap, "AverageHeartRateBpm"))
    if (average > 0) {
      weightedHr += average * duration
      hrSeconds += duration
    }
    maxHr = Math.max(maxHr, Number(value(lap, "MaximumHeartRateBpm")) || 0)
  }
  return {
    ...startInfo(laps[0].getAttribute("StartTime") || value(activity, "Id")),
    ...deviceSport(sportLabel), sportLabel, durationSeconds: Math.round(seconds),
    distanceMeters: meters || undefined, avgHr: hrSeconds ? Math.round(weightedHr / hrSeconds) : undefined,
    maxHr: maxHr || undefined,
  }
}

type Point = { lat: number; lon: number }
function pointDistance(a: Point, b: Point) {
  const rad = Math.PI / 180
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2
  return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, h)))
}

function parseGpx(track: Element): DeviceSession {
  const sportLabel = value(track, "type") || "Unspecified"
  let start = "", lastTime = 0, meters = 0
  for (const segment of elements(track, "trkseg")) {
    // Do not add straight-line distance across GPS gaps between segments.
    let previous: Point | undefined
    for (const point of elements(segment, "trkpt")) {
      const lat = Number(point.getAttribute("lat")?.trim() || NaN)
      const lon = Number(point.getAttribute("lon")?.trim() || NaN)
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new Error("Invalid GPX coordinates.")
      if (previous) meters += pointDistance(previous, { lat, lon })
      previous = { lat, lon }
      const text = value(point, "time")
      const time = Date.parse(text)
      if (!Number.isFinite(time) || time < lastTime) throw new Error("GPX needs a recorded track with ordered timestamps.")
      if (!start) start = text
      lastTime = time
    }
  }
  return {
    ...startInfo(start), name: value(track, "name").slice(0, 120) || undefined,
    ...deviceSport(sportLabel), sportLabel, distanceMeters: meters || undefined,
    durationSeconds: Math.round((lastTime - Date.parse(start)) / 1000),
  }
}

export async function readDeviceFile(file: File): Promise<DeviceSession[]> {
  if (file.size > 16 * 1024 * 1024) throw new Error("Choose a file under 16 MB.")
  if (!file.size) throw new Error("The file is empty.")
  let sessions: DeviceSession[]
  if (/\.fit$/i.test(file.name)) {
    sessions = await parseFit(file)
  } else if (/\.(tcx|gpx)$/i.test(file.name)) {
    const xml = await file.text()
    if (/<!\s*(doctype|entity)\b/i.test(xml)) throw new Error("XML declarations with external data aren’t supported.")
    const doc = new DOMParser().parseFromString(xml, "application/xml")
    if (elements(doc, "parsererror").length) throw new Error("Invalid activity XML.")
    const tcx = /\.tcx$/i.test(file.name)
    if (doc.documentElement.localName !== (tcx ? "TrainingCenterDatabase" : "gpx")) {
      throw new Error("The file contents don’t match the activity format.")
    }
    sessions = tcx ? elements(doc, "Activity").map(parseTcx) : elements(doc, "trk").map(parseGpx)
  } else {
    throw new Error("Choose FIT, TCX or GPX files. Unzip archives first.")
  }
  if (!sessions.length) throw new Error("No recorded activities found.")
  if (sessions.length > 100) throw new Error("Choose a file with at most 100 activities.")
  if (sessions.some(session => !validSession(session))) throw new Error("Invalid activity date, duration or distance.")
  return sessions
}

export function validSession(session: DeviceSession) {
  const date = new Date(session.date + "T00:00:00Z")
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === session.date &&
    Number.isFinite(Date.parse(session.startTime)) && Number.isInteger(session.durationSeconds) &&
    session.durationSeconds > 0 && session.durationSeconds <= 2147483647 &&
    (session.distanceMeters == null || (session.distanceMeters >= 0 && session.distanceMeters <= 99999.999 * metersPerMile))
}
