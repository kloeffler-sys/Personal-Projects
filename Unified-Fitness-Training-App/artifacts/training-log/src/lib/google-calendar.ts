import { sessionFetch } from "@workspace/api-client-react"
import { z } from "zod"

const timestamp = z.string().datetime({ offset: true }).nullable()
const status = z.object({
  configured: z.boolean(), local: z.boolean(),
  status: z.enum(["active", "disconnected", "needs_reconnect", "calendar_missing"]),
  timeZone: z.string().nullable(),
  lastSuccess: timestamp, lastChanged: timestamp, nextAttempt: timestamp,
  errorCode: z.string().nullable(), syncing: z.boolean(), count: z.number().int().nonnegative(),
  missing: z.array(z.object({ planId: z.number().int().positive(), count: z.number().int().positive(), shared: z.boolean() })),
})
export type GoogleCalendarStatus = z.infer<typeof status>

async function request(path: string, body?: object, signal?: AbortSignal) {
  const response = await sessionFetch("/api/google-calendar/" + path, {
    cache: "no-store", signal,
    ...(body && {
      method: path === "time-zone" ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }),
  })
  if (!response.ok) throw new Error("Calendar request failed")
  return response.json()
}

export const googleCalendarQuery = {
  queryKey: ["google-calendar"],
  queryFn: async ({ signal }: { signal: AbortSignal }) => status.parse(await request("status", undefined, signal)),
  retry: false,
  staleTime: 30_000,
}

export async function connectCalendar(timeZone: string) {
  const { url } = z.object({ url: z.string().url() }).parse(await request("connect", { timeZone }))
  if (new URL(url).origin !== "https://accounts.google.com") throw new Error("Invalid sign-in address")
  window.location.assign(url)
}

export async function disconnectCalendar(remove: boolean) {
  const result = await request("disconnect", { remove })
  return z.object({ warning: z.boolean() }).parse(result)
}

export const syncCalendar = () => request("sync", {})
export const changeCalendarZone = (timeZone: string) => request("time-zone", { timeZone })

export function zoneName(zone: string) {
  return zone.split("/").at(-1)!.replaceAll("_", " ")
}

export function lastChange(at: string, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(at)) / 60_000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return minutes + " min ago"
  if (minutes < 1440) return Math.floor(minutes / 60) + " hr ago"
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}
