import { decodeFit, fitRecording, fitDate, fitLocalOffset, tcxRecording, deviceMarker, deviceSport, validSession, type DeviceSession, type WorkoutRecording } from "@workspace/devices"
import { localDateInput } from "./training.ts"

export type FileSession = DeviceSession & { recording?: WorkoutRecording | null }

async function parseFit(file: File): Promise<FileSession[]> {
  const messages = decodeFit(new Uint8Array(await file.arrayBuffer()))
  const offset = fitLocalOffset(messages)
  return (messages.sessionMesgs ?? []).map(session => {
    if (session.startTime == null) throw new Error("FIT session is missing its start time.")
    const start = fitDate(session.startTime)
    const sub = String(session.subSport ?? "generic")
    const sportLabel = String(session.sport ?? "Unknown")
    return {
      startTime: start.toISOString(),
      recording: fitRecording(messages, start.getTime()),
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

function parseTcx(activity: Element): FileSession {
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
    recording: tcxRecording(activity),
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

export async function readDeviceFile(file: File): Promise<FileSession[]> {
  if (file.size > 16 * 1024 * 1024) throw new Error("Choose a file under 16 MB.")
  if (!file.size) throw new Error("The file is empty.")
  let sessions: FileSession[]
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

export type RecordingMatch = { date: string; sport: string; durationSeconds: number | null; notes?: string | null }

export function matchFile(sessions: FileSession[], workout: RecordingMatch) {
  const marker = workout.notes?.match(deviceMarker)?.[2]
  let matches = sessions
  if (marker) {
    const start = Date.parse(marker)
    matches = sessions.filter(s => Math.abs(Date.parse(s.startTime) - start) <= 5000)
      .sort((a,b) => Math.abs(Date.parse(a.startTime) - start) - Math.abs(Date.parse(b.startTime) - start))
    if (!matches.length) throw new Error("This file doesn’t match the original start time. Choose a file within 5 seconds.")
  } else {
    matches = matches.filter(s => s.date === workout.date)
    if (!matches.length) throw new Error("This file is from a different date. Choose a file from " + workout.date + ".")
    matches = matches.filter(s => s.sport === workout.sport)
    if (!matches.length) throw new Error("This file is for a different activity. Check the sport and try again.")
    const seconds = workout.durationSeconds
    if (!seconds) throw new Error("Add the duration to your workout before attaching a file.")
    matches = matches.filter(s => Math.abs(s.durationSeconds - seconds) <= Math.max(120, seconds * 0.1))
    if (!matches.length) throw new Error("The duration differs by more than 10% and 2 minutes. Check the workout time.")
    if (matches.length > 1) throw new Error("More than one activity matches. Choose a file with just this session.")
  }
  if (!matches[0].recording) throw new Error("This file has no usable recording for this workout.")
  return matches[0].recording
}
