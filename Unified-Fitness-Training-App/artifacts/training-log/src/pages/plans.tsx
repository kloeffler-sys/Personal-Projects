import { localDateInput } from "@/lib/training"
import { useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { useForm, Controller } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import {
  Target, Plus, Pencil, Trash2, ChevronDown, ChevronUp,
  Calendar, Clock, Dumbbell, Activity, Zap, Mountain, Brain,
  CheckCircle2, X, BarChart2, FlameKindling
} from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { useGetTrainingProfile } from "@workspace/api-client-react"

const API = import.meta.env.BASE_URL.replace(/\/$/, "")

// ─── Types ────────────────────────────────────────────────────────────────────

interface PlanPhase {
  id: number
  planId: number
  phaseName: string
  weekStart: number
  weekEnd: number
  weeklyMileageTarget: number | null
  weeklyStrengthSessions: number | null
  weeklySpeedSessions: number | null
  notes: string | null
}

interface TrainingPlan {
  id: number
  name: string
  eventName: string | null
  targetDate: string | null
  startDate: string | null
  totalWeeks: number
  focusAreas: string[]
  templateType: string
  prebuiltKey: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
  currentWeek: number
  daysRemaining: number | null
  phases: PlanPhase[]
}

interface PrebuiltTemplate {
  key: string
  name: string
  totalWeeks: number
  focusAreas: string[]
}

// ─── API helpers ──────────────────────────────────────────────────────────────

async function fetchPlans(): Promise<TrainingPlan[]> {
  const r = await fetch(`${API}/api/plans`)
  if (!r.ok) throw new Error("Failed to fetch plans")
  return r.json()
}

async function fetchPrebuiltTemplates(): Promise<PrebuiltTemplate[]> {
  const r = await fetch(`${API}/api/plans/prebuilt-templates`)
  if (!r.ok) throw new Error("Failed to fetch templates")
  return r.json()
}

async function deletePlan(id: number): Promise<void> {
  const r = await fetch(`${API}/api/plans/${id}`, { method: "DELETE" })
  if (!r.ok) throw new Error("Failed to delete plan")
}

async function createPlan(body: object): Promise<TrainingPlan> {
  const r = await fetch(`${API}/api/plans`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw new Error("Failed to create plan")
  return r.json()
}

async function updatePhaseNotes(planId: number, phaseId: number, patch: object): Promise<void> {
  await fetch(`${API}/api/plans/${planId}/phases/${phaseId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  })
}

async function updatePlanNotes(planId: number, notes: string): Promise<void> {
  await fetch(`${API}/api/plans/${planId}/notes`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ notes }),
  })
}

// ─── Constants ────────────────────────────────────────────────────────────────

const FOCUS_AREAS = [
  { value: "Endurance", icon: Activity, color: "text-blue-400", bg: "bg-blue-400/10 border-blue-400/30" },
  { value: "Strength", icon: Dumbbell, color: "text-orange-400", bg: "bg-orange-400/10 border-orange-400/30" },
  { value: "Speed", icon: Zap, color: "text-yellow-400", bg: "bg-yellow-400/10 border-yellow-400/30" },
  { value: "Power", icon: FlameKindling, color: "text-red-400", bg: "bg-red-400/10 border-red-400/30" },
  { value: "Hypertrophy", icon: Mountain, color: "text-purple-400", bg: "bg-purple-400/10 border-purple-400/30" },
]

const PHASE_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  Base:   { bg: "bg-blue-500/10",   text: "text-blue-400",   border: "border-blue-500/30" },
  Build:  { bg: "bg-green-500/10",  text: "text-green-400",  border: "border-green-500/30" },
  Peak:   { bg: "bg-orange-500/10", text: "text-orange-400", border: "border-orange-500/30" },
  Taper:  { bg: "bg-purple-500/10", text: "text-purple-400", border: "border-purple-500/30" },
}

function phaseColor(name: string) {
  return PHASE_COLORS[name] ?? { bg: "bg-muted/30", text: "text-muted-foreground", border: "border-border/40" }
}

function formatDate(ds: string) {
  return new Date(ds + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

// ─── New Plan Form ─────────────────────────────────────────────────────────────

const planFormSchema = z.object({
  name: z.string().min(1, "Name required"),
  eventName: z.string().optional(),
  targetDate: z.string().optional(),
  startDate: z.string().optional(),
  totalWeeks: z.coerce.number().int().min(1).max(104),
  focusAreas: z.array(z.string()).min(1, "Choose at least one focus"),
  mode: z.enum(["custom", "prebuilt"]),
  prebuiltKey: z.string().optional(),
  notes: z.string().optional(),
})
type PlanFormValues = z.infer<typeof planFormSchema>

function NewPlanForm({ onClose, prebuiltTemplates }: { onClose: () => void; prebuiltTemplates: PrebuiltTemplate[] }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { data: trainingProfile } = useGetTrainingProfile()
  const [mode, setMode] = useState<"custom" | "prebuilt">("custom")

  const form = useForm<PlanFormValues>({
    resolver: zodResolver(planFormSchema),
    defaultValues: {
      name: "",
      eventName: "",
      targetDate: "",
      startDate: localDateInput(),
      totalWeeks: 12,
      focusAreas: [],
      mode: "custom",
      prebuiltKey: "",
      notes: "",
    },
  })

  const createMutation = useMutation({
    mutationFn: createPlan,
    onSuccess: () => {
      toast({ title: "Plan created!" })
      queryClient.invalidateQueries({ queryKey: ["plans"] })
      onClose()
    },
    onError: () => toast({ title: "Failed to create plan", variant: "destructive" }),
  })

  function handlePrebuiltSelect(key: string) {
    const tmpl = prebuiltTemplates.find((t) => t.key === key)
    if (!tmpl) return
    form.setValue("prebuiltKey", key)
    form.setValue("name", tmpl.name)
    form.setValue("totalWeeks", tmpl.totalWeeks)
    form.setValue("focusAreas", tmpl.focusAreas)
  }

  function onSubmit(values: PlanFormValues) {
    createMutation.mutate({
      name: values.name,
      eventName: values.eventName || null,
      targetDate: values.targetDate || null,
      startDate: values.startDate || null,
      totalWeeks: values.totalWeeks,
      focusAreas: values.focusAreas,
      templateType: values.mode,
      prebuiltKey: values.mode === "prebuilt" ? (values.prebuiltKey || null) : null,
      notes: values.notes || null,
    })
  }

  const selectedFocusAreas = form.watch("focusAreas")
  const recommendedTemplates = [...prebuiltTemplates].sort((a, b) => {
    const score = (template: PrebuiltTemplate) => {
      const text = `${template.key} ${template.name}`.toLowerCase()
      const sportScore = trainingProfile?.primarySport === "running"
        ? (/(run|race|marathon|endurance|trail)/.test(text) ? 3 : 0)
        : trainingProfile?.primarySport === "strength"
          ? (/(strength|lift|hypertrophy|power)/.test(text) ? 3 : 0)
          : trainingProfile?.primarySport === "hybrid"
            ? (/(hybrid|balanced|run.*strength)/.test(text) ? 3 : 0)
            : 0
      const focusScore = (trainingProfile?.focusAreas ?? []).filter((focus) => template.focusAreas.includes(focus)).length
      return sportScore + focusScore * 2
    }
    return score(b) - score(a) || a.name.localeCompare(b.name)
  })

  return (
    <Card className="border-primary/30 bg-primary/5 animate-in slide-in-from-top-4 duration-200">
      <CardHeader className="pb-4 flex flex-row items-center justify-between gap-4">
        <CardTitle className="text-xl">Create New Plan</CardTitle>
        <Button variant="ghost" size="icon" className="size-7" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Mode toggle */}
        <div className="flex gap-2">
          <Button
            type="button"
            variant={mode === "prebuilt" ? "default" : "outline"}
            size="sm"
            onClick={() => { setMode("prebuilt"); form.setValue("mode", "prebuilt") }}
          >
            Load Pre-built
          </Button>
          <Button
            type="button"
            variant={mode === "custom" ? "default" : "outline"}
            size="sm"
            onClick={() => { setMode("custom"); form.setValue("mode", "custom") }}
          >
            Custom Builder
          </Button>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            {/* Pre-built selector */}
            {mode === "prebuilt" && (
              <div className="space-y-2">
                <label className="text-sm font-medium">Pre-built Template</label>
                <select
                  className="w-full h-10 rounded-md border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  onChange={(e) => handlePrebuiltSelect(e.target.value)}
                  defaultValue=""
                >
                  <option value="">Choose a template…</option>
                  {recommendedTemplates.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.name} ({t.totalWeeks} weeks)
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField control={form.control} name="name" render={({ field }) => (
                <FormItem>
                  <FormLabel>Plan Name *</FormLabel>
                  <FormControl><Input placeholder="e.g. MDH 116-Miler Prep" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="eventName" render={({ field }) => (
                <FormItem>
                  <FormLabel>Event Name</FormLabel>
                  <FormControl><Input placeholder="e.g. Moab Desert HARM 116" {...field} /></FormControl>
                </FormItem>
              )} />
              <FormField control={form.control} name="targetDate" render={({ field }) => (
                <FormItem>
                  <FormLabel>Target / Race Date</FormLabel>
                  <FormControl><Input type="date" {...field} /></FormControl>
                </FormItem>
              )} />
              <FormField control={form.control} name="startDate" render={({ field }) => (
                <FormItem>
                  <FormLabel>Plan Start Date</FormLabel>
                  <FormControl><Input type="date" {...field} /></FormControl>
                </FormItem>
              )} />
              <FormField control={form.control} name="totalWeeks" render={({ field }) => (
                <FormItem>
                  <FormLabel>Total Weeks</FormLabel>
                  <FormControl>
                    <Input type="number" min="1" max="104" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </div>

            {/* Focus areas */}
            <div className="space-y-3">
              <label className="text-sm font-medium">
                Focus Areas *
                <span className="text-muted-foreground font-normal ml-2 text-xs">
                  (shapes the generated phase plan)
                </span>
              </label>
              <Controller
                control={form.control}
                name="focusAreas"
                render={({ field }) => (
                  <div className="flex flex-wrap gap-2">
                    {FOCUS_AREAS.map(({ value, icon: Icon, color, bg }) => {
                      const selected = field.value.includes(value)
                      return (
                        <button
                          key={value}
                          type="button"
                          onClick={() => {
                            field.onChange(
                              selected ? field.value.filter((v) => v !== value) : [...field.value, value]
                            )
                          }}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-sm font-medium transition-all ${
                            selected ? `${bg} ${color} border-current` : "border-border/50 text-muted-foreground hover:border-border"
                          }`}
                        >
                          {selected && <CheckCircle2 className="size-3" />}
                          <Icon className="size-3.5" />
                          {value}
                        </button>
                      )
                    })}
                  </div>
                )}
              />
              {form.formState.errors.focusAreas && (
                <p className="text-xs text-destructive">{form.formState.errors.focusAreas.message}</p>
              )}
            </div>

            {/* Selected areas preview */}
            {selectedFocusAreas.length > 0 && (
              <div className="rounded-lg bg-muted/30 border border-border/40 p-4 text-sm text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground text-xs uppercase tracking-wider mb-2">Generated Plan Preview</p>
                <p>A phased plan (Base → Build → Peak → Taper) will be auto-generated.</p>
                {selectedFocusAreas.includes("Endurance") && <p>• High weekly mileage, long runs as priority.</p>}
                {(selectedFocusAreas.includes("Strength") || selectedFocusAreas.includes("Hypertrophy")) && <p>• 2–3 strength sessions per week; heavy compounds.</p>}
                {(selectedFocusAreas.includes("Speed") || selectedFocusAreas.includes("Power")) && <p>• Speed/track sessions added in Build & Peak phases.</p>}
              </div>
            )}

            <FormField control={form.control} name="notes" render={({ field }) => (
              <FormItem>
                <FormLabel>Notes</FormLabel>
                <FormControl>
                  <Textarea placeholder="Any additional context for this plan…" className="resize-none" rows={2} {...field} />
                </FormControl>
              </FormItem>
            )} />

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button
                type="submit"
                disabled={createMutation.isPending}
                className="bg-primary text-primary-foreground hover:bg-primary/90 font-bold px-8"
              >
                {createMutation.isPending ? "Generating…" : "Create Plan"}
              </Button>
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}

// ─── Phase editor row ─────────────────────────────────────────────────────────

function PhaseRow({ phase, planId, onUpdated }: { phase: PlanPhase; planId: number; onUpdated: () => void }) {
  const [editing, setEditing] = useState(false)
  const [notes, setNotes] = useState(phase.notes ?? "")
  const [mileage, setMileage] = useState(phase.weeklyMileageTarget != null ? String(phase.weeklyMileageTarget) : "")
  const [strength, setStrength] = useState(phase.weeklyStrengthSessions != null ? String(phase.weeklyStrengthSessions) : "")
  const [speed, setSpeed] = useState(phase.weeklySpeedSessions != null ? String(phase.weeklySpeedSessions) : "")
  const { toast } = useToast()
  const colors = phaseColor(phase.phaseName)

  async function save() {
    await updatePhaseNotes(planId, phase.id, {
      notes: notes || null,
      weeklyMileageTarget: mileage ? parseFloat(mileage) : null,
      weeklyStrengthSessions: strength ? parseInt(strength) : null,
      weeklySpeedSessions: speed ? parseInt(speed) : null,
    })
    toast({ title: `${phase.phaseName} phase updated` })
    setEditing(false)
    onUpdated()
  }

  return (
    <div className={`rounded-lg border p-4 space-y-3 ${colors.bg} ${colors.border}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`text-sm font-bold ${colors.text}`}>{phase.phaseName}</span>
          <span className="text-xs text-muted-foreground">
            Wk {phase.weekStart}–{phase.weekEnd}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {phase.weeklyMileageTarget != null && (
            <span className="flex items-center gap-1"><Activity className="size-3" />{phase.weeklyMileageTarget} mi/wk</span>
          )}
          {phase.weeklyStrengthSessions != null && (
            <span className="flex items-center gap-1"><Dumbbell className="size-3" />{phase.weeklyStrengthSessions}× lifts</span>
          )}
          {phase.weeklySpeedSessions != null && (
            <span className="flex items-center gap-1"><Zap className="size-3" />{phase.weeklySpeedSessions}× speed</span>
          )}
          <Button variant="ghost" size="icon" className="size-6" onClick={() => setEditing(!editing)}>
            <Pencil className="size-3" />
          </Button>
        </div>
      </div>

      {editing && (
        <div className="space-y-3 pt-2 border-t border-border/30">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-muted-foreground">Mi/wk</label>
              <Input type="number" step="0.5" value={mileage} onChange={(e) => setMileage(e.target.value)} className="h-8 text-sm mt-1" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Lifts/wk</label>
              <Input type="number" min="0" max="7" value={strength} onChange={(e) => setStrength(e.target.value)} className="h-8 text-sm mt-1" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Speed/wk</label>
              <Input type="number" min="0" max="7" value={speed} onChange={(e) => setSpeed(e.target.value)} className="h-8 text-sm mt-1" />
            </div>
          </div>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Phase notes…" className="resize-none text-sm" rows={2} />
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="sm" onClick={save} className="font-semibold">Save</Button>
          </div>
        </div>
      )}

      {!editing && phase.notes && (
        <p className="text-xs text-muted-foreground italic leading-relaxed">{phase.notes}</p>
      )}
    </div>
  )
}

// ─── Plan card ────────────────────────────────────────────────────────────────

function PlanCard({ plan, onDeleted }: { plan: TrainingPlan; onDeleted: () => void }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState(false)
  const [editingNotes, setEditingNotes] = useState(false)
  const [notesValue, setNotesValue] = useState(plan.notes ?? "")
  const [confirmDelete, setConfirmDelete] = useState(false)

  const progress = Math.min(100, Math.round(((plan.currentWeek - 1) / plan.totalWeeks) * 100))
  const isComplete = plan.currentWeek > plan.totalWeeks

  const deleteMutation = useMutation({
    mutationFn: () => deletePlan(plan.id),
    onSuccess: () => {
      toast({ title: "Plan deleted" })
      queryClient.invalidateQueries({ queryKey: ["plans"] })
      onDeleted()
    },
    onError: () => toast({ title: "Failed to delete plan", variant: "destructive" }),
  })

  async function saveNotes() {
    await updatePlanNotes(plan.id, notesValue)
    queryClient.invalidateQueries({ queryKey: ["plans"] })
    setEditingNotes(false)
    toast({ title: "Notes saved" })
  }

  return (
    <Card className={`border-border/60 ${isComplete ? "opacity-70" : ""}`}>
      <CardContent className="p-5 space-y-4">
        {/* Header row */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-xl truncate">{plan.name}</h3>
              {isComplete && <Badge variant="outline" className="text-muted-foreground border-muted-foreground/30 text-xs">Complete</Badge>}
              {plan.templateType === "prebuilt" && <Badge variant="secondary" className="text-xs">Pre-built</Badge>}
            </div>
            {plan.eventName && (
              <p className="text-sm text-primary font-medium mt-0.5">{plan.eventName}</p>
            )}
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground mt-1.5">
              {plan.targetDate && (
                <span className="flex items-center gap-1">
                  <Target className="size-3" />
                  {formatDate(plan.targetDate)}
                </span>
              )}
              {plan.daysRemaining != null && !isComplete && (
                <span className="flex items-center gap-1">
                  <Clock className="size-3" />
                  {plan.daysRemaining}d remaining
                </span>
              )}
              <span className="flex items-center gap-1">
                <Calendar className="size-3" />
                Wk {Math.min(plan.currentWeek, plan.totalWeeks)} / {plan.totalWeeks}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button variant="ghost" size="icon" className="size-7" onClick={() => setExpanded(!expanded)}>
              {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </Button>
            {confirmDelete ? (
              <div className="flex items-center gap-1 bg-destructive/10 border border-destructive/30 rounded px-2 py-1">
                <span className="text-xs text-destructive font-medium">Delete?</span>
                <Button variant="destructive" size="sm" className="h-6 text-xs px-2" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}>Yes</Button>
                <Button variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={() => setConfirmDelete(false)}>No</Button>
              </div>
            ) : (
              <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-destructive" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="size-3.5" />
              </Button>
            )}
          </div>
        </div>

        {/* Focus area badges */}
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

        {/* Progress bar */}
        {!isComplete && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Week {plan.currentWeek} of {plan.totalWeeks}</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 rounded-full bg-muted/50 overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {/* Expandable detail */}
        {expanded && (
          <div className="space-y-4 pt-2 border-t border-border/40">
            {/* Phases */}
            {plan.phases.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <BarChart2 className="size-3" /> Training Phases
                </p>
                <div className="space-y-2">
                  {plan.phases.map((phase) => (
                    <PhaseRow
                      key={phase.id}
                      phase={phase}
                      planId={plan.id}
                      onUpdated={() => queryClient.invalidateQueries({ queryKey: ["plans"] })}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Plan notes */}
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
                  <Textarea
                    value={notesValue}
                    onChange={(e) => setNotesValue(e.target.value)}
                    className="resize-none text-sm"
                    rows={3}
                    placeholder="Add notes about this plan…"
                  />
                  <div className="flex gap-2 justify-end">
                    <Button variant="ghost" size="sm" onClick={() => setEditingNotes(false)}>Cancel</Button>
                    <Button size="sm" onClick={saveNotes} className="font-semibold">Save</Button>
                  </div>
                </div>
              ) : plan.notes ? (
                <p className="text-sm text-muted-foreground leading-relaxed">{plan.notes}</p>
              ) : (
                <p className="text-xs text-muted-foreground/50 italic">No notes yet. Click Edit to add some.</p>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Plans() {
  const [showForm, setShowForm] = useState(false)

  const { data: plans, isLoading: plansLoading } = useQuery({
    queryKey: ["plans"],
    queryFn: fetchPlans,
    staleTime: 30_000,
  })

  const { data: prebuiltTemplates = [] } = useQuery({
    queryKey: ["plansPrebuilt"],
    queryFn: fetchPrebuiltTemplates,
    staleTime: Infinity,
  })

  const activePlans = plans?.filter((p) => p.currentWeek <= p.totalWeeks) ?? []
  const completedPlans = plans?.filter((p) => p.currentWeek > p.totalWeeks) ?? []

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="size-10 rounded-full bg-primary/15 flex items-center justify-center">
            <Target className="size-5 text-primary" />
          </div>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Plans & Goals</h1>
            <p className="text-muted-foreground mt-1">Structured training toward your next event.</p>
          </div>
        </div>
        <Button
          className="bg-primary text-primary-foreground hover:bg-primary/90 font-bold shrink-0"
          onClick={() => setShowForm(!showForm)}
        >
          {showForm ? <><X className="size-4 mr-2" />Cancel</> : <><Plus className="size-4 mr-2" />New Plan</>}
        </Button>
      </div>

      {/* Create form */}
      {showForm && (
        <NewPlanForm
          onClose={() => setShowForm(false)}
          prebuiltTemplates={prebuiltTemplates}
        />
      )}

      {/* Active plans */}
      {plansLoading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => <Skeleton key={i} className="h-48" />)}
        </div>
      ) : activePlans.length === 0 && !showForm ? (
        <Card className="border-dashed border-border/50">
          <CardContent className="p-12 flex flex-col items-center justify-center text-center gap-4">
            <div className="size-16 rounded-full bg-muted/40 flex items-center justify-center">
              <Target className="size-8 text-muted-foreground/50" />
            </div>
            <div>
              <p className="font-semibold text-lg">No active plans</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                Create a training plan to track your progress toward an event or goal.
              </p>
            </div>
            <Button variant="outline" className="mt-2" onClick={() => setShowForm(true)}>
              Create your first plan
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {activePlans.length > 0 && (
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Active Plans ({activePlans.length})
            </p>
          )}
          {activePlans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} onDeleted={() => {}} />
          ))}
        </div>
      )}

      {/* Completed plans */}
      {completedPlans.length > 0 && (
        <div className="space-y-4 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Completed ({completedPlans.length})
          </p>
          {completedPlans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} onDeleted={() => {}} />
          ))}
        </div>
      )}
    </div>
  )
}
