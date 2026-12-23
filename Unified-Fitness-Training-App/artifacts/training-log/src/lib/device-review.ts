import type { LiftSessionInput, RunInput, TrainingActivityInput } from "@workspace/api-client-react"
import { metersToMiles, usesMeters } from "@workspace/planning"
import { deviceNames, metersPerMile, type DeviceProvider, type DeviceSession } from "./device-import.ts"
import { sportsPayload } from "./edit-session.ts"
import { formatUuid } from "./uuid.ts"

export type ReviewRow = DeviceSession & {
  clientSessionId: string
  duplicate?: string
  selected: boolean
  saved?: boolean
}

type Logged = {
  date: string
  sport: string
  clientSessionId: string | null
  durationSeconds: number | null
  distanceMiles?: number | null
  notes?: string | null
}

// One key per recorded start, even if the same activity is exported as both
// FIT and GPX. API pulls use their persistent provider ID, even after an edit.
const recordedStart = (session: DeviceSession) =>
  new Date(session.startTime).toISOString().slice(0, 19) + "Z"

async function importId(provider: DeviceProvider, session: DeviceSession) {
  const key = session.sourceId ? provider + "/" + session.sourceId : "file/" + recordedStart(session)
  // UUID v5 with the standard URL namespace. The UUID is an idempotency key,
  // never a credential. The log's unique indexes also protect concurrent saves.
  const namespace = [0x6b, 0xa7, 0xb8, 0x11, 0x9d, 0xad, 0x11, 0xd1, 0x80, 0xb4, 0x00, 0xc0, 0x4f, 0xd4, 0x30, 0xc8]
  const input = Uint8Array.from([...namespace, ...new TextEncoder().encode("urn:training-log:device:" + key)])
  const hash = crypto.subtle
    ? new Uint8Array(await crypto.subtle.digest("SHA-1", input))
    : (await import("./import-digest.ts")).importDigest(input)
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  return formatUuid(hash)
}

export function storedMiles(session: DeviceSession) {
  const { sport, activityDetail, distanceMeters } = session
  if (!distanceMeters || sport === "strength" || sport === "mobility" || sport === "conditioning") return null
  if (sport && usesMeters(sport, activityDetail)) return metersToMiles(distanceMeters) || null
  return Number((distanceMeters / metersPerMile).toFixed(2)) || null
}

export function canImport(row: ReviewRow) {
  return !row.duplicate && !row.saved && !!row.sport &&
    (row.sport !== "run" || !!storedMiles(row)) && (row.sport !== "sports" || !!row.sportType)
}

// Older and Strava records have no device timestamp. Treat a matching summary
// as a possible duplicate and let the user confirm distinct, identical workouts.
export function possibleMatch(row: ReviewRow, history: Logged[]) {
  return !row.duplicate && history.some(logged =>
    logged.sport === row.sport && logged.date === row.date &&
    logged.durationSeconds === row.durationSeconds &&
    (logged.distanceMiles ?? null) === storedMiles(row))
}

export async function reviewSessions(provider: DeviceProvider, sessions: DeviceSession[], history: Logged[]) {
  const ids = new Set(history.map(row => row.clientSessionId))
  const starts = new Set(history.map(row => row.notes?.match(/^Imported from (?:Garmin|COROS) · (\S+)/)?.[1]))
  const reviewed: ReviewRow[] = []
  const keys = await Promise.all(sessions.map(session => importId(provider, session)))
  const batchIds = new Set<string>()
  const batchStarts = new Set<string>()
  for (const [index, session] of sessions.entries()) {
    const clientSessionId = keys[index]
    const start = recordedStart(session)
    const duplicate = ids.has(clientSessionId) || starts.has(start) ? "Already in your log"
      : batchIds.has(clientSessionId) || batchStarts.has(start) ? "Repeated in this batch" : undefined
    batchIds.add(clientSessionId)
    batchStarts.add(start)
    const row = { ...session, clientSessionId, duplicate, selected: false }
    row.selected = canImport(row) && !possibleMatch(row, history)
    reviewed.push(row)
  }
  return reviewed
}

export type ImportEntry = { kind: "run"; body: RunInput } |
  { kind: "strength"; body: LiftSessionInput } | { kind: "activity"; body: TrainingActivityInput }

const optionalInt = (value?: number) =>
  value != null && value > 0 && value <= 2147483647 ? Math.round(value) : undefined

export function logEntry(provider: DeviceProvider, row: ReviewRow): ImportEntry {
  if (!canImport(row) || !row.sport) throw new Error("Choose a valid activity before importing.")
  const { clientSessionId, date, durationSeconds, sport } = row
  const name = row.name?.trim().slice(0, 120)
  const notes = ["Imported from " + deviceNames[provider] + " · " + recordedStart(row), name].filter(Boolean).join("\n")
  const common = { clientSessionId, date, durationSeconds, notes }
  if (sport === "strength") {
    return { kind: "strength", body: { ...common, name: name || deviceNames[provider] + " strength", exercises: [] } }
  }
  if (sport === "run") {
    return { kind: "run", body: {
      ...common, distanceMiles: storedMiles(row)!, type: /trail/i.test(row.sportLabel) ? "Trail" : "Other",
      treadmill: !!row.treadmill, avgHr: optionalInt(row.avgHr), maxHr: optionalInt(row.maxHr),
      elevationGainFeet: optionalInt((row.elevationMeters ?? 0) / 0.3048),
    } }
  }
  return { kind: "activity", body: {
    ...common, activityType: sport, durationMinutes: Math.max(1, Math.round(durationSeconds / 60)),
    ...(sport === "sports" && sportsPayload(row)),
    ...(row.activityDetail && { activityDetail: row.activityDetail }),
    distanceMiles: storedMiles(row),
  } }
}
