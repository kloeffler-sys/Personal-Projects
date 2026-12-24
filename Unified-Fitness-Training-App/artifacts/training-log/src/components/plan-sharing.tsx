import { useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useGetTrainingProfile } from "@workspace/api-client-react"
import { Copy, Info, Link2, Link2Off, Share2 } from "lucide-react"
import { DisplayName, saveDisplayName, SharingChoice } from "@/components/sharing-choice"
import { Following } from "@/components/plan-following"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/hooks/use-toast"
import { inviteAddress, keptCopyConflict, needsAddressWarning } from "@/lib/plan-sharing"
import {
  disableInvite, enableInvite, fetchPlanSharing, fetchPlans, leavePlan, setProgressSharing, type TrainingPlan,
} from "@/lib/plans"
import { dialogStyle } from "@/workout/shared"

export type SharingPanel = "Share plan" | "Following" | "Sharing & leaving"

export function PlanSharingDialog({ plan, panel, close, onLeft }: {
  plan: TrainingPlan; panel: SharingPanel; close: () => void; onLeft?: () => void
}) {
  return <Dialog open onOpenChange={open => { if (!open) close() }}>
    <DialogContent className={dialogStyle + " max-w-md grid-cols-1 overscroll-contain [overflow-wrap:anywhere]"}>
      <div className="space-y-1.5 pr-8">
        <DialogTitle className="text-xl">{panel}</DialogTitle>
        <DialogDescription>{plan.name}</DialogDescription>
      </div>
      {plan.following
        ? <FollowSettings plan={plan} following={plan.following} close={close} onLeft={onLeft} />
        : <OwnerPanel id={plan.id} following={panel === "Following"} />}
    </DialogContent>
  </Dialog>
}

function refreshPlans(client: QueryClient, id: number) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ["plan-sharing", id] }),
    client.invalidateQueries({ queryKey: ["plans"] }),
  ])
}

function OwnerPanel({ id, following }: { id: number; following: boolean }) {
  const client = useQueryClient()
  const sharing = useQuery({
    queryKey: ["plan-sharing", id], queryFn: ({ signal }) => fetchPlanSharing(id, signal),
    // Never redisplay a cached invite or a former follower's progress on reopen.
    gcTime: 0, refetchOnMount: "always", retry: false, networkMode: "always",
  })
  const refresh = () => refreshPlans(client, id)
  if (sharing.isError) return <LoadError retry={() => sharing.refetch()} />
  if (sharing.isFetching || !sharing.data) return <Skeleton className="h-36" />
  return following
    ? <Following id={id} followers={sharing.data.followers} refresh={refresh} />
    : <Invite id={id} token={sharing.data.token} refresh={refresh} />
}

function LoadError({ retry }: { retry: () => void }) {
  return <div role="alert" className="space-y-3 text-sm">
    <p>Couldn’t load sharing settings. Check your connection.</p>
    <Button variant="outline" onClick={retry}>Try again</Button>
  </div>
}

function Invite({ id, token, refresh }: { id: number; token: string | null; refresh: () => Promise<unknown> }) {
  const [name, setName] = useState("")
  const client = useQueryClient()
  const profile = useGetTrainingProfile()
  const needsName = !profile.data?.displayName?.trim() || profile.data.displayName.includes("@")
  const change = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      if (token) { await disableInvite(id); return }
      if (!profile.data) throw new Error("Couldn’t load your profile.")
      if (needsName) await saveDisplayName(client, profile.data, name)
      await enableInvite(id)
    },
    onSuccess: refresh,
  })
  if (!token && profile.isError) return <LoadError retry={() => profile.refetch()} />
  if (!token && !profile.data) return <Skeleton className="h-36" />
  return <>
    {token ? <InviteLink token={token} /> : <>
      <p className="text-sm leading-relaxed">Anyone with the link can see this plan's dates, sessions and session notes, plus your name. People who join also get the exercises, sets and reps from its strength templates. Your weights, results, plan notes and weekly targets stay private.</p>
      {needsName && <DisplayName value={name} onChange={setName} hint="Friends will see this name." disabled={change.isPending} />}
    </>}
    {needsAddressWarning(window.location.hostname) &&
      <p className="flex gap-2 rounded-xl bg-muted p-3 text-sm text-muted-foreground">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0" />This link only works on devices that can reach this address.
      </p>}
    {change.isError && <SharingError error={change.error} />}
    {token ?
      <Button className="h-11 gap-2" variant="outline" disabled={change.isPending}
        onClick={() => { if (window.confirm("Turn off link? People who already joined will stay.")) change.mutate() }}>
        <Link2Off aria-hidden className="size-4" />Turn off link
      </Button> :
      <Button className="h-11 gap-2" disabled={change.isPending || (needsName && (!name.trim() || name.includes("@")))} onClick={() => change.mutate()}>
        <Link2 aria-hidden className="size-4" />Create link
      </Button>}
  </>
}

function InviteLink({ token }: { token: string }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [message, setMessage] = useState("")
  const url = inviteAddress(window.location.origin, import.meta.env.BASE_URL, token)
  async function copy() {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url)
      else {
        // HTTP on a local network may have no Clipboard API.
        field.current?.select()
        if (!document.execCommand("copy")) throw new Error()
      }
      setMessage("Link copied")
    } catch {
      field.current?.focus()
      field.current?.select()
      setMessage("Copy the selected link to share it.")
    }
  }
  async function share() {
    try { await navigator.share({ url }) }
    catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) setMessage("Use Copy link to share this plan.")
    }
  }
  return <div className="grid min-w-0 grid-cols-1 gap-3">
    <label className="grid gap-2 text-sm font-medium">Invite link
      <textarea ref={field} value={url} readOnly rows={3} onFocus={e => e.target.select()}
        className="w-full resize-none break-all rounded-lg border bg-background p-3 font-mono text-xs leading-5" />
    </label>
    <div className="flex flex-wrap gap-2">
      <Button className="h-11 flex-1 gap-2" onClick={copy}><Copy aria-hidden className="size-4" />Copy link</Button>
      {typeof navigator.share === "function" && <Button variant="outline" className="h-11 flex-1 gap-2" onClick={share}>
        <Share2 aria-hidden className="size-4" />Share…
      </Button>}
    </div>
    {message && <p role="status" className="text-sm">{message}</p>}
  </div>
}

function SharingError({ error }: { error: Error }) {
  return <p role="alert" className="text-sm text-destructive">
    {error instanceof TypeError ? "Couldn’t change sharing. Check your connection and try again." : error.message}
  </p>
}

function FollowSettings({ plan, following, close, onLeft }: {
  plan: TrainingPlan; following: NonNullable<TrainingPlan["following"]>; close: () => void; onLeft?: () => void
}) {
  const id = plan.id
  const { data: plans = [] } = useQuery({ queryKey: ["plans"], queryFn: fetchPlans, staleTime: 30_000 })
  const conflict = keptCopyConflict(plan, plans)
  const client = useQueryClient()
  const { toast } = useToast()
  const [leaving, setLeaving] = useState(false)
  const change = useMutation({
    networkMode: "always",
    mutationFn: (action: { shareProgress: boolean } | { keepCopy: boolean }) =>
      "keepCopy" in action ? leavePlan(id, action.keepCopy) : setProgressSharing(id, action.shareProgress),
    onSuccess: async (_, action) => {
      const left = "keepCopy" in action
      await refreshPlans(client, id)
      if (left) { close(); onLeft?.() }
      toast({ title: left ? action.keepCopy ? conflict ? "Copy saved under Past" : "You kept a copy" : "You left the plan"
        : action.shareProgress ? "Sharing progress" : "Progress private" })
    },
  })
  const sharing = change.isPending && "shareProgress" in change.variables ? change.variables.shareProgress : following.shareProgress
  return <>
    {leaving ? <>
      <h3 className="font-semibold">Leave plan?</h3>
      <p className="text-sm text-muted-foreground">Updates and progress sharing will stop. Your logged workouts stay in History either way.</p>
      {conflict ? <p className="rounded-lg bg-muted p-3 text-sm">You already have an active or upcoming plan for these dates, so the copy will be saved under Past.</p> :
        <p className="text-sm">Keep a copy of this plan, or remove the plan and its schedule.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button className="h-11" disabled={change.isPending} onClick={() => change.mutate({ keepCopy: true })}>Keep a copy</Button>
        <Button className="h-11" variant="destructive" disabled={change.isPending} onClick={() => change.mutate({ keepCopy: false })}>Remove it</Button>
      </div>
      <Button variant="ghost" className="h-11" disabled={change.isPending} onClick={() => setLeaving(false)}>Cancel</Button>
    </> : <>
      <SharingChoice creatorName={following.creatorName} value={sharing} disabled={change.isPending}
        onChange={shareProgress => change.mutate({ shareProgress })} />
      <p className="text-sm text-muted-foreground">Sharing covers sessions since you joined this plan. You can change this or leave at any time.</p>
      <Button variant="outline" className="h-11" disabled={change.isPending} onClick={() => setLeaving(true)}>Leave plan</Button>
    </>}
    {change.isError && <SharingError error={change.error} />}
  </>
}
