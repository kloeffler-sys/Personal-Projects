import { useEffect, useRef, useState } from "react"
import { AlertCircle, CheckCircle2, LoaderCircle, RefreshCw } from "lucide-react"
import { deviceNames, type DeviceSession, type DeviceProvider } from "@workspace/devices"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { connectWatch, disconnectWatch, previewWatch } from "@/lib/device-api"
import { corosOrigin, lastChecked, reconnectLabel, syncWait, type Connection } from "@/lib/device-status"
import { useDeviceSync } from "./device-sync-provider"

const reviewHint = "For workouts from the past seven days, choose Review activities."

function Connected({ connection, busy, request }: {
  connection: Connection
  busy: string
  request: (action: "sync" | "preview") => void
}) {
  const [, tick] = useState(0)
  const wait = syncWait(connection)
  useEffect(() => {
    const handle = window.setTimeout(() => tick(n => n + 1), Math.min(60_000, wait || 60_000))
    return () => window.clearTimeout(handle)
  })
  const { errorCode, nextAttempt, provider } = connection
  const retry = nextAttempt && new Date(nextAttempt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
  return <>
    {errorCode
      ? <p role="status" className="flex items-start gap-2 text-sm">
          <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
          Couldn’t reach {deviceNames[provider]}. {retry ? "Trying again at " + retry + "." : "Trying again soon."}
        </p>
      : <p className="flex items-center gap-1.5 text-xs font-medium text-success-foreground">
          <CheckCircle2 aria-hidden className="size-4 shrink-0" />
          Syncing automatically · {lastChecked(connection.lastAttempt)}
        </p>}
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={!!busy || wait > 0} className="h-11 flex-1 gap-2 px-3 sm:flex-none sm:px-4"
        onClick={() => request("sync")}>
        <RefreshCw aria-hidden className={busy === "sync" ? "size-4 animate-spin" : "size-4"} />
        {busy === "sync" ? "Syncing…" : "Sync now"}
      </Button>
      <Button variant="outline" className="h-11 flex-1 px-3 sm:flex-none sm:px-4"
        disabled={!!busy} onClick={() => request("preview")}>
        {busy === "preview" ? "Checking…" : "Review activities"}
      </Button>
    </div>
    {!!wait && !errorCode && <p className="text-xs text-muted-foreground">Sync now is available two minutes after the last check.</p>}
  </>
}

type Action = "connect" | "preview" | "disconnect" | "sync"

export function DeviceSync({ provider, onPreview }: {
  provider: DeviceProvider
  onPreview: (sessions: DeviceSession[]) => Promise<void>
}) {
  const { status, failed, refresh, syncing, syncNow } = useDeviceSync()
  const connection = status?.connections.find(c => c.provider === provider)
  const reconnect = connection?.status === "needs_reconnect"
  const label = deviceNames[provider]
  const key = useRef<HTMLInputElement>(null)
  const [enterKey, setEnterKey] = useState(false)
  const [action, setAction] = useState<Action | null>(null)
  const [message, setMessage] = useState(() => {
    if (provider !== "coros") return ""
    const result = new URLSearchParams(location.search).get("coros")
    if (result === "failed") return "Authorization didn’t finish. Connect again or choose an activity file."
    return result === "connected" ? reviewHint : ""
  })
  const busy = action ?? (syncing.includes(provider) ? "sync" : "")

  async function request(next: Action) {
    if (action || (busy && next !== "disconnect")) return
    setAction(next)
    setMessage("")
    try {
      if (next === "sync" && connection) {
        await syncNow(connection)
      } else if (next === "preview") {
        const activities = await previewWatch(provider)
        if (activities.length) await onPreview(activities)
        else setMessage("No new activities found in the last seven days.")
      } else if (next === "disconnect") {
        const warning = await disconnectWatch(provider)
        setMessage(warning || "Disconnected. Imported workouts stay in your log.")
        setEnterKey(false)
        await refresh()
      } else if (next === "connect") {
        const value = key.current?.value.trim()
        if (key.current) key.current.value = ""
        await connectWatch(provider, value)
        if (provider === "garmin") {
          setEnterKey(false)
          setMessage(reviewHint)
          await refresh()
        }
      }
    } catch {
      if (next === "connect" && provider === "garmin") setMessage("Couldn’t connect to Garmin. Check your key and try again.")
      else if (next === "disconnect") setMessage("Couldn’t confirm the disconnect. Check the connection and try again.")
      else setMessage("Couldn’t complete the request. Try again or import an activity file.")
      await refresh()
    } finally {
      setAction(null)
    }
  }

  if (!status) return failed
    ? <div className="space-y-2">
        <p className="text-muted-foreground">Couldn’t check the connection. File imports are still available.</p>
        <Button variant="outline" className="h-11" onClick={() => refresh()}>Try again</Button>
      </div>
    : <p className="text-muted-foreground">Checking connection…</p>

  return <div className="space-y-3">
    {provider === "coros" && <p className="text-muted-foreground">When you open a workout, UFT downloads its activity file to draw your graphs.</p>}
    {reconnect && <p className="flex items-center gap-2 font-semibold">
      <AlertCircle aria-hidden className="size-4 shrink-0" />{reconnectLabel(provider)}
    </p>}
    {connection && !reconnect ? <Connected connection={connection} busy={busy} request={request} /> : <>
      {!reconnect && <p className="leading-relaxed text-muted-foreground">
        New workouts sync automatically about every 15 minutes while the app is running on your Mac.
      </p>}
      {provider === "coros" && location.origin !== corosOrigin
        ? <p className="rounded-lg bg-muted p-3 leading-relaxed">
            Open <span className="whitespace-nowrap font-mono text-xs">{corosOrigin}</span> on your Mac and connect COROS in Settings → Connected apps. Workouts will sync to this account on all your devices.
          </p>
        : enterKey ? <form className="space-y-3" onSubmit={e => { e.preventDefault(); void request("connect") }}>
            <label className="block space-y-1.5 font-medium">Garmin personal API key
              <Input ref={key} autoFocus required className="h-11" type="password" maxLength={4096} autoComplete="off" spellCheck={false} />
            </label>
            <p className="text-xs leading-relaxed text-muted-foreground">Your key is stored encrypted on the computer running this app, so workouts can sync automatically. Disconnect to delete it.</p>
            <p className="text-xs leading-relaxed text-muted-foreground">Keys expire after up to one year. Garmin emails you about a week before yours expires.</p>
            <a className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-2"
              href="https://developer.garmin.com/gc-developer-program/personal/personal-faq/" target="_blank" rel="noreferrer">Get a key from Garmin</a>
            <div className="flex gap-2">
              <Button className="h-11" disabled={!!busy}>{busy && <LoaderCircle className="size-4 animate-spin" />}Connect with key</Button>
              <Button className="h-11" type="button" variant="ghost" disabled={!!busy} onClick={() => { setEnterKey(false); setMessage("") }}>Cancel</Button>
            </div>
          </form>
        : <Button className="h-11" variant={reconnect ? "default" : "outline"} disabled={!!busy}
            onClick={() => provider === "garmin" ? setEnterKey(true) : request("connect")}>
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            {reconnect ? provider === "garmin" ? "Enter new key" : "Reconnect COROS" : "Connect " + label}
          </Button>}
    </>}
    {message && <p role="status" className="text-sm font-medium">{message}</p>}
    {connection && !enterKey && <div>
      <Button variant="ghost" className="-ml-3 h-11 px-3 text-muted-foreground" disabled={!!action}
        onClick={() => request("disconnect")}>Disconnect {label}</Button>
    </div>}
  </div>
}
