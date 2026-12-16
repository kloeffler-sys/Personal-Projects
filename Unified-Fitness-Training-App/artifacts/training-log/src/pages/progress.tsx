import { trainingDate } from "@/lib/training"
import { useState, useMemo } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { useLocation, useSearch } from "wouter"
import { PlanBuilder } from "@/components/plan-builder"
import { fetchPlans, fetchPrebuiltTemplates, type TrainingPlan, type PlanPhase } from "@/lib/plans"
import { ScheduledWorkoutCard } from "@/components/scheduled-workout"
import {
  getGetExerciseNamesQueryKey, getGetLiftStatsQueryKey, getGetRunStatsQueryKey,
  useGetRunStats, useGetLiftStats, useGetExerciseNames,
} from "@workspace/api-client-react"
import { ActivitySelect } from "@/components/activity-select"
import { ActivityTrends, StatsError } from "@/components/activity-stats"
import type { Sport } from "@/workout/model"
import { formatDistance, formatPace, formatTonnage, getRunTypeColor, cn } from "@/lib/utils"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Activity, Dumbbell, LineChart as ChartIcon, Trophy, Target,
  Plus, Pencil, Trash2, ChevronDown, ChevronUp,
  Calendar, Clock, Zap, Mountain, FlameKindling, BarChart2,
  CheckCircle2, X, Brain,
} from "lucide-react"
import {
  LineChart, Line, ComposedChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Legend,
} from "recharts"
import { useToast } from "@/hooks/use-toast"

const API = import.meta.env.BASE_URL.replace(/\/$/, "")

async function deletePlan(id: number) {
  const response = await fetch(`${API}/api/plans/${id}`, { method: "DELETE" })
  if (!response.ok) throw new Error("Couldn’t delete plan.")
}
async function updatePhaseNotes(planId: number, phaseId: number, patch: object) {
  return fetch(`${API}/api/plans/${planId}/phases/${phaseId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) })
}
async function updatePlanNotes(planId: number, notes: string) {
  return fetch(`${API}/api/plans/${planId}/notes`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes }) })
}

// ─── Focus area config ────────────────────────────────────────────────────────

const FOCUS_AREAS = [
  { value: "Endurance",   icon: Activity,       color: "text-blue-400",   bg: "bg-blue-400/10 border-blue-400/30" },
  { value: "Strength",    icon: Dumbbell,       color: "text-orange-400", bg: "bg-orange-400/10 border-orange-400/30" },
  { value: "Speed",       icon: Zap,            color: "text-yellow-400", bg: "bg-yellow-400/10 border-yellow-400/30" },
  { value: "Power",       icon: FlameKindling,  color: "text-red-400",    bg: "bg-red-400/10 border-red-400/30" },
  { value: "Hypertrophy", icon: Mountain,       color: "text-purple-400", bg: "bg-purple-400/10 border-purple-400/30" },
]
const PHASE_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  Base:  { bg: "bg-blue-500/10",   text: "text-blue-400",   border: "border-blue-500/30" },
  Build: { bg: "bg-green-500/10",  text: "text-green-400",  border: "border-green-500/30" },
  Peak:  { bg: "bg-orange-500/10", text: "text-orange-400", border: "border-orange-500/30" },
  Taper: { bg: "bg-purple-500/10", text: "text-purple-400", border: "border-purple-500/30" },
}
const phaseColor = (n: string) => PHASE_COLORS[n] ?? { bg: "bg-muted/30", text: "text-muted-foreground", border: "border-border/40" }
const fmtDate = (ds: string) =>
  new Date(ds + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })

// ─── Plan projection helpers ──────────────────────────────────────────────────

function getProjectedForWeek(
  weekStr: string,
  plan: TrainingPlan,
): { mileage: number | null; sessions: number | null } {
  if (!plan.startDate || !plan.phases.length) return { mileage: null, sessions: null }
  const weekDate = new Date(weekStr + "T12:00:00").getTime()
  const startDate = new Date(plan.startDate + "T12:00:00").getTime()
  const weekNum = Math.floor((weekDate - startDate) / (7 * 86400000)) + 1
  const phase = plan.phases.find((p) => weekNum >= p.weekStart && weekNum <= p.weekEnd)
  if (!phase) return { mileage: null, sessions: null }
  return {
    mileage: phase.weeklyMileageTarget,
    sessions: phase.weeklyStrengthSessions,
  }
}

// ─── Custom recharts tooltip ──────────────────────────────────────────────────

function ChartTooltip({ active, payload, label, unit }: any) {
  if (!active || !payload?.length) return null
  const dateLabel = trainingDate(label).toLocaleDateString(undefined, { month: "short", day: "numeric" })
  return (
    <div className="bg-popover border border-border p-3 rounded-md shadow-md text-sm space-y-1">
      <p className="font-bold mb-1">{dateLabel}</p>
      {payload.map((entry: any, i: number) => (
        <p key={i} style={{ color: entry.color ?? entry.stroke }} className="font-mono flex justify-between gap-4">
          <span className="font-sans font-medium text-muted-foreground">{entry.name}:</span>
          <span>{entry.value != null ? `${entry.value.toLocaleString()} ${unit ?? ""}` : "—"}</span>
        </p>
      ))}
    </div>
  )
}

// ─── Plan phase row (editable) ────────────────────────────────────────────────

function PhaseRow({ phase, planId, onUpdated }: { phase: PlanPhase; planId: number; onUpdated: () => void }) {
  const [editing, setEditing] = useState(false)
  const [notes, setNotes] = useState(phase.notes ?? "")
  const [mileage, setMileage] = useState(phase.weeklyMileageTarget != null ? String(phase.weeklyMileageTarget) : "")
  const [strength, setStrength] = useState(phase.weeklyStrengthSessions != null ? String(phase.weeklyStrengthSessions) : "")
  const [speed, setSpeed] = useState(phase.weeklySpeedSessions != null ? String(phase.weeklySpeedSessions) : "")
  const { toast } = useToast()
  const c = phaseColor(phase.phaseName)

  async function save() {
    const response = await updatePhaseNotes(planId, phase.id, {
      notes: notes || null,
      weeklyMileageTarget: mileage ? parseFloat(mileage) : null,
      weeklyStrengthSessions: strength ? parseInt(strength) : null,
      weeklySpeedSessions: speed ? parseInt(speed) : null,
    }).catch(() => null)
    if (!response?.ok) return void toast({ title: "Couldn’t update phase. Check your targets and try again.", variant: "destructive" })
    toast({ title: `${phase.phaseName} phase updated` })
    setEditing(false); onUpdated()
  }

  return (
    <div className={`rounded-lg border p-3 space-y-2 ${c.bg} ${c.border}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-3 break-words">
          <span className={`min-w-0 text-sm font-bold ${c.text}`}>{phase.phaseName}</span>
          <span className="text-xs text-muted-foreground">Wk {phase.weekStart}–{phase.weekEnd}</span>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap justify-end">
          {phase.weeklyMileageTarget != null && (
            <span className="flex items-center gap-1"><Activity className="size-3" />{phase.weeklyMileageTarget} mi/wk</span>
          )}
          {phase.weeklyStrengthSessions != null && (
            <span className="flex items-center gap-1"><Dumbbell className="size-3" />{phase.weeklyStrengthSessions}× lifts</span>
          )}
          {phase.weeklySpeedSessions != null && (
            <span className="flex items-center gap-1"><Zap className="size-3" />{phase.weeklySpeedSessions}× speed</span>
          )}
          <Button variant="ghost" size="icon" aria-label={"Edit " + phase.phaseName} className="size-6" onClick={() => setEditing(!editing)}>
            <Pencil className="size-3" />
          </Button>
        </div>
      </div>
      {!editing && phase.notes && (
        <p className="text-xs text-muted-foreground italic leading-relaxed">{phase.notes}</p>
      )}
      {editing && (
        <div className="space-y-2 pt-1 border-t border-border/30">
          <div className="grid grid-cols-3 gap-2">
            <div><label className="text-xs text-muted-foreground">Mi/wk</label>
              <Input type="number" step="0.5" value={mileage} onChange={(e) => setMileage(e.target.value)} className="h-8 text-sm mt-1" /></div>
            <div><label className="text-xs text-muted-foreground">Lifts/wk</label>
              <Input type="number" min="0" max="7" value={strength} onChange={(e) => setStrength(e.target.value)} className="h-8 text-sm mt-1" /></div>
            <div><label className="text-xs text-muted-foreground">Speed/wk</label>
              <Input type="number" min="0" max="7" value={speed} onChange={(e) => setSpeed(e.target.value)} className="h-8 text-sm mt-1" /></div>
          </div>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Phase notes…" className="resize-none text-sm" rows={2} />
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="sm" onClick={save} className="font-semibold">Save</Button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Plan card ────────────────────────────────────────────────────────────────

function PlanCard({ plan, edit }: { plan: TrainingPlan; edit: () => void }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState(false)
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
    <Card className={`border-border/60 ${isComplete ? "opacity-70" : ""}`}>
      <CardContent className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-xl truncate">{plan.name}</h3>
              {isComplete && <Badge variant="outline" className="text-muted-foreground border-muted-foreground/30 text-xs">Complete</Badge>}
              {plan.templateType === "prebuilt" && <Badge variant="secondary" className="text-xs">Pre-built</Badge>}
            </div>
            {plan.eventName && <p className="text-sm text-primary font-medium mt-0.5">{plan.eventName}</p>}
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground mt-1.5">
              {plan.targetDate && <span className="flex items-center gap-1"><Target className="size-3" />{fmtDate(plan.targetDate)}</span>}
              {plan.daysRemaining != null && !isComplete && <span className="flex items-center gap-1"><Clock className="size-3" />{plan.daysRemaining}d remaining</span>}
              <span className="flex items-center gap-1"><Calendar className="size-3" />{plan.currentWeek ? "Wk " + Math.min(plan.currentWeek, plan.totalWeeks) + " / " + plan.totalWeeks : plan.totalWeeks + " weeks"}</span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button aria-label={expanded ? "Collapse plan" : "Expand plan"} variant="ghost" size="icon" className="size-7" onClick={() => setExpanded(!expanded)}>
              {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </Button>
            {confirmDelete ? (
              <div className="flex items-center gap-1 bg-destructive/10 border border-destructive/30 rounded px-2 py-1">
                <span className="text-xs text-destructive font-medium">Delete?</span>
                <Button variant="destructive" size="sm" className="h-6 text-xs px-2" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}>Yes</Button>
                <Button variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={() => setConfirmDelete(false)}>No</Button>
              </div>
            ) : (
              <Button variant="ghost" size="icon" aria-label={"Delete " + plan.name} className="size-7 text-muted-foreground hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="size-3.5" />
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {plan.focusAreas.map((area) => {
            const fa = FOCUS_AREAS.find((f) => f.value === area)
            const Icon = fa?.icon ?? Brain
            return (
              <span key={area} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium ${fa?.bg ?? "bg-muted/30 border-border/40"} ${fa?.color ?? "text-muted-foreground"}`}>
                <Icon className="size-3" />{area}
              </span>
            )
          })}
        </div>

        {!isComplete && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{plan.currentWeek ? "Week " + plan.currentWeek + " of " + plan.totalWeeks : "Starts " + fmtDate(plan.startDate!)}</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 rounded-full bg-muted/50 overflow-hidden">
              <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        {plan.templateType === "custom" && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {sessions.length ? <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
              className="flex flex-wrap items-center gap-1 text-left text-xs text-muted-foreground hover:text-primary">
              <span className="font-medium text-primary">{expanded ? "Hide" : "View"} {sessions.length} {sessions.length === 1 ? "session" : "sessions"}</span>
              {completedCount > 0 && <span>· {completedCount} completed</span>}
              {skippedCount > 0 && <span>· {skippedCount} skipped</span>}
            </button> : <p className="text-xs text-muted-foreground">No sessions scheduled</p>}
            <Button size="sm" variant="outline" className="gap-1.5" onClick={edit}><Pencil className="size-3.5" /> Edit plan & schedule</Button>
          </div>
        )}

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
                      onUpdated={() => queryClient.invalidateQueries({ queryKey: ["plans"] })} />
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-2">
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
                <p className="text-xs text-muted-foreground/50 italic">No notes yet.</p>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ─── Plans tab content ────────────────────────────────────────────────────────

function PlansTab() {
  const [, navigate] = useLocation()
  const editId = Number(new URLSearchParams(useSearch()).get("edit"))
  const [creating, setCreating] = useState(false)
  const { data: plans, isLoading, isError, refetch } = useQuery({ queryKey: ["plans"], queryFn: fetchPlans, staleTime: 30_000 })
  const { data: prebuiltTemplates = [] } = useQuery({ queryKey: ["plansPrebuilt"], queryFn: fetchPrebuiltTemplates, staleTime: Infinity })

  const editing = plans?.find(p => p.id === editId && p.templateType === "custom")
  const edit = (id: number) => {
    navigate("/progress?tab=plans&edit=" + id)
    window.scrollTo(0, 0)
  }
  if (creating || editing) return <PlanBuilder key={editing?.id ?? "new"} plan={editing} templates={prebuiltTemplates}
    onClose={() => { setCreating(false); if (editId) navigate("/progress?tab=plans", { replace: true }) }} />

  const activePlans = plans?.filter((p) => p.currentWeek <= p.totalWeeks) ?? []
  const completedPlans = plans?.filter((p) => p.currentWeek > p.totalWeeks) ?? []

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-muted-foreground text-sm">Structure your training toward a goal or event.</p>
        </div>
        <Button className="gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 font-bold"
          onClick={() => setCreating(true)}>
          <Plus className="size-4" /> New Plan
        </Button>
      </div>

      {isError ? (
        <p role="alert">Couldn’t load your plans. <Button variant="outline" onClick={() => refetch()}>Try again</Button></p>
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
            <Button variant="outline" onClick={() => setCreating(true)}>Create your first plan</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {activePlans.length > 0 && (
            <>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Active ({activePlans.length})</p>
              {activePlans.map((plan) => <PlanCard key={plan.id} plan={plan} edit={() => edit(plan.id)} />)}
            </>
          )}
          {completedPlans.length > 0 && (
            <div className="pt-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">Completed ({completedPlans.length})</p>
              {completedPlans.map((plan) => <PlanCard key={plan.id} plan={plan} edit={() => edit(plan.id)} />)}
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
  const [liftExerciseFilter, setLiftExerciseFilter] = useState("all")

  const runParams = { weeks: Number(weeks) }
  const liftParams = liftExerciseFilter === "all" ? runParams : { ...runParams, exerciseName: liftExerciseFilter }
  const runs = useGetRunStats(runParams, {
    query: { queryKey: getGetRunStatsQueryKey(runParams), enabled: sport === "run" },
  })
  const lifts = useGetLiftStats(liftParams, {
    query: { queryKey: getGetLiftStatsQueryKey(liftParams), enabled: sport === "strength" },
  })
  const runStats = runs.data
  const mostFrequent = [...(runStats?.typeBreakdown ?? [])].sort((a, b) => b.count - a.count)[0]
  const liftStats = lifts.data
  const { data: exerciseNames } = useGetExerciseNames({
    query: { queryKey: getGetExerciseNamesQueryKey(), enabled: sport === "strength" },
  })

  // Plans remain independent. Only running and strength have plan overlays.
  const { data: plans } = useQuery({
    queryKey: ["plans"], queryFn: fetchPlans, staleTime: 60_000, enabled: sport === "run" || sport === "strength",
  })

  // Pick the best active plan for each chart overlay
  const activePlanWithMileage = useMemo(() =>
    plans?.filter((p) => p.currentWeek > 0 && p.currentWeek <= p.totalWeeks && p.focusAreas.includes("Endurance") && p.startDate)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0] ?? null,
    [plans]
  )
  const activePlanWithStrength = useMemo(() =>
    plans?.filter((p) => p.currentWeek > 0 && p.currentWeek <= p.totalWeeks &&
      (p.focusAreas.includes("Strength") || p.focusAreas.includes("Hypertrophy")) && p.startDate)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0] ?? null,
    [plans]
  )

  // Merge projected mileage into run chart data
  const runChartData = useMemo(() => {
    if (!runStats?.weeklyMileage) return []
    return runStats.weeklyMileage.map((w: { week: string; mileage: number }) => {
      const proj = activePlanWithMileage
        ? getProjectedForWeek(w.week, activePlanWithMileage).mileage
        : null
      return { ...w, projectedMileage: proj }
    })
  }, [runStats, activePlanWithMileage])

  const averageTonnagePerLift = useMemo(() => {
    const loggedWeeks = liftStats?.weeklyTonnage.filter((week) => week.sessionCount > 0) ?? []
    const totalSessions = loggedWeeks.reduce((sum, week) => sum + week.sessionCount, 0)
    if (totalSessions === 0) return 0
    return loggedWeeks.reduce((sum, week) => sum + week.tonnage, 0) / totalSessions
  }, [liftStats])

  // Estimate planned weekly tonnage using the athlete's recent average per-session volume.
  const liftChartData = useMemo(() => {
    if (!liftStats?.weeklyTonnage) return []
    return liftStats.weeklyTonnage.map((w: { week: string; tonnage: number }) => {
      const plannedSessions = activePlanWithStrength
        ? getProjectedForWeek(w.week, activePlanWithStrength).sessions
        : null
      const projectedTonnage = plannedSessions != null && averageTonnagePerLift > 0
        ? Math.round(averageTonnagePerLift * plannedSessions)
        : null
      return { ...w, projectedTonnage }
    })
  }, [liftStats, activePlanWithStrength, averageTonnagePerLift])

  const hasRunProjection = activePlanWithMileage != null
  const hasLiftProjection = activePlanWithStrength != null && averageTonnagePerLift > 0

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight font-sans flex items-center gap-2">
            <ChartIcon className="size-8 text-primary" />
            Progress
          </h1>
          <p className="text-muted-foreground mt-1">Track your training and manage your plans.</p>
        </div>
      </div>

      <Tabs value={showingPlans ? "plans" : "trends"} className="w-full"
        onValueChange={value => navigate(value === "plans" ? "/progress?tab=plans" : "/progress")}>
        <TabsList aria-label="Progress" className="grid w-full max-w-sm grid-cols-2 bg-muted/50 p-1">
          <TabsTrigger value="trends" className="font-bold data-[state=active]:bg-card">
            <ChartIcon className="mr-1.5 size-4" /> Trends
          </TabsTrigger>
          <TabsTrigger value="plans" className="font-bold data-[state=active]:bg-card">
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

          {sport === "run" && (runs.isError ? <StatsError retry={() => runs.refetch()} /> : !runStats ? (
            <Skeleton className="h-[400px] w-full" />
          ) : (
            <>
              <p className="text-xs text-muted-foreground">Totals are all-time. The timeframe applies to weekly mileage.</p>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <Card className="min-w-0"><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Total Miles</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="break-words font-mono text-xl font-bold sm:text-2xl text-primary">{formatDistance(runStats.totalMiles)}</div>
                    <p className="text-xs text-muted-foreground mt-1">across {runStats.totalRuns} runs</p>
                  </CardContent>
                </Card>
                <Card className="min-w-0"><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Longest Run</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="break-words font-mono text-xl font-bold sm:text-2xl">{formatDistance(runStats.longestRun)} <span className="text-sm font-sans font-normal text-muted-foreground">mi</span></div>
                    <p className="text-xs text-muted-foreground mt-1">max distance</p>
                  </CardContent>
                </Card>
                <Card className="min-w-0"><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Avg Pace</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="break-words font-mono text-xl font-bold sm:text-2xl">{formatPace(runStats.avgPace)}</div>
                    <p className="text-xs text-muted-foreground mt-1">across all runs</p>
                  </CardContent>
                </Card>
                <Card className="min-w-0"><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Most Frequent</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0 flex flex-col justify-center">
                    {mostFrequent ? (
                      <Badge variant="outline" className={cn("w-fit max-w-full whitespace-normal break-words uppercase font-bold text-sm", getRunTypeColor(mostFrequent.type))}>
                        {mostFrequent.type}
                      </Badge>
                    ) : <span className="text-muted-foreground">--</span>}
                  </CardContent>
                </Card>
              </div>

              <Card className="bg-card border-border pt-4">
                <CardContent>
                  <div className="flex items-center justify-between mb-5 flex-wrap gap-2">
                    <h3 className="text-lg font-bold flex items-center gap-2">
                      <ChartIcon className="size-5 text-primary" /> Weekly Mileage
                    </h3>
                    {hasRunProjection && (
                      <div className="flex items-center gap-4 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1.5">
                          <span className="inline-block w-6 h-0.5 bg-primary rounded" />
                          Actual
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="inline-block w-6 border-t-2 border-dashed border-[var(--plot-run-plan)]" />
                          Projected Plan Volume ({activePlanWithMileage!.name})
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="h-[280px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={runChartData} margin={{ top: 5, right: 20, bottom: 5, left: -20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                        <XAxis dataKey="week" stroke="hsl(var(--muted-foreground))" fontSize={12}
                          tickFormatter={(v) => trainingDate(v).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                          tickMargin={10} />
                        <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12}
                          tickFormatter={(v) => `${v} mi`} />
                        <Tooltip content={<ChartTooltip unit="mi" />} />
                        {hasRunProjection && <Legend verticalAlign="top" height={0} wrapperStyle={{ display: "none" }} />}
                        <Line type="monotone" dataKey="mileage" name="Actual" stroke="hsl(var(--primary))"
                          strokeWidth={3} dot={{ r: 4, fill: "hsl(var(--primary))", strokeWidth: 0 }}
                          activeDot={{ r: 6 }} connectNulls />
                        {hasRunProjection && (
                          <Line type="stepAfter" dataKey="projectedMileage" name="Projected Plan Volume"
                            stroke="var(--plot-run-plan)" strokeWidth={2} strokeDasharray="6 4"
                            dot={false} activeDot={{ r: 4, fill: "var(--plot-run-plan)" }} connectNulls />
                        )}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  {!hasRunProjection && (
                    <p className="text-xs text-muted-foreground text-center mt-3">
                      Create an Endurance plan in Progress → Plans to see projected mileage.
                    </p>
                  )}
                </CardContent>
              </Card>
            </>
          ))}

          {sport === "strength" && (lifts.isError ? <StatsError retry={() => lifts.refetch()} /> : !liftStats ? (
            <Skeleton className="h-[400px] w-full" />
          ) : (
            <>
              <p className="text-xs text-muted-foreground">Totals and records are all-time. Filters apply to weekly tonnage.</p>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <Card><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Total Volume</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="text-3xl font-bold font-mono text-accent">{formatTonnage(liftStats.totalTonnage)}</div>
                    <p className="text-xs text-muted-foreground mt-1">pounds moved</p>
                  </CardContent>
                </Card>
                <Card><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Total Sessions</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="text-3xl font-bold font-mono">{liftStats.totalSessions}</div>
                    <p className="text-xs text-muted-foreground mt-1">workouts logged</p>
                  </CardContent>
                </Card>
                <Card><CardHeader className="p-4 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Exercises Tracked</CardTitle></CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="text-3xl font-bold font-mono">{liftStats.exerciseBests.length}</div>
                    <p className="text-xs text-muted-foreground mt-1">unique movements</p>
                  </CardContent>
                </Card>
              </div>

              <Card className="bg-card border-border pt-4">
                <CardContent>
                  <div className="flex items-center justify-between mb-5 flex-wrap gap-2">
                    <h3 className="text-lg font-bold flex items-center gap-2">
                      <ChartIcon className="size-5 text-accent" /> Weekly Tonnage
                    </h3>
                    {hasLiftProjection && (
                      <div className="flex items-center gap-4 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1.5">
                          <span className="inline-block w-4 h-3 rounded-sm bg-[var(--plot-lift)]/80" />
                          Actual volume
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="inline-block w-6 border-t-2 border-dashed border-[var(--plot-lift-plan)]" />
                          Projected Plan Volume ({activePlanWithStrength!.name})
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="h-[280px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={liftChartData} margin={{ top: 5, right: 20, bottom: 5, left: -20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                        <XAxis dataKey="week" stroke="hsl(var(--muted-foreground))" fontSize={12}
                          tickFormatter={(v) => trainingDate(v).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                          tickMargin={10} />
                        <YAxis yAxisId="tonnage" stroke="hsl(var(--muted-foreground))" fontSize={12}
                          tickFormatter={(v) => `${(v / 1000).toFixed(1)}k`} />
                        <Tooltip content={<ChartTooltip unit="lbs" />} cursor={{ fill: "hsl(var(--muted)/0.3)" }} />
                        <Bar yAxisId="tonnage" dataKey="tonnage" name="Tonnage"
                          fill="var(--plot-lift)" radius={[4, 4, 0, 0]} />
                        {hasLiftProjection && (
                          <Line yAxisId="tonnage" type="stepAfter" dataKey="projectedTonnage"
                            name="Projected Plan Volume" stroke="var(--plot-lift-plan)" strokeWidth={2}
                            strokeDasharray="6 4" dot={false}
                            activeDot={{ r: 4, fill: "var(--plot-lift-plan)" }} connectNulls />
                        )}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                  {!hasLiftProjection && (
                    <p className="text-xs text-muted-foreground text-center mt-3">
                      {activePlanWithStrength
                        ? "Log lifting sessions with sets and weights to establish a tonnage baseline for this plan."
                        : "Create a Strength or Hypertrophy plan in Progress → Plans to see projected lifting volume."}
                    </p>
                  )}
                </CardContent>
              </Card>

              {liftStats.exerciseBests.length > 0 && (
                <Card className="bg-card border-border">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Trophy className="size-5 text-yellow-500" /> Personal Records (e1RM)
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
                              <TableCell className="text-right font-mono text-muted-foreground">
                                {best.bestWeightLbs} lbs × {best.bestReps}
                              </TableCell>
                              <TableCell className="text-right font-mono font-bold text-accent">
                                {Math.round(best.estimatedOneRepMax)} lbs
                              </TableCell>
                              <TableCell className="text-right font-mono text-muted-foreground hidden sm:table-cell">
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

          {sport !== "run" && sport !== "strength" && <ActivityTrends sport={sport} weeks={Number(weeks)} />}
        </TabsContent>

        {/* ── PLANS TAB ───────────────────────────────────────────────────── */}
        <TabsContent value="plans" className="mt-6">
          <PlansTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
