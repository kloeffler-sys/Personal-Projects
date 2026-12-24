import { z } from "zod"
import { sessionFetch } from "@workspace/api-client-react"
import { deviceReviewSchema, deviceSessionSchema, type DeviceProvider, type DeviceSession, type ReviewAction } from "@workspace/devices"
import { deviceStatusSchema } from "./device-status"

// Show local, actionable messages. Never expose provider responses or credentials in UI errors.
async function request(path: string, body?: unknown, signal?: AbortSignal) {
  const response = await sessionFetch("/api/devices/" + path, {
    cache: "no-store", signal,
    ...(body !== undefined && {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }),
  })
  if (!response.ok) throw new Error("Device request failed")
  return response
}

export const statusQuery = (lastImport: () => number | undefined) => ({
  queryKey: ["device-status"],
  queryFn: async ({ signal }: { signal: AbortSignal }) => {
    const after = lastImport()
    const path = after == null ? "status" : "status?after=" + after
    return deviceStatusSchema.parse(await (await request(path, undefined, signal)).json())
  },
  retry: false,
})

export const reviewQuery = {
  queryKey: ["device-review"],
  queryFn: async ({ signal }: { signal: AbortSignal }) => {
    const response = await request("review", undefined, signal)
    return z.object({ items: z.array(deviceReviewSchema) }).parse(await response.json()).items
  },
  retry: false,
}

export async function syncWatch(provider: DeviceProvider, foreground: boolean) {
  const response = await request(provider + "/sync", foreground ? { foreground: true } : {})
  return z.object({ added: z.array(z.string()), skipped: z.boolean().optional() }).parse(await response.json())
}

export async function resolveReview(id: number, action: ReviewAction) {
  await request("review/" + id, action)
}

export async function previewWatch(provider: DeviceProvider) {
  const response = await request(provider + "/preview", {})
  return z.object({ activities: z.array(deviceSessionSchema) }).parse(await response.json()).activities
}

export async function importWatch(provider: DeviceProvider, session: DeviceSession) {
  const response = await request(provider + "/import", { session: deviceSessionSchema.parse(session) })
  return z.object({ added: z.boolean() }).parse(await response.json()).added
}

export async function connectWatch(provider: DeviceProvider, key?: string) {
  const response = await request(provider + "/connect", provider === "garmin" ? { key } : {})
  if (provider === "coros") {
    const { url } = z.object({ url: z.string().url().startsWith("https://") }).parse(await response.json())
    window.location.assign(url)
  }
}

export async function disconnectWatch(provider: DeviceProvider) {
  const response = await request(provider + "/disconnect", {})
  return z.object({ warning: z.string().optional() }).parse(await response.json()).warning
}
