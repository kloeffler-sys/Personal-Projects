import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useToast } from "@/hooks/use-toast"
import { followerLabel } from "@/lib/plan-sharing"
import { planDates, resolutionChoices } from "@/lib/plan-views"
import { endPlan, setGroupPlan, type TrainingPlan } from "@/lib/plans"
import { localDateInput } from "@/lib/training"
import { selectStyle } from "@/workout/shared"

type Conflicts = { plans: TrainingPlan[]; personal: TrainingPlan[]; shared: TrainingPlan[] }
type Resolve = (action: "end" | "Sharing & leaving", plan: TrainingPlan) => void

function Dismiss({ close, disabled }: { close: () => void; disabled?: boolean }) {
  return <Button aria-label="Dismiss" variant="ghost" size="icon" disabled={disabled}
    className="-mr-2 -mt-2 size-11 shrink-0" onClick={close}><X className="size-4" /></Button>
}

function PersonalConflicts({ plans, personal, dismiss }: Pick<Conflicts, "plans" | "personal"> & { dismiss: () => void }) {
  const client = useQueryClient()
  const { toast } = useToast()
  const [keepId, setKeepId] = useState<number | null>(null)
  const [groupId, setGroupId] = useState<number | null>(null)
  const picked = personal.some(p => p.id === keepId)
  const { others } = resolutionChoices(personal, plans, keepId ?? 0)
  const group = others.find(o => o.plan.id === groupId)
  const save = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      // Try the slot change first. A new shared plan may have arrived
      // since this choice was offered, in which case nothing ends.
      const today = localDateInput()
      for (const { plan } of group ? [group, ...others.filter(o => o !== group)] : others) {
        try {
          if (plan.id === groupId) await setGroupPlan(plan, true)
          else await endPlan(plan.id, today)
        } catch (error) {
          const reason = error instanceof Error && !(error instanceof TypeError) ? error.message : "Check your connection and try again."
          throw new Error("Couldn’t update " + plan.name + ". " + reason)
        }
      }
    },
    onSuccess: () => { toast({ title: "Plans updated" }) },
    // Re-read even after a partial save. Completed changes leave the list.
    onSettled: () => client.invalidateQueries({ queryKey: ["plans"] }),
  })
  function choose(id: number) {
    save.reset()
    setKeepId(id)
    setGroupId(resolutionChoices(personal, plans, id).suggestedGroup)
  }
  return <Card className="space-y-3 border-primary/40 p-4 [overflow-wrap:anywhere] sm:p-5">
    <div className="flex justify-between gap-2">
      <h3 className="font-semibold">You have {personal.length} plans running. Which one are you training from?</h3>
      <Dismiss disabled={save.isPending} close={dismiss} />
    </div>
    <fieldset disabled={save.isPending} className="min-w-0 divide-y rounded-xl border bg-background/50 px-3">
      <legend className="sr-only">Plan to keep</legend>
      {personal.map(plan => {
        const other = others.find(o => o.plan.id === plan.id)
        const forGroup = plan.id === groupId
        return <div key={plan.id} className="py-2">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm font-semibold">
              <input type="radio" className="size-4 shrink-0 accent-primary" name="keep-plan" value={plan.id}
                aria-label={plan.name} checked={plan.id === keepId} onChange={() => choose(plan.id)} />
              <span>{plan.name}<span className="block text-xs font-normal text-muted-foreground">{planDates(plan)}</span></span>
            </label>
            {picked && other && <select aria-label={"Action for " + plan.name} className={selectStyle + " w-full sm:w-44"}
              value={forGroup ? "group" : "end"}
              onChange={e => { save.reset(); setGroupId(e.target.value === "group" ? plan.id : null) }}>
              <option value="end">End it</option>
              <option value="group" disabled={!!other.conflict || (!!group && !forGroup)}>It's for a group</option>
            </select>}
          </div>
          {plan.followerCount > 0 && <p className="my-1 text-xs text-muted-foreground">
            {followerLabel(plan.followerCount)} {picked && other && !forGroup && "It ends for them too."}
          </p>}
          {picked && other?.conflict && <p className="my-1 text-xs text-muted-foreground">Shared dates overlap {other.conflict.name}.</p>}
        </div>
      })}
    </fieldset>
    {picked && <p className="text-sm text-muted-foreground">You can keep one group plan alongside your own. Plans you end move to Past with your results.</p>}
    {save.isError && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
    <Button className="h-11 w-full sm:w-auto" disabled={!picked || !!group?.conflict || save.isPending} onClick={() => save.mutate()}>
      {save.isPending ? "Saving…" : "Save"}
    </Button>
  </Card>
}

export function PlanConflicts({ plans, personal, shared, resolve }: Conflicts & { resolve: Resolve }) {
  const [hidePersonal, setHidePersonal] = useState(false)
  const [hideShared, setHideShared] = useState(false)
  return <>
    {!hidePersonal && personal.length > 1 && <PersonalConflicts plans={plans} personal={personal} dismiss={() => setHidePersonal(true)} />}
    {!hideShared && shared.length > 1 && <Card className="space-y-3 border-primary/40 p-4 [overflow-wrap:anywhere] sm:p-5">
      <div className="flex justify-between gap-2">
        <h3 className="font-semibold">You have {shared.length} shared plans running. Keep one.</h3>
        <Dismiss close={() => setHideShared(true)} />
      </div>
      {shared.map(plan => <div key={plan.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
        <span className="font-medium">{plan.name}<span className="block text-xs text-muted-foreground">
          {plan.following ? "From " + plan.following.creatorName : "For a group"}
        </span></span>
        <Button className="h-11" variant="outline" onClick={() => resolve(plan.following ? "Sharing & leaving" : "end", plan)}>
          {plan.following ? "Sharing & leaving" : "End plan"}
        </Button>
      </div>)}
    </Card>}
  </>
}
