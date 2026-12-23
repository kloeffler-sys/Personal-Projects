import { sessionFetch } from "@workspace/api-client-react"
import { useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Check, LoaderCircle, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { deviceNames, deviceSport, type DeviceSession, type DeviceProvider } from "@/lib/device-import"

export function DeviceSync({ provider, onPreview }: {
  provider: DeviceProvider; onPreview: (sessions: DeviceSession[]) => void
}) {
  const root = "/api/devices/" + provider + "/"
  const label = deviceNames[provider]
  const key = useRef<HTMLInputElement>(null)
  const [enterKey, setEnterKey] = useState(false)
  const [busy, setBusy] = useState("")
  const [message, setMessage] = useState(() =>
    provider === "coros" && new URLSearchParams(location.search).get("coros") === "failed"
      ? "Authorization didn’t finish. Connect again or choose an activity file." : "")
  const status = useQuery({
    queryKey: ["device-connection", provider],
    queryFn: async () => {
      const response = await sessionFetch(root + "status")
      if (!response.ok) throw new Error()
      return (await response.json()).connected === true
    },
    retry: false,
  })

  async function request(action: "connect" | "preview" | "disconnect") {
    setBusy(action)
    setMessage("")
    try {
      const body = action === "connect" && key.current ? { key: key.current.value.trim() } : {}
      if (key.current) key.current.value = ""
      const response = await sessionFetch(root + action, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      })
      const data = await response.json()
      if (!response.ok) {
        if (response.status === 409) await status.refetch()
        setMessage(data.error || "Connection failed. Try again.")
      } else if (action === "preview") {
        const activities: (Omit<DeviceSession, "sport"> & { parentSport?: string })[] = data.activities
        if (activities.length) onPreview(activities.map(({ parentSport, ...row }) => ({
          ...row, ...deviceSport(parentSport ?? row.sportLabel, parentSport && row.sportLabel),
        })))
        else setMessage("No activities found in the last seven days.")
      } else if (action === "connect" && provider === "coros") {
        location.assign(data.url)
      } else {
        setEnterKey(false)
        await status.refetch()
        if (data.warning) setMessage(data.warning)
      }
    } catch {
      setMessage("Couldn’t reach the connection service. Try again or use an activity file.")
    } finally {
      setBusy("")
    }
  }

  const pending = status.isLoading || Boolean(busy)
  return <div className="space-y-3">
    <p className="leading-relaxed text-muted-foreground">Review up to 10 recent activities from the past 7 days. Only your selections go into the log.</p>
    {status.data ? <>
      <p className="flex items-center gap-1.5 text-xs font-medium text-success-foreground"><Check className="size-4" />Connected for this session · up to 24 hours</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={pending} onClick={() => request("preview")}>
          <RefreshCw className={busy === "preview" ? "size-4 animate-spin" : "size-4"} /> Review activities
        </Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => request("disconnect")}>Disconnect {label}</Button>
      </div>
    </> : enterKey ? <form className="space-y-2" onSubmit={e => { e.preventDefault(); void request("connect") }}>
      <label className="block space-y-1 text-sm">Garmin personal API key
        <Input ref={key} autoFocus type="password" required maxLength={4096} autoComplete="off" spellCheck={false} />
      </label>
      <p className="text-xs leading-relaxed text-muted-foreground">For personal use on your own tracker.
        {" "}<a className="font-medium text-primary underline" href="https://developer.garmin.com/gc-developer-program/personal/personal-faq/" target="_blank" rel="noreferrer">Get a key from Garmin</a>.
        The server exchanges it for a temporary token and discards the key.</p>
      <div className="flex gap-2">
        <Button size="sm" disabled={pending}>{busy && <LoaderCircle className="size-4 animate-spin" />}Connect with key</Button>
        <Button size="sm" type="button" variant="ghost" disabled={pending} onClick={() => { setEnterKey(false); setMessage("") }}>Cancel</Button>
      </div>
    </form> : <Button size="sm" variant="outline" disabled={pending}
      onClick={() => provider === "garmin" ? setEnterKey(true) : request("connect")}>
      {busy && <LoaderCircle className="size-4 animate-spin" />}Connect {label}
    </Button>}
    {status.isError && <p className="text-xs text-muted-foreground">Account status unavailable. File imports are still available.</p>}
    {message && <p role="status" className="text-xs font-medium">{message}</p>}
  </div>
}
