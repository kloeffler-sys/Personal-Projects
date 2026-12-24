import { sessionFetch } from "@workspace/api-client-react"
import { useLayoutEffect, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Redirect, useLocation, useSearch } from "wouter"
import { useHistoryState } from "wouter/use-browser-location"
import { confirmEditNavigation } from "@/lib/edit-navigation"
import { PlanBuilder } from "@/components/plan-builder"
import { EventDialog } from "@/components/event-dialog"
import { useEvents } from "@/lib/events"
import { PlanSharingDialog, type SharingPanel } from "@/components/plan-sharing"
import { canShare } from "@/lib/plan-sharing"
import { planSlot, planStatus, startOfPlan, plannedEndOfPlan, weeksBetween } from "@workspace/planning"
import { useToday } from "@/hooks/use-today"
import { PlanConflicts } from "@/components/plan-conflicts"
import { DeletePlanDialog, EndPlanDialog, MovePlanDialog, NextPlanDialog, ReopenPlanDialog } from "@/components/plan-actions"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { selectStyle } from "@/workout/shared"
import {
  endedWeek, planDates, planDay, planResults, plansByView, planView, planViews, upcomingDetails,
  upNext, viewFromLink, type PlanView,
} from "@/lib/plan-views"
import { fetchPlans, fetchPrebuiltTemplates, type TrainingPlan, type PlanPhase } from "@/lib/plans"
import { ScheduledWorkoutCard } from "@/components/scheduled-workout"
import {
  getGetExerciseNamesQueryKey, getGetLiftStatsQueryKey, getGetRunStatsQueryKey,
  useGetRunStats, useGetLiftStats, useGetExerciseNames,
} from "@workspace/api-client-react"
import { ActivitySelect } from "@/components/activity-select"
import { ActivityTrends, StatsError } from "@/components/activity-stats"
import { sportNames, type Sport } from "@/workout/model"
import { formatDistance, formatPace, formatTonnage } from "@/lib/utils"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PhaseEditor } from "@/components/phase-editor"
import { targetSummary } from "@/lib/volume-draft"
import { Textarea } from "@/components/ui/textarea"
import {
  Activity, ArrowRight, Dumbbell, LineChart as ChartIcon, Trophy, Target,
  Plus, Pencil, Trash2, ChevronDown, ChevronUp,
  Calendar, CalendarClock, CalendarPlus, Ellipsis, Square, Zap, Mountain, FlameKindling, BarChart2,
  Brain, LockKeyhole, Repeat2, Share2, Users,
} from "lucide-react"
import { ChartCarousel } from "@/components/chart-carousel"
import { PaceSlide, type PaceFilters } from "@/components/pace-trend"
import { WeeklyTonnage, WeeklyVolume } from "@/components/weekly-volume"
import { useToast } from "@/hooks/use-toast"


async function updatePhase(planId: number, phaseId: number, patch: object) {
  return sessionFetch(`/api/plans/${planId}/phases/${phaseId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) })
}
async function updatePlanNotes(planId: number, notes: string) {
  return sessionFetch(`/api/plans/${planId}/notes`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes }) })
}

// ─── Focus area config ────────────────────────────────────────────────────────

const FOCUS_AREAS = [
  { value: "Endurance",   icon: Activity },
  { value: "Strength",    icon: Dumbbell },
  { value: "Speed",       icon: Zap },
  { value: "Power",       icon: FlameKindling },
  { value: "Hypertrophy", icon: Mountain },
]
// ─── Plan phase row (editable) ────────────────────────────────────────────────

function PhaseRow({ phase, planId, onUpdated }: { phase: PlanPhase; planId: number; onUpdated?: () => void }) {
  const [editing, setEditing] = useState(false)
  const { toast } = useToast()
  async function save(patch: Partial<PlanPhase>) {
    const response = await updatePhase(planId, phase.id, patch).catch(() => null)
    if (!response?.ok) return false
    toast({ title: phase.phaseName + " phase updated" })
    setEditing(false)
    onUpdated?.()
    return true
  }
  return <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
    <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="break-words text-sm font-bold">{phase.phaseName}</span>
        <span className="text-xs font-mono tabular-nums text-muted-foreground">Wk {phase.weekStart}–{phase.weekEnd}</span>
      </div>
      {onUpdated && !editing && <Button variant="ghost" size="icon" aria-label={"Edit " + phase.phaseName} className="size-8 shrink-0"
        onClick={() => setEditing(true)}><Pencil className="size-3.5" /></Button>}
    </div>
    {onUpdated && editing ? <PhaseEditor phase={phase} cancel={() => setEditing(false)} save={save} /> : <>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
        {phase.volumeTargets.map(target => <span key={target.sport}>{sportNames[target.sport]} <span className="font-mono tabular-nums">{targetSummary([target])}</span></span>)}
      </div>
      {phase.notes && <p className="break-words text-xs italic leading-relaxed text-muted-foreground">{phase.notes}</p>}
    </>}
  </div>
}

// ─── Plan card ────────────────────────────────────────────────────────────────

type Panel = SharingPanel | "end" | "move" | "reopen" | "delete" | "next" | "event"
type PlanAction = { panel: Panel; plan: TrainingPlan }

function PlanCard({ plan, plans, today, edit, repeat, expanded, toggle, show, eventDates }: {
  plan: TrainingPlan; plans: TrainingPlan[]; today: string; edit: (volume?: boolean) => void
  repeat: () => void; eventDates?: Set<string>
  expanded: boolean; toggle: () => void; show: (panel: Panel) => void
}) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  useLayoutEffect(() => {
    if (expanded) document.getElementById("plan-" + plan.id)?.scrollIntoView({ block: "start" })
  }, [expanded, plan.id])
  const [editingNotes, setEditingNotes] = useState(false)
  const [notesValue, setNotesValue] = useState(plan.notes ?? "")
  const status = planStatus(plan, today)
  const past = status === "ended" || status === "completed"
  const week = Math.min(weeksBetween(startOfPlan(plan), today), plan.totalWeeks)
  const progress = Math.round((week - 1) / plan.totalWeeks * 100)
  const { sessions, done, skipped, total, unused } = planResults(plan)
  const upcoming = status === "upcoming" && upcomingDetails(plan, plans, today)

  async function saveNotes() {
    const response = await updatePlanNotes(plan.id, notesValue).catch(() => null)
    if (!response?.ok) return void toast({ title: "Couldn’t save notes", variant: "destructive" })
    queryClient.invalidateQueries({ queryKey: ["plans"] })
    setEditingNotes(false)
    toast({ title: "Notes saved" })
  }

  return (
    <Card id={"plan-" + plan.id} className="scroll-mt-4 border-border/60">
      <CardContent className="space-y-4 p-4 [overflow-wrap:anywhere] sm:p-5">
        <div className="flex items-start justify-between gap-1">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold leading-tight">{plan.name}</h3>
              {past && <Badge variant="secondary">{status === "completed" ? "Completed" : "Ended early"}</Badge>}
              {plan.templateType === "prebuilt" && <Badge variant="outline">Pre-built</Badge>}
            </div>
            {plan.eventName && <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm font-medium">
              <span className="min-w-0">{plan.eventName}</span>
              {!past && !plan.following && plan.targetDate && plan.targetDate > today && eventDates && !eventDates.has(plan.targetDate) &&
                <button type="button" className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-action-selected hover:underline"
                  onClick={() => show("event")}>
                  <CalendarPlus aria-hidden className="size-3.5" />Add to calendar
                </button>}
            </div>}
            <p className="mt-1.5 flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
              <Calendar aria-hidden className="size-3.5 shrink-0" />{planDates(plan)}
            </p>
          </div>
          <div className="-mr-2 -mt-2 flex shrink-0">
            <Button aria-label={expanded ? "Collapse plan" : "Expand plan"} aria-expanded={expanded}
              variant="ghost" size="icon" className="size-11" onClick={toggle}>
              {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </Button>
            {!plan.following && <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button aria-label="More" variant="ghost" size="icon" className="size-11"><Ellipsis className="size-5" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {!past && <DropdownMenuItem className="min-h-11" onSelect={repeat}><Repeat2 />Repeat plan</DropdownMenuItem>}
                {status === "completed" && <DropdownMenuItem className="min-h-11" onSelect={() => edit(true)}><Pencil />Edit plan</DropdownMenuItem>}
                {status === "active" && <DropdownMenuItem className="min-h-11" onSelect={() => show("end")}><Square />End plan</DropdownMenuItem>}
                {status === "upcoming" && <DropdownMenuItem className="min-h-11" onSelect={() => show("move")}><CalendarClock />Move start date</DropdownMenuItem>}
                <DropdownMenuItem className="min-h-11 text-destructive" onSelect={() => show("delete")}><Trash2 />Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>}
          </div>
        </div>

        {planSlot(plan) === "shared" && <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg bg-muted/60 px-3 py-2 text-sm">
          <span className="font-semibold">{plan.following ? "From " + plan.following.creatorName : "For a group"}</span>
          {plan.following && <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            {plan.following.shareProgress ? <Users aria-hidden className="size-3.5" /> : <LockKeyhole aria-hidden className="size-3.5" />}
            {plan.following.shareProgress ? "Sharing progress" : "Progress private"}
          </span>}
        </div>}

        {(status === "active" || expanded) && plan.focusAreas.length > 0 && <div className="flex flex-wrap gap-1.5">
          {plan.focusAreas.map(area => {
            const Icon = FOCUS_AREAS.find(f => f.value === area)?.icon ?? Brain
            return <span key={area} className="inline-flex items-center gap-1 rounded-full border bg-muted/30 px-2 py-0.5 text-xs font-medium text-muted-foreground">
              <Icon aria-hidden className="size-3" />{area}
            </span>
          })}
        </div>}

        {status === "active" && <div className="space-y-1.5">
          <div className="flex justify-between font-mono text-xs tabular-nums text-muted-foreground">
            <span>Week {week} of {plan.totalWeeks}</span><span>{progress}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-border">
            <div className="h-full rounded-full bg-primary" style={{ width: progress + "%" }} />
          </div>
        </div>}
        {upcoming && <div className="space-y-1 text-sm">
          <p className="font-semibold">{upcoming.starts}</p>
          {upcoming.gap && <p className="text-xs text-muted-foreground">{upcoming.gap}</p>}
          {upcoming.overlap && <div className="rounded-lg border bg-muted/40 px-3 py-2">
            <p>{upcoming.overlap}</p>
            {!plan.following && <button className="min-h-11 font-medium text-action-selected underline underline-offset-2"
              onClick={() => show("move")}>Move start date</button>}
          </div>}
        </div>}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <button type="button" aria-expanded={expanded} onClick={toggle}
              className="flex min-h-8 flex-wrap items-center gap-1 text-left text-sm tabular-nums text-muted-foreground hover:text-primary">
              {past ? <span className="font-semibold text-foreground">{done} of {total} {total === 1 ? "session" : "sessions"} done</span> : <>
                <span className="font-medium text-action-selected">{sessions.length
                  ? (expanded ? "Hide " : "View ") + sessions.length + (sessions.length === 1 ? " session" : " sessions")
                  : "No sessions scheduled"}</span>
                {done > 0 && <span>· {done} completed</span>}
              </>}
              {skipped > 0 && <span>· {skipped} skipped</span>}
            </button>
            {status === "ended" && <div className="text-xs leading-relaxed text-muted-foreground">
              {endedWeek(plan) && <p>{endedWeek(plan)}</p>}
              {unused > 0 && <p>{unused} {unused === 1 ? "later session wasn't" : "later sessions weren't"} used</p>}
            </div>}
          </div>
          {plan.following ?
            <Button variant="outline" className="h-11 gap-2" onClick={() => show("Sharing & leaving")}>
              <Users aria-hidden className="size-4" />Sharing &amp; leaving
            </Button> : <>
            {plan.followerCount > 0 && <Button variant="ghost" size="sm" className="gap-1.5 px-1.5 text-action-selected" onClick={() => show("Following")}>
              <Users aria-hidden className="size-4" />{plan.followerCount} following
            </Button>}
            <div className="flex flex-wrap gap-1.5 [&>button]:h-11 [&>button]:gap-1.5 [&>button]:px-2.5">
              {past ? <Button size="sm" onClick={repeat}><Repeat2 className="size-3.5" />Repeat</Button>
                : <Button size="sm" variant="outline" onClick={() => edit(true)}><Pencil className="size-3.5" />Edit plan</Button>}
              {!past && <Button size="sm" variant="outline" onClick={() => edit()}><Calendar className="size-3.5" />Schedule</Button>}
              {canShare(plan, today) && <Button size="sm" variant="outline" onClick={() => show("Share plan")}>
                <Share2 aria-hidden className="size-3.5" />Share
              </Button>}
              {status === "ended" && plannedEndOfPlan(plan) >= today &&
                <Button size="sm" variant="outline" onClick={() => show("reopen")}>Reopen</Button>}
            </div>
          </>}
        </div>

        {expanded && (
          <div className="space-y-4 pt-2 border-t border-border/40">
            {sessions.map(session => (
              <ScheduledWorkoutCard key={session.id} session={session} planId={plan.id} />
            ))}
            {plan.phases.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <BarChart2 className="size-3" /> Training Phases
                </p>
                <div className="space-y-2">
                  {plan.phases.map((phase) => (
                    <PhaseRow key={phase.id} phase={phase} planId={plan.id}
                      onUpdated={plan.following || plan.endedOn ? undefined : () => queryClient.invalidateQueries({ queryKey: ["plans"] })} />
                  ))}
                </div>
              </div>
            )}
            {!plan.following && <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Plan Notes</p>
                {!editingNotes && (
                  <Button variant="ghost" size="sm" className="h-6 text-xs gap-1" onClick={() => setEditingNotes(true)}>
                    <Pencil className="size-3" /> Edit
                  </Button>
                )}
              </div>
              {editingNotes ? (
                <div className="space-y-2">
                  <Textarea value={notesValue} onChange={(e) => setNotesValue(e.target.value)} className="resize-none text-sm" rows={3} placeholder="Add notes…" />
                  <div className="flex gap-2 justify-end">
                    <Button variant="ghost" size="sm" onClick={() => setEditingNotes(false)}>Cancel</Button>
                    <Button size="sm" onClick={saveNotes} className="font-semibold">Save</Button>
                  </div>
                </div>
              ) : plan.notes ? (
                <p className="text-sm text-muted-foreground leading-relaxed">{plan.notes}</p>
              ) : (
                <p className="text-xs text-muted-foreground italic">No notes yet.</p>
              )}
            </div>}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ─── Plans tab content ────────────────────────────────────────────────────────

function NextRow({ plan, open }: { plan: TrainingPlan; open: () => void }) {
  return <button className="flex min-h-11 w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left text-sm hover:border-primary" onClick={open}>
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">Up next</span>
      <span className="font-semibold">{plan.name}</span> · starts {planDay(startOfPlan(plan), true)}
    </span>
    <ArrowRight className="size-4 shrink-0 text-action-selected" aria-hidden />
  </button>
}

function PlansTab({ today }: { today: string }) {
  const [, navigate] = useLocation()
  const params = new URLSearchParams(useSearch())
  const editId = Number(params.get("edit"))
  const selectedId = Number(params.get("plan"))
  const step = params.get("step")
  const creating = params.get("new") === "1"
  const eventId = creating ? Number(params.get("event")) : 0
  const fromId = creating && params.has("from") ? Number(params.get("from")) || -1 : undefined
  const historyState = useHistoryState<{ createdPlan?: number; builderKey?: string } | null>()
  const client = useQueryClient()
  const { toast } = useToast()
  const [action, setAction] = useState<PlanAction | null>(null)
  const { data: plans, isError, refetch } = useQuery({ queryKey: ["plans"], queryFn: fetchPlans, staleTime: 30_000 })
  const events = useEvents(today)
  // Wait once for the initial values. A failed midnight refetch must not
  // replace an open draft with the loading or retry screen.
  const [seededEventId, setSeededEventId] = useState(0)
  useLayoutEffect(() => {
    if (!eventId || events.data) setSeededEventId(eventId)
  }, [eventId, events.data])
  const { data: prebuiltTemplates = [] } = useQuery({ queryKey: ["plansPrebuilt"], queryFn: fetchPrebuiltTemplates, staleTime: Infinity })
  const retry = <p role="alert" className="text-destructive">Couldn’t load your plans. <Button variant="outline" onClick={() => refetch()}>Try again</Button></p>
  const loading = <div className="space-y-3">{[1, 2].map(i => <Skeleton key={i} className="h-40" />)}</div>
  if (!plans) return isError ? retry : loading
  if (eventId && eventId !== seededEventId && !events.data) return events.isError ? <div role="alert" className="flex flex-wrap items-center gap-2">
    Couldn’t load your event.
    <Button variant="outline" onClick={() => events.refetch()}>Try again</Button>
    <Button variant="ghost" onClick={() => navigate("/progress?tab=plans&new=1", { replace: true })}>Create without an event</Button>
  </div> : loading
  const upcomingEvents = events.data?.filter(event => event.date >= today) ?? []

  const selected = plans.find(p => p.id === selectedId)
  const view = viewFromLink(params.get("view"), selected, today)
  const url = (tab: PlanView, plan?: TrainingPlan) => "/progress?tab=plans&view=" + tab + (plan ? "&plan=" + plan.id : "")
  const open = (plan: TrainingPlan, replace = false) => navigate(url(planView(plan, today), plan), { replace })
  const create = () => navigate(url(view) + "&new=1")
  const edit = (id: number, volume?: boolean) => navigate(url(view) + "&edit=" + id + (volume ? "&step=volume" : ""))
  // URL replacement can render before the observer has seen the plan saved by Save day.
  const editing = plans.find(p => p.id === editId) ?? client.getQueryData<TrainingPlan[]>(["plans"])?.find(p => p.id === editId)
  const source = plans.find(p => !p.following && p.id === fromId)
  const builderKey = creating ? "new-" + eventId + "-" + fromId
    : historyState?.createdPlan === editId ? historyState.builderKey : editId + "-" + step
  if (editing?.following || editing?.endedOn) return <Redirect replace to={url(planView(editing, today), editing)} />
  if (creating || editing) return <PlanBuilder key={builderKey} fromId={fromId} initialStep={step} plan={editing} plans={plans} templates={prebuiltTemplates}
    events={upcomingEvents} eventsError={events.isError} initialEvent={!editing ? upcomingEvents.find(event => event.id === eventId) : undefined}
    onCreated={id => navigate("/progress?tab=plans&edit=" + id, { replace: true, state: { createdPlan: id, builderKey } })}
    onClose={saved => saved ? open(saved, true) : source ? open(source, true) : navigate(url(view), { replace: true })} />

  const views = plansByView(plans, today)
  const personal = views.active.filter(p => planSlot(p) === "personal")
  const shared = views.active.filter(p => planSlot(p) === "shared")
  const next = upNext(views.upcoming, "personal")
  const nextShared = upNext(views.upcoming, "shared")
  const show = (panel: Panel, plan: TrainingPlan) => setAction({ panel, plan })
  const close = () => setAction(null)
  const onSaved = (saved: TrainingPlan) => {
    close()
    open(saved, true)
  }
  function dialog({ panel, plan }: PlanAction) {
    if (panel === "event") return <EventDialog close={close} draft={{ name: plan.eventName ?? undefined, date: plan.targetDate ?? undefined }} />
    if (panel === "end") return <EndPlanDialog plan={plan} close={close} onEnded={() => {
      const following = upNext(views.upcoming, planSlot(plan), true)
      if (following) show("next", following)
      else { close(); toast({ title: "Plan moved to Past" }) }
      navigate(url("past", plan), { replace: true })
    }} />
    if (panel === "next") return <NextPlanDialog plan={plan} close={close} onSaved={onSaved} />
    if (panel === "move") return <MovePlanDialog plan={plan} close={close} onSaved={onSaved} />
    if (panel === "reopen") return <ReopenPlanDialog plan={plan} close={close} onSaved={onSaved} />
    if (panel === "delete") return <DeletePlanDialog plan={plan} close={close} onDeleted={() => {
      close()
      toast({ title: "Plan deleted" })
      if (plan.id === selectedId) navigate(url(view), { replace: true })
    }} />
    const latest = plans?.find(p => p.id === plan.id)
    return latest ? <PlanSharingDialog plan={latest} panel={panel} close={close} /> : null
  }
  const eventDates = events.data && new Set(upcomingEvents.map(event => event.date))
  const card = (plan: TrainingPlan) =>
    <PlanCard key={plan.id} plan={plan} plans={plans} today={today} expanded={plan.id === selectedId} eventDates={eventDates}
      toggle={() => plan.id === selectedId ? navigate(url(view), { replace: true }) : open(plan)}
      repeat={() => navigate("/progress?tab=plans&new=1&from=" + plan.id)}
      edit={volume => edit(plan.id, volume)} show={panel => show(panel, plan)} />

  return <div className="space-y-4">
    {isError && retry}
    <PlanConflicts plans={plans} personal={personal} shared={shared} resolve={show} />
    <div className="flex items-center justify-between gap-2">
      <select aria-label="Plan view" className={selectStyle + " min-w-0 flex-1 font-semibold sm:max-w-56"}
        value={view} onChange={e => navigate(url(e.target.value as PlanView))}>
        {(Object.keys(planViews) as PlanView[]).map(key => (
          <option key={key} value={key}>{planViews[key]} ({views[key].length})</option>
        ))}
      </select>
      <Button className="h-11 gap-1.5 font-bold" onClick={create}><Plus className="size-4" />New Plan</Button>
    </div>
    {view === "active" ? <>
      {personal.length ? personal.map(card) : <Card className="flex flex-wrap items-center justify-between gap-3 border-dashed p-4">
        <p className="font-semibold">No active plan</p>
        <Button className="h-11" variant="outline" onClick={create}>Create a plan</Button>
      </Card>}
      {next ? <NextRow plan={next} open={() => open(next)} /> : personal.length > 0 &&
        <Button variant="outline" className="h-11 w-full gap-2 border-dashed text-action-selected" onClick={create}>
          <Plus aria-hidden className="size-4" />Plan what's next
        </Button>}
      {(shared.length > 0 || nextShared) && <section className="space-y-3 pt-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Shared plan</h2>
        {shared.map(card)}
        {nextShared && <NextRow plan={nextShared} open={() => open(nextShared)} />}
      </section>}
    </> : views[view].length > 0 ? views[view].map(card) :
      <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
        {view === "upcoming" ? "No upcoming plans" : "No past plans"}
      </p>}
    {action && dialog(action)}
  </div>
}

// ─── Main Progress page ───────────────────────────────────────────────────────

export default function Progress() {
  const today = useToday()
  const [, navigate] = useLocation()
  const showingPlans = new URLSearchParams(useSearch()).get("tab") === "plans"
  const [sport, setSport] = useState<Sport>("run")
  const [weeks, setWeeks] = useState("12")
  const [paceFilters, setPaceFilters] = useState<PaceFilters>({ includeTreadmill: true })
  const [liftExerciseFilter, setLiftExerciseFilter] = useState("all")

  const weekParams = { weeks: Number(weeks) }
  const liftParams = liftExerciseFilter === "all" ? weekParams : { ...weekParams, exerciseName: liftExerciseFilter }
  const runs = useGetRunStats(weekParams, {
    query: {
      queryKey: [...getGetRunStatsQueryKey(weekParams), today], enabled: !showingPlans && sport === "run",
      // Keep the all-time cards in place while the weekly range changes.
      placeholderData: previous => previous,
    },
  })
  const lifts = useGetLiftStats(weekParams, {
    query: { queryKey: [...getGetLiftStatsQueryKey(weekParams), today], enabled: !showingPlans && sport === "strength" },
  })
  // Exercise selection narrows tonnage only. Plan volume includes every workout.
  const filtered = useGetLiftStats(liftParams, {
    query: { queryKey: [...getGetLiftStatsQueryKey(liftParams), today], enabled: !showingPlans && sport === "strength" && liftExerciseFilter !== "all" },
  })
  const tonnage = liftExerciseFilter === "all" ? lifts : filtered
  const runStats = runs.data
  const mostFrequent = [...(runStats?.typeBreakdown ?? [])].sort((a, b) => b.count - a.count)[0]
  const liftStats = lifts.data
  const { data: exerciseNames } = useGetExerciseNames({
    query: { queryKey: getGetExerciseNamesQueryKey(), enabled: !showingPlans && sport === "strength" },
  })

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight font-sans flex items-center gap-2">
            <ChartIcon className="size-8 text-muted-foreground" />
            Progress
          </h1>
          <p className="text-muted-foreground mt-1">Track your training and manage your plans.</p>
        </div>
      </div>

      <Tabs value={showingPlans ? "plans" : "trends"} activationMode="manual" className="w-full"
        onValueChange={value => {
          if (confirmEditNavigation()) navigate(value === "plans" ? "/progress?tab=plans" : "/progress")
        }}>
        <TabsList aria-label="Progress" className="grid w-full max-w-sm grid-cols-2 bg-muted/50 p-1">
          <TabsTrigger value="trends" className="font-bold">
            <ChartIcon className="mr-1.5 size-4" /> Trends
          </TabsTrigger>
          <TabsTrigger value="plans" className="font-bold">
            <Target className="mr-1.5 size-4" /> Plans
          </TabsTrigger>
        </TabsList>

        <TabsContent value="trends" className="mt-6 space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <ActivitySelect value={sport} onValueChange={setSport} className="w-full sm:mr-auto sm:w-52" />
            {sport === "strength" && (
              <Select value={liftExerciseFilter} onValueChange={setLiftExerciseFilter}>
                <SelectTrigger aria-label="Exercise" className="h-11 w-full sm:w-[220px]">
                  <SelectValue placeholder="All Exercises" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Exercises</SelectItem>
                  {exerciseNames?.map(name => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Select value={weeks} onValueChange={setWeeks}>
              <SelectTrigger aria-label="Timeframe" className="h-11 w-full sm:w-[180px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="4">Last 4 Weeks</SelectItem>
                <SelectItem value="12">Last 12 Weeks</SelectItem>
                <SelectItem value="26">Last 6 Months</SelectItem>
                <SelectItem value="52">Last Year</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {sport === "run" && !runs.isError && (!runStats ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <>
              <p className="text-xs text-muted-foreground">Totals are all-time. The timeframe applies to weekly training.</p>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <Card className="min-w-0"><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Total Miles</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="break-words font-mono tabular-nums text-xl font-bold sm:text-2xl text-foreground">{formatDistance(runStats.totalMiles)}</div>
                    <p className="text-xs text-muted-foreground mt-1">across <span className="font-mono tabular-nums">{runStats.totalRuns}</span> {runStats.totalRuns === 1 ? "run" : "runs"}</p>
                  </CardContent>
                </Card>
                <Card className="min-w-0"><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Longest Run</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="break-words font-mono tabular-nums text-xl font-bold sm:text-2xl">{formatDistance(runStats.longestRun)} <span className="text-sm font-sans font-normal text-muted-foreground">mi</span></div>
                    <p className="text-xs text-muted-foreground mt-1">max distance</p>
                  </CardContent>
                </Card>
                <Card className="min-w-0"><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Avg Pace</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="break-words font-mono tabular-nums text-xl font-bold sm:text-2xl">{formatPace(runStats.avgPace)}</div>
                    <p className="text-xs text-muted-foreground mt-1">across all runs</p>
                  </CardContent>
                </Card>
                <Card className="min-w-0"><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Most Frequent</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0 flex flex-col justify-center">
                    {mostFrequent ? (
                      <Badge variant="outline" className="w-fit max-w-full whitespace-normal break-words uppercase font-bold text-sm">
                        {mostFrequent.type}
                      </Badge>
                    ) : <span className="text-muted-foreground">--</span>}
                  </CardContent>
                </Card>
              </div>
            </>
          ))}

          {sport === "run" && <ChartCarousel label="Running charts" testId="run-chart-carousel" showLabels slides={[
            {
              label: "Weekly volume",
              content: runs.isError ? <StatsError retry={() => runs.refetch()} /> :
                !runStats || runs.isPlaceholderData ? <Skeleton className="h-80 w-full" /> :
                <WeeklyVolume embedded sport="run" actuals={runStats.weeklyMileage.map(w => ({ week: w.week, miles: w.mileage }))} />,
            },
            {
              label: "Pace",
              content: <PaceSlide weeks={Number(weeks)} filters={paceFilters} onChange={setPaceFilters} />,
            },
          ]} />}

          {sport === "strength" && (lifts.isError ? <StatsError retry={() => lifts.refetch()} /> : !liftStats ? (
            <Skeleton className="h-[400px] w-full" />
          ) : (
            <>
              <p className="text-xs text-muted-foreground">Totals and records are all-time. The exercise filter applies only to weekly tonnage.</p>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <Card><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Total Volume</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="text-3xl font-bold font-mono tabular-nums text-foreground">{formatTonnage(liftStats.totalTonnage)}</div>
                    <p className="text-xs text-muted-foreground mt-1">pounds moved</p>
                  </CardContent>
                </Card>
                <Card><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Total Sessions</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="text-3xl font-bold font-mono tabular-nums">{liftStats.totalSessions}</div>
                    <p className="text-xs text-muted-foreground mt-1">workouts logged</p>
                  </CardContent>
                </Card>
                <Card><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Exercises Tracked</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="text-3xl font-bold font-mono tabular-nums">{liftStats.exerciseBests.length}</div>
                    <p className="text-xs text-muted-foreground mt-1">unique movements</p>
                  </CardContent>
                </Card>
              </div>

              <WeeklyVolume sport="strength" actuals={liftStats.weeklyTonnage.map(w => ({ week: w.week, sessions: w.sessionCount }))} />
              {tonnage.isError ? <StatsError retry={() => tonnage.refetch()} /> : tonnage.data
                ? <WeeklyTonnage weeks={tonnage.data.weeklyTonnage} />
                : <Skeleton className="h-80 w-full" />}

              {liftStats.exerciseBests.length > 0 && (
                <Card className="bg-card border-border">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Trophy className="size-5 text-earned-gold" /> Personal Records (e1RM)
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow className="border-border/50">
                          <TableHead>Exercise</TableHead>
                          <TableHead className="text-right">Best Set</TableHead>
                          <TableHead className="text-right">Est. 1RM</TableHead>
                          <TableHead className="text-right hidden sm:table-cell">Total Vol</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {[...liftStats.exerciseBests]
                          .sort((a, b) => b.estimatedOneRepMax - a.estimatedOneRepMax)
                          .map((best) => (
                            <TableRow key={best.exerciseName} className="border-border/50">
                              <TableCell className="font-bold">{best.exerciseName}</TableCell>
                              <TableCell className="text-right font-mono tabular-nums text-earned-silver">
                                {best.bestWeightLbs} lbs × {best.bestReps}
                              </TableCell>
                              <TableCell className="text-right font-mono tabular-nums font-bold text-earned-gold">
                                {Math.round(best.estimatedOneRepMax)} lbs
                              </TableCell>
                              <TableCell className="text-right font-mono tabular-nums text-muted-foreground hidden sm:table-cell">
                                {formatTonnage(best.totalVolume)}
                              </TableCell>
                            </TableRow>
                          ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}
            </>
          ))}

          {sport !== "run" && sport !== "strength" && <ActivityTrends key={sport} sport={sport} weeks={Number(weeks)} />}
        </TabsContent>

        {/* ── PLANS TAB ───────────────────────────────────────────────────── */}
        <TabsContent value="plans" className="mt-6">
          <PlansTab today={today} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
