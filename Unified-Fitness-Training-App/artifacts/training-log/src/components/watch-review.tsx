import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Watch } from "lucide-react"
import { deviceNames, storedMiles, type DeviceReview, type ReviewAction } from "@workspace/devices"
import { DeviceReviewRow } from "@/components/device-review-row"
import { useDeviceSync } from "@/components/device-sync-provider"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { resolveReview, reviewQuery } from "@/lib/device-api"
import { reviewAddition } from "@/lib/device-status"

const reasons = {
  choose_activity: "Choose an activity",
  no_distance: "No distance",
  possible_duplicate: "Possible duplicate",
}

function ReviewItem({ item }: { item: DeviceReview }) {
  const { id, provider, pair, reason } = item
  const { refresh } = useDeviceSync()
  const client = useQueryClient()
  const [row, setRow] = useState(item.session)
  const [miles, setMiles] = useState("")
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const add = reviewAddition(row, miles)

  async function resolve(action: ReviewAction) {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      await resolveReview(id, action)
      client.setQueryData<DeviceReview[]>(reviewQuery.queryKey, items => items?.filter(entry => entry.id !== id))
    } catch {
      setError("Couldn’t save this choice. Check the workouts and try again.")
      void client.invalidateQueries({ queryKey: reviewQuery.queryKey })
    } finally {
      await refresh()
      setBusy(false)
    }
  }

  async function askToRemove() {
    // Check for edits made on another device before displaying the warning.
    setBusy(true)
    setError("")
    try {
      const items = await client.fetchQuery({ ...reviewQuery, staleTime: 0 })
      if (items.some(entry => entry.id === id && entry.pair)) setConfirm(true)
      else await refresh()
    } catch {
      setError("Couldn’t check for edits. Try again before removing this copy.")
    } finally {
      setBusy(false)
    }
  }

  return <li className="min-w-0 space-y-3 rounded-2xl border border-border/80 p-4 text-sm sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <Watch aria-hidden className="size-4" />{deviceNames[provider]}
      </span>
      <span className="rounded-md bg-primary/10 px-2 py-1 text-action-selected">{reasons[reason]}</span>
    </div>
    <DeviceReviewRow row={row} disabled={busy} onChange={pair ? undefined : changes => setRow({ ...row, ...changes })} />
    {pair ? <>
      <p className="break-words text-sm text-muted-foreground">
        Both workouts are in your log. The other entry is <span className="font-medium text-foreground">{pair.otherLabel}</span>.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button className="h-11 flex-auto px-3 sm:flex-none" disabled={busy} onClick={() => resolve({ action: "keep_both" })}>Keep both</Button>
        <Button className="h-11 flex-auto px-3 sm:flex-none" variant="outline" disabled={busy} onClick={askToRemove}>Remove watch copy</Button>
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent className="w-[calc(100%-2rem)] rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the {deviceNames[provider]} copy?</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {pair.edited && <strong className="mb-2 block text-foreground">You edited the watch copy after it was imported. Those edits will be lost.</strong>}
              This permanently deletes the watch copy. {pair.otherLabel} will stay in your log and inherit the plan link if it has none.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction className="h-11" onClick={() => resolve({ action: "remove_watch", editedAcknowledged: pair.edited })}>Remove watch copy</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </> : <>
      {row.sport === "run" && !storedMiles(row) && <label className="grid gap-2 font-medium">Distance (mi)
        <Input className="h-11" type="number" inputMode="decimal" min="0.01" step="0.01" max="99999.99"
          disabled={busy} value={miles} onChange={event => setMiles(event.target.value)} />
      </label>}
      {reason === "possible_duplicate" && <p className="text-xs leading-relaxed text-muted-foreground">
        A similar workout is already in your log. Add this one only if it’s a separate activity.
      </p>}
      <div className="flex gap-2">
        <Button className="h-11 flex-1 sm:flex-none" disabled={busy || !add} onClick={() => add && resolve(add)}>Add to log</Button>
        <Button className="h-11 flex-1 sm:flex-none" variant="outline" disabled={busy} onClick={() => resolve({ action: "dismiss" })}>Dismiss</Button>
      </div>
    </>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </li>
}

export function WatchReview() {
  const { status } = useDeviceSync()
  const count = status?.reviewCount
  const items = useQuery({ ...reviewQuery, enabled: !!count })
  if (!count) return null
  return <section aria-labelledby="watch-review" className="space-y-3">
    <h3 id="watch-review" className="flex items-center gap-2 font-semibold">
      Needs review <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums">{count}</span>
    </h3>
    {items.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading watch workouts…</p>
      : items.isError && !items.data ? <Button className="h-11" variant="outline" onClick={() => items.refetch()}>Retry loading workouts</Button>
      : <ul className="grid gap-3">{items.data?.map(item => <ReviewItem key={item.id} item={item} />)}</ul>}
  </section>
}
