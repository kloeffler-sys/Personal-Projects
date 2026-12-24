import { sessionFetch } from "@workspace/api-client-react"
import { useLayoutEffect, useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Redirect, useLocation, useSearch } from "wouter"
import { useHistoryState } from "wouter/use-browser-location"
import { confirmEditNavigation } from "@/lib/edit-navigation"
import { PlanBuilder } from "@/components/plan-builder"
import { PlanSharingDialog, type SharingPanel } from "@/components/plan-sharing"
import { canShare, followerLabel } from "@/lib/plan-sharing"
import { localDateInput } from "@/lib/training"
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
  Activity, Dumbbell, LineChart as ChartIcon, Trophy, Target,
  Plus, Pencil, Trash2, ChevronDown, ChevronUp,
  Calendar, Clock, Zap, Mountain, FlameKindling, BarChart2,
  Brain, LockKeyhole, Share2, Users,
} from "lucide-react"
import { ChartCarousel } from "@/components/chart-carousel"
import { PaceSlide, type PaceFilters } from "@/components/pace-trend"
import { WeeklyTonnage, WeeklyVolume } from "@/components/weekly-volume"
import { useToast } from "@/hooks/use-toast"


async function deletePlan(id: number) {
  const response = await sessionFetch(`/api/plans/${id}`, { method: "DELETE" })
  if (!response.ok) throw new Error("Couldn’t delete plan.")
}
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
const fmtDate = (ds: string) =>
  new Date(ds + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })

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
        {phase.weeklySpeedSessions != null && <span>Speed <span className="font-mono tabular-nums">{phase.weeklySpeedSessions}/wk</span></span>}
      </div>
      {phase.notes && <p className="break-words text-xs italic leading-relaxed text-muted-foreground">{phase.notes}</p>}
    </>}
  </div>
}

// ─── Plan card ────────────────────────────────────────────────────────────────

function PlanCard({ plan, edit, selected }: { plan: TrainingPlan; edit: (volume?: boolean) => void; selected: boolean }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState(selected)
  const [panel, setPanel] = useState<SharingPanel | null>(null)
  useLayoutEffect(() => {
    if (!selected) return
    setExpanded(true)
    document.getElementById("plan-" + plan.id)?.scrollIntoView({ block: "start" })
  }, [selected, plan.id])
  const [editingNotes, setEditingNotes] = useState(false)
  const [notesValue, setNotesValue] = useState(plan.notes ?? "")
  const [confirmDelete, setConfirmDelete] = useState(false)

  const progress = Math.min(100, Math.round((Math.max(0, plan.currentWeek - 1) / plan.totalWeeks) * 100))
  const isComplete = plan.currentWeek > plan.totalWeeks
  const sessions = plan.programming?.sessions ?? []
  const completedCount = sessions.filter(s => s.status === "completed").length
  const skippedCount = sessions.filter(s => s.status === "skipped").length

  const deleteMutation = useMutation({
    mutationFn: () => deletePlan(plan.id),
    onSuccess: () => {
      toast({ title: "Plan deleted" })
      queryClient.invalidateQueries({ queryKey: ["plans"] })
    },
    onError: () => toast({ title: "Failed to delete plan", variant: "destructive" }),
  })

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
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-xl">{plan.name}</h3>
              {isComplete && <Badge variant="outline" className="bg-success/15 text-success-foreground border-success/30 text-xs">Complete</Badge>}
              {plan.templateType === "prebuilt" && <Badge variant="secondary" className="text-xs">Pre-built</Badge>}
            </div>
            {plan.eventName && <p className="text-sm text-foreground font-medium mt-0.5">{plan.eventName}</p>}
            <div className="flex flex-wrap gap-3 text-xs font-mono tabular-nums text-muted-foreground mt-1.5">
              {plan.targetDate && <span className="flex items-center gap-1"><Target className="size-3" />{fmtDate(plan.targetDate)}</span>}
              {plan.daysRemaining != null && !isComplete && <span className="flex items-center gap-1"><Clock className="size-3" />{plan.daysRemaining}d remaining</span>}
              <span className="flex items-center gap-1"><Calendar className="size-3" />{plan.currentWeek ? "Wk " + Math.min(plan.currentWeek, plan.totalWeeks) + " / " + plan.totalWeeks : plan.totalWeeks + " weeks"}</span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button aria-label={expanded ? "Collapse plan" : "Expand plan"} variant="ghost" size="icon" className="size-7" onClick={() => setExpanded(!expanded)}>
              {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </Button>
            {!plan.following && !confirmDelete && (
              <Button variant="ghost" size="icon" aria-label={"Delete " + plan.name} className="size-7 text-muted-foreground hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="size-3.5" />
              </Button>
            )}
          </div>
        </div>

        {plan.following ? <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl bg-muted/60 px-3 py-2.5 text-sm">
          <span className="font-semibold">From {plan.following.creatorName}</span>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            {plan.following.shareProgress ? <Users aria-hidden className="size-3.5" /> : <LockKeyhole aria-hidden className="size-3.5" />}
            {plan.following.shareProgress ? "Sharing progress" : "Progress private"}
          </span>
        </div> : confirmDelete && <div className="space-y-2 rounded-xl border border-destructive/30 p-3 text-sm">
          <p className="font-semibold">Delete this plan?</p>
          {plan.followerCount > 0 && <p>{followerLabel(plan.followerCount)} They'll keep their copies but won't get updates.</p>}
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>No</Button>
            <Button variant="destructive" size="sm" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}>Yes</Button>
          </div>
        </div>}

        <div className="flex flex-wrap gap-1.5">
          {plan.focusAreas.map((area) => {
            const fa = FOCUS_AREAS.find((f) => f.value === area)
            const Icon = fa?.icon ?? Brain
            return (
              <span key={area} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border bg-muted/30 text-xs font-medium text-muted-foreground">
                <Icon className="size-3" />{area}
              </span>
            )
          })}
        </div>

        {!isComplete && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-mono tabular-nums text-muted-foreground">
              <span>{plan.currentWeek ? "Week " + plan.currentWeek + " of " + plan.totalWeeks : "Starts " + fmtDate(plan.startDate!)}</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 rounded-full bg-border overflow-hidden">
              <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          {sessions.length ? <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
            className="flex flex-wrap items-center gap-1 text-left text-xs text-muted-foreground hover:text-primary">
            <span className="font-medium text-primary">{expanded ? "Hide" : "View"} <span className="font-mono tabular-nums">{sessions.length}</span> {sessions.length === 1 ? "session" : "sessions"}</span>
            {completedCount > 0 && <span className="text-success-foreground">· <span className="font-mono tabular-nums">{completedCount}</span> completed</span>}
            {skippedCount > 0 && <span>· <span className="font-mono tabular-nums">{skippedCount}</span> skipped</span>}
          </button> : <p className="text-xs text-muted-foreground">No sessions scheduled</p>}
          {plan.following ?
            <Button variant="outline" className="h-11 gap-2" onClick={() => setPanel("Sharing & leaving")}>
              <Users aria-hidden className="size-4" />Sharing &amp; leaving
            </Button> : <>
            {plan.followerCount > 0 && <Button variant="ghost" size="sm" className="gap-1.5 px-1.5 text-action-selected" onClick={() => setPanel("Following")}>
              <Users aria-hidden className="size-4" />{plan.followerCount} following
            </Button>}
            <div className="flex flex-wrap gap-1.5 [&>button]:gap-1.5 [&>button]:px-2.5">
              <Button size="sm" variant="outline" onClick={() => edit(true)}><Pencil className="size-3.5" /> Edit plan</Button>
              <Button size="sm" variant="outline" onClick={() => edit()}><Calendar className="size-3.5" /> Schedule</Button>
              {canShare(plan, localDateInput()) && <Button size="sm" variant="outline" onClick={() => setPanel("Share plan")}>
                <Share2 aria-hidden className="size-3.5" />Share
              </Button>}
            </div>
          </>}
        </div>
        {panel && <PlanSharingDialog plan={plan} panel={panel} close={() => setPanel(null)} />}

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
                      onUpdated={plan.following ? undefined : () => queryClient.invalidateQueries({ queryKey: ["plans"] })} />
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

function PlansTab() {
  const [, navigate] = useLocation()
  const params = new URLSearchParams(useSearch())
  const editId = Number(params.get("edit"))
  const selected = Number(params.get("plan"))
  const step = params.get("step")
  const creating = params.get("new") === "1"
  const historyState = useHistoryState<{ createdPlan?: number } | null>()
  const client = useQueryClient()
  const create = () => navigate("/progress?tab=plans&new=1")
  const { data: plans, isLoading, isError, refetch } = useQuery({ queryKey: ["plans"], queryFn: fetchPlans, staleTime: 30_000 })
  const { data: prebuiltTemplates = [] } = useQuery({ queryKey: ["plansPrebuilt"], queryFn: fetchPrebuiltTemplates, staleTime: Infinity })

  // URL replacement can render before the query observer has seen the new plan.
  const editing = plans?.find(p => p.id === editId) ?? client.getQueryData<TrainingPlan[]>(["plans"])?.find(p => p.id === editId)
  const edit = (id: number, volume?: boolean) => {
    navigate("/progress?tab=plans&edit=" + id + (volume ? "&step=volume" : ""))
    window.scrollTo(0, 0)
  }
  const builderKey = creating || historyState?.createdPlan === editId ? "new" : editId + "-" + step
  if (editing?.following) return <Redirect replace to={"/progress?tab=plans&plan=" + editing.id} />
  if (creating || editing) return <PlanBuilder key={builderKey} initialStep={step} plan={editing} templates={prebuiltTemplates}
    onCreated={id => navigate("/progress?tab=plans&edit=" + id, { replace: true, state: { createdPlan: id } })}
    onClose={() => navigate("/progress?tab=plans", { replace: true })} />

  const activePlans = plans?.filter((p) => p.currentWeek <= p.totalWeeks) ?? []
  const completedPlans = plans?.filter((p) => p.currentWeek > p.totalWeeks) ?? []

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-muted-foreground text-sm">Structure your training toward a goal or event.</p>
        </div>
        <Button className="gap-1.5 font-bold"
          onClick={create}>
          <Plus className="size-4" /> New Plan
        </Button>
      </div>

      {isError ? (
        <p role="alert" className="text-destructive">Couldn’t load your plans. <Button variant="outline" onClick={() => refetch()}>Try again</Button></p>
      ) : isLoading ? (
        <div className="space-y-3">{[1, 2].map((i) => <Skeleton key={i} className="h-40" />)}</div>
      ) : activePlans.length === 0 && completedPlans.length === 0 ? (
        <Card className="border-dashed border-border/50">
          <CardContent className="p-10 flex flex-col items-center justify-center text-center gap-3">
            <Target className="size-10 text-muted-foreground/30" />
            <div>
              <p className="font-semibold">No active plans</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                Create a training plan to track your progress toward a race or goal.
              </p>
            </div>
            <Button variant="outline" onClick={create}>Create your first plan</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {activePlans.length > 0 && (
            <>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Active (<span className="font-mono tabular-nums">{activePlans.length}</span>)</p>
              {activePlans.map((plan) => <PlanCard key={plan.id} plan={plan} selected={selected === plan.id} edit={volume => edit(plan.id, volume)} />)}
            </>
          )}
          {completedPlans.length > 0 && (
            <div className="pt-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-success-foreground mb-3">Completed (<span className="font-mono tabular-nums">{completedPlans.length}</span>)</p>
              {completedPlans.map((plan) => <PlanCard key={plan.id} plan={plan} selected={selected === plan.id} edit={volume => edit(plan.id, volume)} />)}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Main Progress page ───────────────────────────────────────────────────────

export default function Progress() {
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
      queryKey: getGetRunStatsQueryKey(weekParams), enabled: !showingPlans && sport === "run",
      // Keep the all-time cards in place while the weekly range changes.
      placeholderData: previous => previous,
    },
  })
  const lifts = useGetLiftStats(weekParams, {
    query: { queryKey: getGetLiftStatsQueryKey(weekParams), enabled: !showingPlans && sport === "strength" },
  })
  // Exercise selection narrows tonnage only. Plan volume includes every workout.
  const filtered = useGetLiftStats(liftParams, {
    query: { queryKey: getGetLiftStatsQueryKey(liftParams), enabled: !showingPlans && sport === "strength" && liftExerciseFilter !== "all" },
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
          <PlansTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
