import { useEffect, useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { getGetDashboardQueryKey, getGetRunStatsQueryKey, getListRunsQueryKey } from "@workspace/api-client-react"
import { ArrowUpRight, CheckCircle2, Download, Loader2, RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useToast } from "@/hooks/use-toast"

// The API proxy is mounted at /api even when the UI has a path prefix.
const api = "/api/strava"
const statusKey = ["stravaStatus"] as const
const actionStyle = "w-full gap-2 rounded-lg bg-[#fc4c02] font-semibold text-black hover:bg-[#ff6c2e] sm:w-auto"

type StravaStatus = { connected: boolean; configured: boolean; athleteName?: string | null }
type ImportResult = { imported: number; skipped: number; message: string }

async function fetchStravaStatus(): Promise<StravaStatus> {
  const response = await fetch(`${api}/status`)
  if (!response.ok) throw new Error("Couldn’t check the Strava connection.")
  return response.json()
}

async function importStravaRuns(days: number): Promise<ImportResult> {
  const response = await fetch(`${api}/import?days=${days}`, { method: "POST" })
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string }
    throw new Error(body.error ?? "Couldn’t import runs. Try again shortly.")
  }
  return response.json()
}

async function disconnectStrava() {
  const response = await fetch(`${api}/disconnect`, { method: "DELETE" })
  if (!response.ok) throw new Error("Couldn’t disconnect Strava. Try again shortly.")
}

export function StravaCard() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [importDays, setImportDays] = useState(90)
  const status = useQuery({ queryKey: statusKey, queryFn: fetchStravaStatus, retry: false })
  const { connected, configured, athleteName } = status.data ?? {}

  useEffect(() => {
    const url = new URL(window.location.href)
    const result = url.searchParams.get("strava")
    if (result === null || status.isFetching) return

    url.searchParams.delete("strava")
    window.history.replaceState(window.history.state, "", url)
    if (result === "connected" && connected && !status.isError) {
      toast({ title: "Strava connected", description: "Choose a date range to import runs." })
    } else if (result === "denied") {
      toast({ title: "Strava authorization canceled", description: "No changes were made." })
    } else if (result === "misconfigured") {
      toast({ title: "Strava setup required", description: "Check the server configuration before connecting.", variant: "destructive" })
    } else if (result === "error" || result === "connected") {
      toast({ title: "Couldn’t confirm the Strava connection", description: "Check your connection and try again.", variant: "destructive" })
    }
  }, [connected, status.isError, status.isFetching, toast])

  const importRuns = useMutation({
    mutationFn: importStravaRuns,
    onSuccess: data => {
      toast({ title: data.imported ? "Run import complete" : "No new runs", description: data.message })
      if (!data.imported) return
      for (const queryKey of [getListRunsQueryKey(), getGetDashboardQueryKey(), getGetRunStatsQueryKey(), ["calendar"], ["prsRuns"]]) {
        void queryClient.invalidateQueries({ queryKey })
      }
    },
    onError: error => toast({ title: "Import failed", description: error.message, variant: "destructive" }),
  })

  const disconnect = useMutation({
    mutationFn: disconnectStrava,
    onSuccess: () => {
      importRuns.reset()
      queryClient.setQueryData(statusKey, { configured, connected: false })
      toast({ title: "Strava disconnected", description: "Previously imported runs are still in your log." })
    },
    onError: error => toast({ title: "Disconnect failed", description: error.message, variant: "destructive" }),
  })

  const busy = importRuns.isPending || disconnect.isPending
  return (
    <Card className="min-w-0 rounded-2xl border-border/80">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 p-4 pb-3 sm:p-5 sm:pb-3">
        <div className="flex items-center gap-3">
          <div aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#fc4c02] text-xl font-extrabold text-white">S</div>
          <CardTitle className="text-lg">Strava</CardTitle>
        </div>
        {status.isLoading ? (
          <span role="status" className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />Checking connection
          </span>
        ) : status.isError ? (
          <Badge variant="outline" className="text-muted-foreground">Status unavailable</Badge>
        ) : connected ? (
          <Badge variant="outline" className="gap-1.5 border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="size-3.5" />Connected
          </Badge>
        ) : (
          <Badge variant="outline" className="text-muted-foreground">{configured ? "Not connected" : "Setup required"}</Badge>
        )}
      </CardHeader>
      <CardContent className="space-y-4 px-4 pb-4 text-sm sm:px-5 sm:pb-5">
        {status.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="alert" className="text-muted-foreground">Couldn’t check your Strava connection.</p>
            <Button type="button" variant="outline" className="gap-2" disabled={status.isFetching} onClick={() => status.refetch()}>
              <RefreshCw className="size-4" />Try again
            </Button>
          </div>
        ) : !status.isLoading && (
          <>
            {connected && athleteName?.trim() && (
              <p className="break-words text-muted-foreground">Connected as <strong className="font-semibold text-foreground">{athleteName}</strong></p>
            )}
            <p className="leading-relaxed text-muted-foreground">
              Import runs on demand. Strava runs you’ve already imported are skipped.
            </p>
            {!configured ? (
              <div className="rounded-xl border border-border bg-muted/50 p-3.5">
                <p className="font-medium">Strava isn’t set up on this server.</p>
                <p className="mt-1 text-muted-foreground">You can still log runs manually.</p>
                <details className="mt-2 text-xs leading-relaxed">
                  <summary className="cursor-pointer font-semibold">Server setup</summary>
                  <p className="mt-1 break-words text-muted-foreground">
                    Configure <code>STRAVA_CLIENT_ID</code> and <code>STRAVA_CLIENT_SECRET</code> on the API server, then restart it.
                    Use the local preview or the configured Replit domain.
                  </p>
                </details>
              </div>
            ) : !connected ? (
              <Button asChild className={actionStyle}>
                <a href={`${api}/auth`}>Connect with Strava<ArrowUpRight className="size-4" /></a>
              </Button>
            ) : (
              <div className="space-y-2">
                <label htmlFor="strava-import-days" className="block text-xs font-semibold">Import period</label>
                <div className="flex flex-col flex-wrap gap-2 sm:flex-row">
                  <select id="strava-import-days" value={importDays} disabled={busy}
                    onChange={event => { setImportDays(Number(event.target.value)); importRuns.reset() }}
                    className="h-10 min-w-0 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                    {[30, 60, 90].map(days => <option key={days} value={days}>Last {days} days</option>)}
                  </select>
                  <Button type="button" className={actionStyle} disabled={busy} onClick={() => importRuns.mutate(importDays)}>
                    {importRuns.isPending ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
                    {importRuns.isPending ? "Importing…" : "Import runs"}
                  </Button>
                </div>
                {importRuns.isError && <p role="alert" className="text-red-700 dark:text-red-300">{importRuns.error.message}</p>}
                {importRuns.isSuccess && <p role="status" className="text-muted-foreground">{importRuns.data.message}</p>}
              </div>
            )}
            {connected && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <p className="min-w-0 text-xs text-muted-foreground">Disconnecting keeps imported runs in your log.</p>
                <Button type="button" variant="outline" className="gap-2" disabled={busy} onClick={() => disconnect.mutate()}>
                  {disconnect.isPending && <Loader2 className="size-4 animate-spin" />}Disconnect
                </Button>
                {disconnect.isError && <p role="alert" className="w-full text-red-700 dark:text-red-300">{disconnect.error.message}</p>}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
