import { z } from "zod"
import {
  canImport, deviceNames, metersPerMile, reviewActionSchema, storedMiles,
  type DeviceProvider, type DeviceSession,
} from "@workspace/devices"

const timestamp = z.string().datetime({ offset: true }).nullable()
export const deviceStatusSchema = z.object({
  connections: z.array(z.object({
    provider: z.enum(["garmin", "coros"]),
    status: z.enum(["active", "needs_reconnect"]),
    lastAttempt: timestamp,
    lastSuccess: timestamp,
    nextAttempt: timestamp,
    errorCode: z.string().nullable(),
  })),
  reviewCount: z.number().int().nonnegative(),
  revision: z.string(),
  latestImportAt: z.number().int().nonnegative().optional(),
  imported: z.array(z.object({
    source: z.enum(["run", "lift", "activity"]),
    sourceId: z.number().int().positive(),
    importedAt: z.number().int().nonnegative(),
  })).optional(),
})
export type DeviceStatus = z.infer<typeof deviceStatusSchema>
export type Connection = DeviceStatus["connections"][number]

export function newWatchEntries(previous: DeviceStatus, current: DeviceStatus) {
  const after = previous.latestImportAt
  if (after == null || current.latestImportAt == null || current.latestImportAt <= after) return []
  return (current.imported ?? []).filter(row => row.importedAt > after)
}

export function syncWait(connection: Connection, now = Date.now()) {
  const cooldown = connection.lastAttempt ? Date.parse(connection.lastAttempt) + 120_000 : 0
  const retry = connection.errorCode && connection.nextAttempt ? Date.parse(connection.nextAttempt) : 0
  return Math.max(0, Math.max(cooldown, retry) - now)
}

export function lastChecked(at: string | null, now = Date.now()) {
  if (!at) return "Waiting for first check"
  const minutes = Math.floor((now - Date.parse(at)) / 60_000)
  if (minutes < 1) return "Last checked just now"
  if (minutes < 60) return `Last checked ${minutes} min ago`
  if (minutes < 1440) return `Last checked ${Math.floor(minutes / 60)} hr ago`
  return "Last checked " + new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

export function reconnectLabel(provider: DeviceProvider) {
  return provider === "garmin" ? "Garmin needs a new key" : "Reconnect COROS"
}

export function deviceNotice(status?: DeviceStatus) {
  const reconnect = status?.connections.find(connection => connection.status === "needs_reconnect")
  if (reconnect) return reconnectLabel(reconnect.provider)
  const count = status?.reviewCount
  if (count) return count === 1 ? "1 watch workout needs review" : `${count} watch workouts need review`
  return undefined
}

export function syncToast(results: { provider: DeviceProvider; added: string[] }[]) {
  const changed = results.filter(result => result.added.length)
  const count = changed.reduce((sum, result) => sum + result.added.length, 0)
  if (!count) return
  const names = changed.map(result => deviceNames[result.provider]).join(" and ")
  return count === 1 ? `Added from ${names}: ${changed[0].added[0]}` : `Added ${count} workouts from ${names}`
}

export function deferWatchRefresh(path: string, search: string, workout: boolean) {
  const params = new URLSearchParams(search)
  return workout || path.startsWith("/activities/") || path.endsWith("/new") || path.endsWith("/edit") ||
    path.startsWith("/templates/") || path === "/profile" || (path === "/progress" && params.get("tab") === "plans")
}

export function reviewAddition(row: DeviceSession, miles: string) {
  const { sport, activityDetail, sportType, sportName, sportSession } = row
  const needsMiles = sport === "run" && !storedMiles(row)
  if (needsMiles && !/^\d{0,5}(?:\.\d{1,2})?$/.test(miles)) return undefined
  const adjusted = needsMiles ? { ...row, distanceMeters: Number(miles) * metersPerMile } : row
  if (!canImport(adjusted)) return undefined
  const action = reviewActionSchema.safeParse({
    action: "add", sport, activityDetail, sportType, sportName, sportSession,
    ...(needsMiles && { distanceMiles: Number(miles) }),
  })
  return action.success ? action.data : undefined
}

export const connectedAppsPath = "/settings/connected-apps"
export const corosOrigin = "http://localhost:5173"
