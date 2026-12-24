import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import type { RaceEvent } from "@workspace/api-client-react"
import { dayDifference, plannedEndOfPlan, planStatus, startOfPlan, validDate } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { GoalFields, GroupSwitch, PlanOverlap } from "@/components/plan-goal-fields"
import type { TrainingPlan } from "@/lib/plans"
import { repeatDraft, repeatPreview, withGroup, withStart, withTarget, type RepeatDraft } from "@/lib/plan-repeat"
import type { startConflict } from "@/lib/plan-start"
import { planDay, planRange, planResults } from "@/lib/plan-views"
import { templateQuery } from "@/lib/workout-templates"

const labels = { active: "Active", upcoming: "Upcoming", completed: "Completed", ended: "Ended early" }
const count = (n: number, unit: string) => n + " " + unit + (n === 1 ? "" : "s")
const weekday = (date: string) => new Date(date).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })

function SourceDetails({ plan, today }: { plan: TrainingPlan; today: string }) {
  return <span className="grid min-w-0 flex-1 gap-0.5 text-left [overflow-wrap:anywhere]">
    <span className="font-semibold">{plan.name}</span>
    <span className="text-xs text-muted-foreground">{planRange(startOfPlan(plan), plannedEndOfPlan(plan))}</span>
    <span className="text-xs">
      <span className="font-medium text-action-selected">{labels[planStatus(plan, today)]}</span>
      {" · "}{count(plan.totalWeeks, "week")} · {count(plan.programming.sessions.length, "workout")}
    </span>
  </span>
}

function timeAway(date: string, today: string) {
  const days = dayDifference(today, date)
  if (days === 0) return "today"
  return (days < 14 ? count(days, "day") : count(Math.floor(days / 7), "week")) + " away"
}

export function RepeatPlan({ plans, sources, draft, today, events, initialRace, update, useCustom, overlap, clearError, unavailable }: {
  plans: TrainingPlan[]; sources: TrainingPlan[]; draft?: RepeatDraft; today: string; events: RaceEvent[]
  initialRace?: RaceEvent; update: (draft: RepeatDraft) => void; useCustom: (id: number) => void
  overlap: ReturnType<typeof startConflict>; clearError: () => void; unavailable: boolean
}) {
  const [open, setOpen] = useState(false)
  const plan = sources.find(p => p.id === draft?.id)
  const race = draft ? events.find(e => e.date === draft.targetDate && e.name === draft.eventName) : initialRace
  const { data: templates } = useQuery({ ...templateQuery, enabled: !!plan?.programming.sessions.some(s => s.templateId) })
  const picker = <div className="space-y-1 text-sm">
    <span id="source-label">Choose a plan</span>
    <Select open={open} onOpenChange={setOpen} value={plan ? String(plan.id) : ""} disabled={!sources.length}
      onValueChange={value => {
        const source = sources.find(p => p.id === Number(value))
        if (source) update(repeatDraft(source, plans, today, race))
      }}>
      <SelectTrigger aria-labelledby="source-label" className="h-auto min-h-11 gap-2 [&>span]:grid">
        {plan ? <SourceDetails plan={plan} today={today} /> : "Select one of your plans"}
      </SelectTrigger>
      <SelectContent className="w-[var(--radix-select-trigger-width)]">
        {sources.map(p => <SelectItem key={p.id} value={String(p.id)} textValue={p.name} className="min-h-11 py-2">
          <SourceDetails plan={p} today={today} />
        </SelectItem>)}
      </SelectContent>
    </Select>
    {!plan && unavailable && <p role="alert" className="text-destructive">That plan isn't available to repeat.</p>}
  </div>
  if (!plan || !draft) return picker

  const { last, missing, scheduledThrough, weekdayChange, alternative } = repeatPreview(plan, draft, templates)
  const { sessions, restDays } = plan.programming
  const { startDate, targetDate } = draft
  const unused = plan.endedOn ? planResults(plan).unused : 0
  const past = validDate(startDate) && startDate < today
  const chooseStart = (date: string) => update(withStart(plan, draft, date))
  const chooseEvent = (id: number) => {
    const event = events.find(e => e.id === id)
    if (event) update(withTarget(plan, { ...draft, eventName: event.name }, event.date))
  }

  return <div className="space-y-3 text-sm [overflow-wrap:anywhere]">
    {picker}
    <div className="grid gap-3 sm:grid-cols-2">
      <GoalFields events={events} event={draft.eventName} target={targetDate ?? ""} chooseEvent={chooseEvent}
        name={draft.name} setName={name => update({ ...draft, name })} setEvent={eventName => update({ ...draft, eventName })} />
      <div className={"grid min-w-0 gap-2 sm:col-span-2 sm:gap-3" + (targetDate !== null ? " grid-cols-2" : "")}>
        <label className="min-w-0 space-y-1">Start date
          <Input type="date" className="px-2" value={startDate} min={today} onChange={e => chooseStart(e.target.value)} />
        </label>
        {targetDate !== null && <label className="min-w-0 space-y-1">Target date
          <Input type="date" className="px-2" value={targetDate} onChange={e => update(withTarget(plan, draft, e.target.value))} />
        </label>}
        {validDate(last) && <p role="status" className="col-span-full text-xs text-muted-foreground">Last day · {planDay(last, true)}, {last.slice(0, 4)}</p>}
      </div>
    </div>
    {past && (race ? <div role="alert" className="space-y-2 rounded-lg border p-3">
      <p>This plan is {count(plan.totalWeeks, "week")} long, and {race.name} is {timeAway(race.date, today)}.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="min-h-11" onClick={() => setOpen(true)}>Choose another plan</Button>
        <Button className="min-h-11" onClick={() => useCustom(race.id)}>Use Custom builder</Button>
      </div>
    </div> : <p className="text-destructive" role="alert">Choose a start date of today or later.</p>)}
    {!past && weekdayChange && <div role="status" className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
      <p>Your workouts move to different weekdays. {weekday(startOfPlan(plan))} sessions will be on {weekday(startDate)}.</p>
      {alternative && !race && <Button variant="outline" className="min-h-11" onClick={() => chooseStart(alternative)}>Start {planDay(alternative, true)} instead</Button>}
    </div>}
    <GroupSwitch forGroup={draft.forGroup} onChange={group => update(withGroup(plan, draft, group, plans, today))} />
    {plan.notes?.trim() && <label className="flex min-h-11 cursor-pointer items-center justify-between font-medium">
      Copy plan notes
      <Switch aria-label="Copy plan notes" checked={draft.copyNotes} onCheckedChange={copyNotes => update({ ...draft, copyNotes })} />
    </label>}
    <PlanOverlap overlap={overlap} chooseStart={chooseStart} onResolved={clearError} />
    {validDate(last) && !past && <div className="space-y-1.5 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
      <p className="font-medium text-foreground">{count(sessions.length, "workout")} and {count(restDays?.length ?? 0, "rest day")}, {planDay(startDate)} – {planDay(last)}.</p>
      {unused > 0 && <p>Includes {count(unused, "workout")} you didn't get to last time.</p>}
      {scheduledThrough && <p>This plan is scheduled through {planDay(scheduledThrough)}. Later weeks have targets but no workouts.</p>}
      {missing > 0 && <p>{count(missing, "workout")} used a deleted strength template. {missing === 1 ? "It'll" : "They'll"} carry over without exercises.</p>}
    </div>}
  </div>
}
