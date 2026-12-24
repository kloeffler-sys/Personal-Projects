import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { sessionFetch, useGetTrainingProfile, type TrainingProfile } from "@workspace/api-client-react"
import type { PlanSession } from "@workspace/planning"
import { Link, useLocation } from "wouter"
import { CalendarDays, Users } from "lucide-react"
import { DisplayName, saveDisplayName, SharingChoice } from "@/components/sharing-choice"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { plannedDetails } from "@/lib/plan-days"
import { planDay } from "@/lib/plan-views"
import { localDateInput, trainingDate } from "@/lib/training"

type Preview = {
  conflict?: { id: number; name: string; startDate: string; targetDate: string; joined: boolean } | null
  name: string; creatorName: string; eventName: string | null; startDate: string; targetDate: string | null
  totalWeeks: number; sessions: PlanSession[]; remaining: number; own: boolean; full: boolean; copyPlanId: number | null
}

const cardPath = (id: number) => "/progress?tab=plans&plan=" + id
const shortDate = (date: string) => trainingDate(date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
const inactive = "This invite link isn't active. Ask for a new one."

async function invite<T>(action: "preview" | "join", token: string, shareProgress?: boolean): Promise<T> {
  const response = await sessionFetch("/api/plan-invites/" + action, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, today: localDateInput(), shareProgress }),
  })
  if (response.status === 404) throw new Error(inactive)
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || "Couldn’t open the plan. Please try again.")
  return response.json()
}

export default function Join() {
  const [token, setToken] = useState(() => location.hash.slice(1))
  useEffect(() => {
    const update = () => setToken(location.hash.slice(1))
    window.addEventListener("hashchange", update)
    return () => window.removeEventListener("hashchange", update)
  }, [])
  const profile = useGetTrainingProfile()
  const query = useQuery({
    queryKey: ["plan-invite",token], queryFn: () => invite<Preview>("preview",token),
    gcTime: 0, retry: false,
  })
  if (query.error || profile.error) {
    const closed = query.error?.message === inactive
    return <Card className="mx-auto max-w-lg space-y-4 p-5">
      <h1 className="text-xl font-bold">Plan invitation</h1>
      <p role="alert">{closed ? inactive : "Couldn’t load this invitation. Check your connection and try again."}</p>
      {closed ? <Link className="text-action-selected underline" href="/progress?tab=plans">View my plans</Link>
        : <Button variant="outline" onClick={() => { void profile.refetch(); void query.refetch() }}>Try again</Button>}
    </Card>
  }
  if (!query.data || !profile.data) return <p role="status">Opening invitation…</p>
  const plan = query.data
  return <div className="mx-auto max-w-xl space-y-3 sm:space-y-5 [overflow-wrap:anywhere]">
    <header className="space-y-1">
      <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <Users className="size-4 shrink-0" aria-hidden />Plan from {plan.creatorName}
      </p>
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{plan.name}</h1>
      {plan.eventName && <p className="text-sm">{plan.eventName}</p>}
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <CalendarDays className="size-4 shrink-0" aria-hidden />
        {shortDate(plan.startDate)} {plan.targetDate ? "– " + shortDate(plan.targetDate) : "· " + plan.totalWeeks + " weeks"}
      </p>
    </header>
    <Card className="space-y-1 rounded-2xl px-4 py-3">
      <h2 className="font-semibold">Upcoming sessions</h2>
      {plan.sessions.length ? <ul className="max-h-48 divide-y overflow-y-auto">
        {plan.sessions.slice(0,7).map(s => <li key={s.id} className="flex items-baseline gap-3 py-1.5 text-sm">
          <time dateTime={s.date} className="w-16 shrink-0 font-medium tabular-nums">
            {trainingDate(s.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
            {s.time && <span className="block text-xs text-muted-foreground">{s.time}</span>}
          </time>
          <div className="min-w-0">
            <p className="font-semibold">{s.title}</p>
            <p className="text-xs text-muted-foreground">{plannedDetails(s)}</p>
            {s.notes && <p className="mt-1 whitespace-pre-line text-sm">{s.notes}</p>}
          </div>
        </li>)}
      </ul> : <p className="text-sm text-muted-foreground">No upcoming sessions scheduled yet.</p>}
      {plan.remaining > 0 && <p className="text-sm text-muted-foreground">and {plan.remaining} more</p>}
    </Card>
    {plan.own ? <p>This is your plan. <Link href="/progress?tab=plans" className="underline">Open Plans</Link></p>
      : plan.copyPlanId ? <p>You already follow this plan. <Link href={cardPath(plan.copyPlanId)} className="underline">View plan</Link></p>
      : plan.conflict ? <Card className="space-y-3 p-4">
        <p>You already have a shared plan for these dates: {plan.conflict.name} ({planDay(plan.conflict.startDate)} – {planDay(plan.conflict.targetDate)}). You can have one shared plan at a time.</p>
        <Link className="inline-flex min-h-11 items-center font-semibold text-primary underline" href={cardPath(plan.conflict.id)}>
          View {plan.conflict.name}
        </Link>
      </Card>
      : plan.full ? <p role="status">This plan is full.</p>
      : <Consent key={token} creatorName={plan.creatorName} profile={profile.data} token={token} />}
  </div>
}

function Consent({ creatorName, profile, token }: { creatorName: string; profile: TrainingProfile; token: string }) {
  const [choice, setChoice] = useState<boolean | null>(null)
  const [name, setName] = useState("")
  const client = useQueryClient()
  const [, navigate] = useLocation()
  const needsName = !profile.displayName?.trim() || profile.displayName.includes("@")
  const ready = choice !== null && (!needsName || (!!name.trim() && !name.includes("@")))
  const join = useMutation({
    mutationFn: async (share: boolean) => {
      if (needsName) await saveDisplayName(client, profile, name)
      return invite<{copyPlanId: number}>("join", token, share)
    },
    onSuccess: async ({copyPlanId}) => {
      await Promise.all([["plans"], ["plan-sharing",copyPlanId], ["templates"]].map(
        queryKey => client.invalidateQueries({queryKey})))
      if (location.hash.slice(1) === token) navigate(cardPath(copyPlanId), { replace: true })
    },
  })
  return <form className="space-y-3" onSubmit={event => {
    event.preventDefault()
    if (ready && choice !== null && !join.isPending) join.mutate(choice)
  }}>
    {needsName && <DisplayName value={name} onChange={setName} disabled={join.isPending} hint={creatorName + " will see this name."} />}
    <SharingChoice value={choice} onChange={setChoice} creatorName={creatorName} disabled={join.isPending} />
    <p className="text-sm text-muted-foreground">You can change this or leave at any time.</p>
    {join.isError && <p role="alert" className="text-sm text-destructive">{join.error.message === inactive
      || join.error.message === "This plan is full." ? join.error.message : "Couldn’t join this plan. Please try again."}</p>}
    <Button disabled={!ready || join.isPending} className="h-12 w-full rounded-xl">{join.isPending ? "Joining…" : "Join plan"}</Button>
  </form>
}
