import { useState } from "react"
import type { RaceEvent } from "@workspace/api-client-react"
import { endOfPlan, startOfPlan } from "@workspace/planning"
import { eventDate } from "@/lib/events"
import type { TrainingPlan } from "@/lib/plans"
import type { startConflict } from "@/lib/plan-start"
import { planDay } from "@/lib/plan-views"
import { selectStyle } from "@/workout/shared"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { EndPlanDialog } from "@/components/plan-actions"
import { PlanSharingDialog } from "@/components/plan-sharing"

export function GoalFields({ events, event, target, chooseEvent, name, setName, setEvent }: {
  events: RaceEvent[]; event: string; target: string; name: string
  chooseEvent: (id: number) => void; setName: (name: string) => void; setEvent: (event: string) => void
}) {
  return <>
    {events.length > 0 && <label className="min-w-0 space-y-1 text-sm sm:col-span-2">Training for an event?
      <select className={selectStyle + " block w-full min-w-0 truncate"}
        value={events.find(e => e.name === event && e.date === target)?.id ?? ""}
        onChange={e => chooseEvent(Number(e.target.value))}>
        <option value="" disabled>Choose an event</option>
        {events.map(e => <option key={e.id} value={e.id}>{e.name} · {eventDate(e.date)}</option>)}
      </select>
    </label>}
    <label className="min-w-0 space-y-1 text-sm">Plan name<Input value={name} placeholder="Spring training" onChange={e => setName(e.target.value)} /></label>
    <label className="min-w-0 space-y-1 text-sm">Event or goal<Input value={event} placeholder="Optional" onChange={e => setEvent(e.target.value)} /></label>
  </>
}

export function GroupSwitch({ forGroup, onChange }: { forGroup: boolean; onChange: (group: boolean) => void }) {
  return <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
    <span className="text-sm font-medium">This plan is for a group
      <span className="mt-1 block text-xs font-normal text-muted-foreground">For a run club or friends. You can have one shared plan alongside your own.</span>
    </span>
    <Switch aria-label="This plan is for a group" checked={forGroup} onCheckedChange={onChange} />
  </label>
}

export function PlanOverlap({ overlap, chooseStart, onResolved }: {
  overlap: ReturnType<typeof startConflict>; chooseStart: (date: string) => void; onResolved: () => void
}) {
  const [resolving, setResolving] = useState<TrainingPlan | null>(null)
  return <>
    {overlap && <div className="space-y-3 rounded-lg border bg-muted/30 p-3 text-sm [overflow-wrap:anywhere]" role="alert">
      <p>These dates overlap <strong>{overlap.other.name}</strong> ({planDay(startOfPlan(overlap.other))} – {planDay(endOfPlan(overlap.other))}).</p>
      <div className="flex flex-wrap gap-2">
        {overlap.next && <Button className="min-h-11" onClick={() => chooseStart(overlap.next!)}>Start on {planDay(overlap.next)}</Button>}
        {(overlap.canEnd || overlap.other.following) &&
          <Button variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal"
            onClick={() => setResolving(overlap.other)}>
            {overlap.other.following ? "Sharing & leaving" : "End " + overlap.other.name + " now"}
          </Button>}
      </div>
    </div>}
    {resolving && (resolving.following ?
      <PlanSharingDialog plan={resolving} panel="Sharing & leaving" close={() => setResolving(null)} onLeft={onResolved} /> :
      <EndPlanDialog plan={resolving} close={() => setResolving(null)} onEnded={() => { setResolving(null); onResolved() }} />)}
  </>
}
