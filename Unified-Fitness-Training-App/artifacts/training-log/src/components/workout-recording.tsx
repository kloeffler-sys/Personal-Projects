import { useEffect, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { getGetRunQueryKey, type Run } from "@workspace/api-client-react"
import { invalidateTraining } from "@/lib/invalidate-training"
import { WorkoutPattern } from "./workout-pattern"
import { Link } from "wouter"
import { FileUp, Loader2 } from "lucide-react"
import { deviceNames, type DeviceProvider, type WorkoutRecording } from "@workspace/devices"
import { Button } from "@/components/ui/button"
import { type RecordingResponse, getRecording, recordingKey, saveRecording } from "@/lib/recording-api"
import { matchFile, readDeviceFile, type RecordingMatch } from "@/lib/device-import"
import type { EditKind } from "@/lib/edit-session"
import { formatWorkoutDuration as clock } from "@/lib/workout-duration"
import { unitsFor, type SportUnits } from "@/lib/recording-plot"
import { WorkoutGraphs } from "./workout-graphs"
import { panel } from "@/workout/shared"

type Props = RecordingMatch & SportUnits & {
  id: number; kind: EditKind; provider?: string; run?: Run | null
  avgHr?: number | null; maxHr?: number | null; elevationGainFeet?: number | null
}

function MoreStats({ workout, recording }: { workout: Props; recording?: WorkoutRecording }) {
  const s = recording?.stats
  const stats: [string, number | undefined | null, string][] = [
    ["Avg heart rate", workout.avgHr ?? s?.averageHeartRate, "bpm"],
    ["Max heart rate", workout.maxHr ?? s?.maxHeartRate, "bpm"],
    ["Moving time", s?.movingSeconds, ""], ["Elapsed time", s?.elapsedSeconds, ""],
    ["Ascent", workout.elevationGainFeet ?? (s?.elevationGain != null ? s.elevationGain / 0.3048 : null), "ft"],
    ["Descent", s?.elevationLoss != null ? s.elevationLoss / 0.3048 : null, "ft"],
    ["Avg cadence", s?.averageCadence, unitsFor(workout).cadence],
    ["Avg power", s?.averagePower, "W"], ["Max power", s?.maxPower, "W"], ["Calories", s?.calories, "kcal"],
  ]
  if (!stats.some(([,n]) => n != null)) return null
  return <details className={panel + " group px-4"}>
    <summary className="cursor-pointer py-3.5 text-sm font-semibold">More stats</summary>
    <dl className="grid grid-cols-2 gap-4 border-t py-4 sm:grid-cols-3 lg:grid-cols-5">
      {stats.map(([title,value,unit]) => value != null && <div key={title}>
        <dt className="text-xs text-muted-foreground">{title}</dt>
        <dd className="font-mono font-semibold">{unit ? Math.round(value) : clock(Math.round(value))} <span className="font-sans text-xs font-normal text-muted-foreground">{unit}</span></dd>
      </div>)}
    </dl>
  </details>
}

function AttachFile({ workout }: { workout: Props }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  async function attach(file: File) {
    setError("")
    setBusy(true)
    try {
      if (!/\.(fit|tcx)$/i.test(file.name)) throw new Error("Choose a FIT or TCX activity file.")
      const recording = matchFile(await readDeviceFile(file), workout)
      const saved = await saveRecording(workout.kind, workout.id, recording)
      client.setQueryData(recordingKey(workout.kind, workout.id), saved)
    } catch (error) {
      setError(error instanceof Error ? error.message : "Couldn’t add the recording. Try again.")
    } finally { setBusy(false) }
  }
  return <div>
    <input hidden ref={input} aria-label="Choose activity file" type="file" accept=".fit,.tcx" onChange={e => {
      const file = e.target.files?.[0]
      e.target.value = ""
      if (file) void attach(file)
    }} />
    <button className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-action-selected hover:underline" disabled={busy}
      onClick={() => input.current?.click()}><FileUp className="size-4" />{busy ? "Adding file…" : "Add activity file"}</button>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>
}

export function RecordingSection(workout: Props) {
  const { kind, id, sport, distanceUnit } = workout
  const [loading, setLoading] = useState<DeviceProvider>()
  const query = useQuery<RecordingResponse>({
    queryKey: recordingKey(kind,id), enabled: workout.provider !== "Strava", retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    staleTime: q => q.state.data?.status === "ready" ? Infinity : 0,
    queryFn: ({ signal }) => getRecording(kind,id,signal,setLoading),
  })
  const result = query.data
  const client = useQueryClient()
  const applied = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (kind !== "run" || result?.status !== "ready" || !result.runUpdatedAt || applied.current === result.runUpdatedAt) return
    applied.current = result.runUpdatedAt
    invalidateTraining(client)
    void client.invalidateQueries({ queryKey: getGetRunQueryKey(id) })
  }, [kind, id, client, result])
  if (workout.provider === "Strava") return <MoreStats workout={workout} />
  const provider = result?.provider ?? loading
  const name = provider && provider !== "file" ? deviceNames[provider] : workout.provider
  const recording = result?.status === "ready" ? result.recording : undefined
  const detection = result?.status === "ready" ? result.detection : null
  const status = result?.status
  const unavailable = status === "not_connected" || status === "needs_reconnect"
  return <>
    {detection && <WorkoutPattern detection={detection} run={workout.run} />}
    <MoreStats workout={workout} recording={recording} />
    {recording ? <WorkoutGraphs detection={detection} recording={recording} sport={sport} distanceUnit={distanceUnit} /> :
      query.isFetching ? <div role="status" className={panel + " flex h-56 items-center justify-center gap-2 text-sm text-muted-foreground"}>
        <Loader2 className="size-4 animate-spin" />{loading ? "Getting your graphs from " + deviceNames[loading] + "…" : "Checking for graphs…"}
      </div> :
      <div className={status === "not_from_watch" ? "" : panel + " p-4 text-sm"}>
        {unavailable ? <Link className="font-semibold text-action-selected hover:underline" href="/settings/connected-apps">Connect {name} to load graphs</Link>
          : status === "none" ? <p>This workout has no recording.</p>
          : status === "limit" ? <p>COROS limits downloads. Try again tomorrow.</p>
          : status !== "not_from_watch" && <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="alert">{name ? "Couldn't reach " + name + "." : "Couldn’t load graphs."}</p>
            <Button variant="outline" onClick={() => void query.refetch()}>Try again</Button>
          </div>}
        {(unavailable || status === "none" || status === "not_from_watch") && <AttachFile workout={workout} />}
      </div>}
  </>
}
