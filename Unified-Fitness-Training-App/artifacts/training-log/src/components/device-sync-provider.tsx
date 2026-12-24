import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useLocation, useSearch } from "wouter"
import { ChevronRight, Watch } from "lucide-react"
import type { DeviceProvider } from "@workspace/devices"
import { useToast } from "@/hooks/use-toast"
import { reviewQuery, statusQuery, syncWatch } from "@/lib/device-api"
import { connectedAppsPath, deferWatchRefresh, deviceNotice, newWatchEntries, syncToast, syncWait, type Connection, type DeviceStatus } from "@/lib/device-status"
import { checkReached } from "@/lib/goal-notice"
import { invalidateTraining } from "@/lib/invalidate-training"
import { useWorkout } from "@/workout/context"

type SyncState = {
  status?: DeviceStatus
  failed: boolean
  syncing: DeviceProvider[]
  refresh: () => Promise<unknown>
  syncNow: (connection: Connection) => Promise<void>
}

const SyncContext = createContext<SyncState | null>(null)

export function useDeviceSync() {
  const state = useContext(SyncContext)
  if (!state) throw new Error("DeviceSyncProvider is missing")
  return state
}

// Mount once inside the signed-in athlete's query cache. A timer or another
// device can change the training log without this browser initiating a sync.
export function DeviceSyncProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const { toast } = useToast()
  const [path] = useLocation()
  const { workout } = useWorkout()
  const defer = deferWatchRefresh(path, useSearch(), !!workout)
  const quiet = useRef(defer)
  const mounted = useRef(false)
  const applied = useRef<DeviceStatus | undefined>(undefined)
  const query = useMemo(() => statusQuery(() => applied.current?.latestImportAt), [])
  const checking = useRef(new Set<DeviceProvider>())
  const [syncing, setSyncing] = useState<DeviceProvider[]>([])
  const { data: status, isError, refetch } = useQuery({
    ...query, refetchInterval: 60_000, refetchOnWindowFocus: false, refetchIntervalInBackground: false,
  })

  useLayoutEffect(() => { quiet.current = defer }, [defer])
  useEffect(() => {
    if (!status) return
    const previous = applied.current
    if (!previous) applied.current = status
    else if (!defer && previous.revision !== status.revision) {
      // Sync, manual watch imports and resolved reviews all refresh this status.
      // Advance only after an active workout/editor has released the log.
      applied.current = status
      invalidateTraining(client)
      checkReached(client, ...newWatchEntries(previous, status))
    }
  }, [client, status, defer])

  useEffect(() => {
    if (status?.reviewCount) void client.invalidateQueries({ queryKey: reviewQuery.queryKey })
  }, [client, status?.reviewCount, status?.revision])

  const sync = useCallback(async (connections: Connection[], foreground: boolean) => {
    const due = connections.filter(c => c.status === "active" && !syncWait(c) && !checking.current.has(c.provider))
    if (!due.length) return
    for (const c of due) checking.current.add(c.provider)
    setSyncing([...checking.current])
    try {
      const results = await Promise.allSettled(due.map(async ({ provider }) => ({
        provider, ...await syncWatch(provider, foreground),
      })))
      if (!mounted.current) return
      // A successful check can also queue work for review or request reconnection.
      await refetch()
      const title = syncToast(results.flatMap(r => r.status === "fulfilled" ? [r.value] : []))
      if (title && mounted.current && !quiet.current && !document.hidden) toast({ title })
      if (!foreground && results.some(r => r.status === "rejected")) throw new Error("Sync failed")
    } finally {
      for (const c of due) checking.current.delete(c.provider)
      if (mounted.current) setSyncing([...checking.current])
    }
  }, [refetch, toast])

  useEffect(() => {
    mounted.current = true
    async function foreground() {
      if (document.hidden || !navigator.onLine) return
      try {
        // Focus and visibilitychange often arrive together. Share their status request.
        const current = await client.fetchQuery({ ...query, staleTime: 1_000 })
        if (mounted.current && !document.hidden) await sync(current.connections, true)
      } catch {
        // Background checks are silent. Settings shows the connection status and retry action.
      }
    }
    void foreground()
    document.addEventListener("visibilitychange", foreground)
    window.addEventListener("focus", foreground)
    window.addEventListener("online", foreground)
    return () => {
      mounted.current = false
      document.removeEventListener("visibilitychange", foreground)
      window.removeEventListener("focus", foreground)
      window.removeEventListener("online", foreground)
    }
  }, [client, query, sync])

  return <SyncContext.Provider value={{ status, failed: isError, syncing, refresh: refetch, syncNow: c => sync([c], false) }}>
    {children}
  </SyncContext.Provider>
}

export function WatchNotice() {
  const { status } = useDeviceSync()
  const notice = deviceNotice(status)
  if (!notice) return null
  return <Link href={connectedAppsPath}
    className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-muted">
    <Watch aria-hidden className="size-4 shrink-0 text-action-selected" />
    {notice}
    <ChevronRight aria-hidden className="ml-auto size-4 shrink-0 text-muted-foreground" />
  </Link>
}
