import { detectionSchema, transientDetection, type DeviceProvider, type WorkoutDetection, type WorkoutRecording } from "@workspace/devices"
import { getTrainingProfile, sessionFetch } from "@workspace/api-client-react"
import type { EditKind } from "./edit-session"

export type RecordingResponse =
  | { status: "ready"; recording: WorkoutRecording; provider?: DeviceProvider | "file"; detection?: WorkoutDetection | null; runType?: string; runUpdatedAt?: string }
  | { status: "none" | "can_load" | "not_connected" | "needs_reconnect" | "not_from_watch" | "busy" | "limit" | "error"; provider?: DeviceProvider; retryAfter?: number }

export const recordingKey = (kind: EditKind, id: number) => ["recording", kind, id]
const path = (kind: EditKind, id: number) => "/api/devices/recordings/" + kind + "/" + id
export async function saveRecording(kind: EditKind, id: number, recording: WorkoutRecording) {
  // The original sensor stream stays on the device. If the profile is
  // unavailable, the API can still analyze the reduced recording later.
  const compute = transientDetection(recording)
  let detection: WorkoutDetection | undefined
  if (compute) {
    try { detection = detectionSchema.parse(compute((await getTrainingProfile()).maxHeartRate ?? null)) }
    catch { /* Saving a recording is independent of detecting a workout. */ }
  }
  const res = await sessionFetch(path(kind, id) + "/file", {
    method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ ...recording, detection }),
  })
  if (!res.ok) throw new Error("Couldn’t save the recording. Try again.")
  const saved: RecordingResponse = await res.json()
  if (saved.status !== "ready") throw new Error("Couldn’t save the recording. Try again.")
  return saved
}

// A page may be opened during a scheduled sync. Only retry a busy lease,
// never transport failures, credential errors or a provider's rate limit.
export async function getRecording(kind: EditKind, id: number, signal: AbortSignal,
  onLoad: (provider?: DeviceProvider) => void): Promise<RecordingResponse> {
  const url = path(kind, id)
  const response = await sessionFetch(url, { cache: "no-store", signal })
  if (!response.ok) throw new Error("Couldn’t check for graphs.")
  const saved: RecordingResponse = await response.json()
  if (saved.status !== "can_load") return saved
  onLoad(saved.provider)
  const until = Date.now() + 30_000
  while (!signal.aborted) {
    const res = await sessionFetch(url + "/load", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", cache: "no-store", signal })
    const result: RecordingResponse = await res.json()
    if (result.status !== "busy") {
      if (!res.ok && !["limit","needs_reconnect","not_connected","error"].includes(result.status)) throw new Error("Couldn’t load graphs.")
      return result
    }
    const ms = Math.max(1, result.retryAfter ?? 2) * 1000
    if (Date.now() + ms > until) return result
    await new Promise<void>(resolve => {
      const stop = () => { clearTimeout(timer); signal.removeEventListener("abort", stop); resolve() }
      const timer = setTimeout(stop, ms)
      signal.addEventListener("abort", stop, { once: true })
    })
  }
  throw signal.reason
}
