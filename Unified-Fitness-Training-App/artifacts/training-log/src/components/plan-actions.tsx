import { useState, type ReactNode } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { sessionFetch } from "@workspace/api-client-react"
import { plannedEndOfPlan, startOfPlan, validDate } from "@workspace/planning"
import { CalendarDays, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { endPlan, movePlan, reopenPlan, type TrainingPlan } from "@/lib/plans"
import { followerLabel } from "@/lib/plan-sharing"
import { planDay, planRange, shiftedEnd } from "@/lib/plan-views"
import { localDateInput } from "@/lib/training"
import { dialogStyle } from "@/workout/shared"

type ActionProps = { plan: TrainingPlan; close: () => void }
type SaveProps = ActionProps & { onSaved: (saved: TrainingPlan) => void }

function Confirmation({ title, description, children, close, action, disabled, pending, error, confirm, cancel = "Cancel", destructive }: {
  title: string; description: string; children?: ReactNode; close: () => void; action?: string
  disabled?: boolean; pending: boolean; error: Error | null; confirm: () => void; cancel?: string; destructive?: boolean
}) {
  return <Dialog open onOpenChange={open => { if (!open && !pending) close() }}>
    <DialogContent className={dialogStyle + " max-w-md grid-cols-1 overscroll-contain [overflow-wrap:anywhere]"}>
      <DialogTitle className="pr-8 text-xl leading-tight">{title}</DialogTitle>
      <DialogDescription className="leading-relaxed">{description}</DialogDescription>
      {children}
      {error && <p role="alert" className="text-sm text-destructive">
        {error instanceof TypeError ? "Couldn’t update the plan. Check your connection and try again." : error.message}
      </p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button className="h-11" disabled={pending} variant="outline" onClick={close}>{cancel}</Button>
        {action && <Button className="h-11" disabled={disabled || pending} onClick={confirm}
          variant={destructive ? "destructive" : "default"}>{pending ? "Saving…" : action}</Button>}
      </div>
    </DialogContent>
  </Dialog>
}

function useChangePlan(change: () => Promise<TrainingPlan>, onSaved: SaveProps["onSaved"]) {
  const client = useQueryClient()
  const save = useMutation({
    networkMode: "always",
    mutationFn: change,
    onSuccess: async plan => {
      await client.cancelQueries({ queryKey: ["plans"] })
      client.setQueryData<TrainingPlan[]>(["plans"], plans => plans?.map(p => p.id === plan.id ? plan : p))
      onSaved(plan)
    },
    onSettled: () => { void client.invalidateQueries({ queryKey: ["plans"] }) },
  })
  return { pending: save.isPending, error: save.error, confirm: () => save.mutate() }
}

export function EndPlanDialog({ plan, close, onEnded }: ActionProps & { onEnded: () => void }) {
  const change = useChangePlan(() => endPlan(plan.id, localDateInput()), onEnded)
  return <Confirmation {...change} close={close} title={"End " + plan.name + "?"} action="End plan"
    description={"It moves to Past with your results. Sessions you haven't done are taken off your calendar. You can reopen it until " + planDay(plannedEndOfPlan(plan)) + "."}>
    {plan.followerCount > 0 && <p className="flex gap-2 rounded-xl bg-muted p-3 text-sm">
      <Users className="mt-0.5 size-4 shrink-0" aria-hidden />
      {followerLabel(plan.followerCount)} It ends for them too.
    </p>}
  </Confirmation>
}

export function ReopenPlanDialog({ plan, close, onSaved }: SaveProps) {
  const change = useChangePlan(() => reopenPlan(plan.id, localDateInput()), onSaved)
  return <Confirmation {...change} close={close} title={"Reopen " + plan.name + "?"} action="Reopen"
    description={"Your schedule will return through " + planDay(plannedEndOfPlan(plan)) + "." +
      (plan.followerCount ? " People following this plan will see their schedules again too." : "")} />
}

function hasResults(plan: TrainingPlan) {
  return plan.programming.sessions.some(s => s.status === "completed" || s.status === "skipped")
}

export function MovePlanDialog({ plan, close, onSaved }: SaveProps) {
  const [start, setStart] = useState(startOfPlan(plan))
  const today = localDateInput()
  const valid = validDate(start) && start >= today
  const last = valid && shiftedEnd(plan, start)
  const change = useChangePlan(() => movePlan(plan, start, localDateInput()), onSaved)
  const locked = hasResults(plan)
  return <Confirmation {...change} close={close} title="Move start date"
    description={locked ? plan.name + " has completed or skipped sessions and can’t be moved."
      : "All sessions and rest days in " + plan.name + " will move together."}
    action={locked ? undefined : "Move plan"} disabled={!valid || start === startOfPlan(plan)}>
    {!locked && <>
      <label className="grid min-w-0 gap-2 text-sm font-medium">Start date
        <Input className="h-11 min-w-0" type="date" min={today} required value={start} disabled={change.pending}
          onChange={e => setStart(e.target.value)} />
      </label>
      <div aria-live="polite" className="space-y-2 text-sm">
        {last ? <>
          <p className="flex items-center gap-2 rounded-xl bg-muted p-3 font-medium">
            <CalendarDays aria-hidden className="size-4 shrink-0" />{planRange(start, last)}
          </p>
          {plan.targetDate && start !== startOfPlan(plan) && <p>This also moves your target date from {planDay(plan.targetDate)} to {planDay(last)}. If your event date is fixed, use Edit plan instead.</p>}
          {plan.followerCount > 0 && <p>{followerLabel(plan.followerCount)} It moves for them too.</p>}
        </> : <p>Choose today or a later date.</p>}
      </div>
    </>}
  </Confirmation>
}

export function NextPlanDialog({ plan, close, onSaved }: SaveProps) {
  const change = useChangePlan(() => {
    const today = localDateInput()
    return movePlan(plan, today, today)
  }, onSaved)
  return <Confirmation {...change} close={close} title="Plan ended" cancel="Done"
    description={plan.name + " starts " + planDay(startOfPlan(plan), true) + "."}
    action={!plan.targetDate && !hasResults(plan) ? "Start it today" : undefined} />
}

export function DeletePlanDialog({ plan, close, onDeleted }: ActionProps & { onDeleted: () => void }) {
  const client = useQueryClient()
  const remove = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      const response = await sessionFetch("/api/plans/" + plan.id, { method: "DELETE" })
      if (!response.ok) throw new Error("Couldn’t delete plan.")
    },
    onSuccess: () => {
      onDeleted()
      void client.invalidateQueries({ queryKey: ["plans"] })
    },
  })
  return <Confirmation close={close} title={"Delete " + plan.name + "?"} action="Delete" destructive
    pending={remove.isPending} confirm={() => remove.mutate()} error={remove.error}
    description="The plan and its schedule will be removed. Logged workouts will stay in History.">
    {plan.followerCount > 0 && <p className="text-sm">{followerLabel(plan.followerCount)} They'll keep their copies but won't get updates.</p>}
  </Confirmation>
}
