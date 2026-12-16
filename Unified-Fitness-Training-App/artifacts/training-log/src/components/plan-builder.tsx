import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react"
import { useGetTrainingProfile } from "@workspace/api-client-react"
import { addDays, outlineError, programmingSchema, programmingWindow, validDate, weeksBetween, type Cadence, type PlanSession } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { PlanScan, type PlanScanSuggestion } from "@/components/plan-scan"
import { PlanOutline, alignPhases, newPhase, type Phase } from "@/components/plan-outline"
import { PlanSchedule } from "@/components/plan-schedule"
import { useToast } from "@/hooks/use-toast"
import { savePlan, type PrebuiltTemplate, type TrainingPlan } from "@/lib/plans"
import { localDateInput } from "@/lib/training"
import { cn } from "@/lib/utils"

const steps = ["Goal", "Outline", "Schedule"]
const focuses = ["Endurance", "Strength", "Speed", "Power", "Hypertrophy"]

export function PlanBuilder({ plan: initial, templates, onClose }: {
  plan?: TrainingPlan; templates: PrebuiltTemplate[]; onClose: () => void
}) {
  // Keep the same revision while editing, even if a background refetch
  // finds a newer plan. The API will flag the conflict on save.
  const [plan] = useState(initial)
  const { toast } = useToast()
  const client = useQueryClient()
  const { data: profile } = useGetTrainingProfile()
  const today = localDateInput()
  const [step, setStep] = useState(plan ? 2 : 0)
  const [custom, setCustom] = useState(true)
  const [key, setKey] = useState("")
  const [name, setName] = useState(plan?.name ?? "")
  const [event, setEvent] = useState(plan?.eventName ?? "")
  const [start, setStart] = useState(plan?.startDate || plan?.createdAt.slice(0, 10) || today)
  const [target, setTarget] = useState(plan?.targetDate ?? "")
  const [manualWeeks, setManualWeeks] = useState(plan?.totalWeeks ?? 12)
  const [focus, setFocus] = useState(plan?.focusAreas ?? [])
  const [notes, setNotes] = useState(plan?.notes ?? "")
  const [phases, setPhases] = useState<Phase[]>(plan?.phases ?? [])
  // Keep the editable schedule separate from read-only workout outcomes.
  const [original] = useState(() => plan?.programming ? programmingSchema.parse(plan.programming).sessions : [])
  const [sessions, setSessions] = useState<PlanSession[]>(original)
  const [cadence, setCadence] = useState<Cadence>({
    interval: plan?.programming?.interval ?? "weeks", weeks: plan?.programming?.weeks ?? 1,
  })
  const [scanned, setScanned] = useState<PlanSession[]>([])
  const [skipped, setSkipped] = useState(0)
  const [error, setError] = useState("")
  const weeks = target ? weeksBetween(start, target) : manualWeeks
  const validWeeks = Number.isInteger(weeks) && weeks >= 1 && weeks <= 104
  const end = target || (validDate(start) && validWeeks ? addDays(start, weeks * 7 - 1) : "")
  const outline = alignPhases(phases, weeks)
  const save = useMutation({
    mutationFn: () => savePlan({
      name: name.trim(), eventName: event.trim() || null, startDate: start, targetDate: target || null,
      totalWeeks: weeks, focusAreas: focus, notes: notes.trim() || null, updatedAt: plan?.updatedAt,
      templateType: custom ? "custom" : "prebuilt", prebuiltKey: custom ? null : key,
      phases: custom ? outline : undefined,
      programming: custom ? { ...cadence, sessions } : undefined,
    }, plan?.id),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["plans"] })
      toast({ title: plan ? "Plan updated" : "Plan created" })
      onClose()
    },
    onError: (reason: Error) => setError(reason.message),
  })

  function selectTemplate(value: string) {
    setKey(value)
    const template = templates.find(t => t.key === value)
    if (!template) return
    setName(template.name)
    setManualWeeks(template.totalWeeks)
    setFocus(template.focusAreas)
  }

  function applyScan(suggestion: PlanScanSuggestion) {
    if (suggestion.name) setName(suggestion.name)
    if (suggestion.startDate) setStart(suggestion.startDate)
    if (suggestion.targetDate) setTarget(suggestion.targetDate)
    if (suggestion.focusAreas?.length) setFocus(suggestion.focusAreas)
    if (suggestion.notes) setNotes(suggestion.notes)
    setScanned((suggestion.sessions ?? []).map(s => ({ ...s, id: crypto.randomUUID() })))
    if (suggestion.sessions?.length) setCadence({ interval: "month", weeks: 1 })
    setError("")
  }

  function windowError(next: Cadence) {
    const { contains } = programmingWindow(start, end, today, next)
    if (sessions.some(s => !s.date || s.date < start || s.date > end)) return "Keep every scheduled session within your plan dates."
    // Outside the current window, only immutable sessions loaded from the server may remain.
    if (sessions.some(s => !contains(s.date) && !original.includes(s)) ||
        original.some(s => !contains(s.date) && !sessions.includes(s))) {
      return "You have unsaved edits outside this window. Save them first or choose a wider window."
    }
    return ""
  }

  function move(next: number) {
    setError("")
    setStep(next)
    document.getElementById("plan-builder")?.scrollIntoView({ block: "start" })
  }

  function advance() {
    if (save.isPending) return
    if (!custom && !key) return setError("Choose a template.")
    if (!name.trim()) return setError("Give your plan a name.")
    if (!validDate(start)) return setError("Choose a start date.")
    if (!validWeeks) return setError("Choose a duration of 1–104 weeks, with the target on or after the start.")
    if (!focus.length) return setError("Choose at least one focus.")
    if (!custom) return save.mutate()
    const issue = windowError(cadence)
    if (issue) return setError(issue)
    if (step === 0) {
      if (!phases.length) setPhases([newPhase(weeks)])
      return move(1)
    }
    const problem = outlineError(outline, weeks)
    if (problem) return setError(problem)
    if (outline.some(p => (p.weeklyMileageTarget ?? 0) < 0 || (p.weeklyMileageTarget ?? 0) > 99999.9 ||
        [p.weeklySpeedSessions, p.weeklyStrengthSessions].some(v => v != null && (!Number.isInteger(v) || v < 0 || v > 100)))) {
      return setError("Use non-negative mileage and whole session counts from 0 to 100.")
    }
    if (step === 1) {
      if (scanned.length) {
        const { contains } = programmingWindow(start, end, today, cadence)
        const accepted = scanned.filter(s => contains(s.date))
        setSkipped(scanned.length - accepted.length)
        setSessions([...sessions, ...accepted])
        setScanned([])
      }
      return move(2)
    }
    const checked = programmingSchema.safeParse({ ...cadence, sessions })
    if (!checked.success) return setError("Check session names, dates and durations. Use 1–1,440 whole minutes or leave the duration blank.")
    save.mutate()
  }
  const score = (template: PrebuiltTemplate) => {
    const preferred = profile?.primarySport
    const match = preferred === "running" ? template.focusAreas.includes("Endurance")
      : preferred === "strength" ? template.focusAreas.includes("Strength") : preferred === "hybrid" && template.key === "hybrid-athlete"
    return (match ? 3 : 0) + (profile?.focusAreas ?? []).filter(f => template.focusAreas.includes(f)).length * 2
  }
  const recommended = [...templates].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))
  const last = !custom || step === 2
  return <Card id="plan-builder" className="mx-auto max-w-3xl scroll-mt-16 border-primary/30">
    <CardHeader className="space-y-3 p-4 sm:p-6">
      <div className="flex items-center justify-between gap-4">
        <CardTitle className="min-w-0 truncate text-lg">{plan ? "Edit " + name : "Create a plan"}</CardTitle>
        <Button variant="ghost" size="icon" aria-label="Close plan builder" disabled={save.isPending} onClick={onClose}><X className="size-4" /></Button>
      </div>
      {custom && <ol className="flex gap-2 text-xs font-semibold">
        {steps.map((label, i) => <li key={label} aria-current={i === step ? "step" : undefined}
          className={cn("flex-1 border-t-2 pt-2", i <= step ? "border-primary text-primary" : "text-muted-foreground")}>
          {i + 1}. {label}
        </li>)}
      </ol>}
    </CardHeader>
    <CardContent className="space-y-5 p-4 pt-0 sm:p-6 sm:pt-0">
      {step === 0 && <>
        {!plan && <div className="flex flex-wrap gap-2">
          <Button size="sm" aria-pressed={custom} variant={custom ? "default" : "outline"} onClick={() => { setCustom(true); setError("") }}>Custom builder</Button>
          <Button size="sm" aria-pressed={!custom} variant={custom ? "outline" : "default"} onClick={() => { setCustom(false); setError("") }}>Pre-built plans</Button>
        </div>}
        {custom ? (!plan && <PlanScan onApply={applyScan} />) :
          <label className="block space-y-1 text-sm">Template
            <select value={key} onChange={e => selectTemplate(e.target.value)} className="block h-10 w-full rounded-md border bg-background px-2">
              <option value="">Choose a training plan</option>
              {recommended.map(t => <option key={t.key} value={t.key}>{t.name} · {t.totalWeeks} weeks{score(t) > 0 ? " · Profile match" : ""}</option>)}
            </select>
          </label>}
        {custom && scanned.length > 0 && <p role="status" className="text-sm text-primary">{scanned.length} sessions to review in Schedule. Only dates in the first programming window will be added.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="min-w-0 space-y-1 text-sm">Plan name<Input value={name} placeholder="Spring training" onChange={e => setName(e.target.value)} /></label>
          <label className="min-w-0 space-y-1 text-sm">Event or goal<Input value={event} placeholder="Optional" onChange={e => setEvent(e.target.value)} /></label>
          <label className="min-w-0 space-y-1 text-sm">Start date<Input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
          <label className="min-w-0 space-y-1 text-sm">Target date<Input type="date" min={start} value={target} onChange={e => setTarget(e.target.value)} /></label>
        </div>
        {target ? <p role="status" className="rounded-lg bg-primary/10 px-3 py-2 text-sm font-medium text-primary">
          {validWeeks ? weeks + (weeks === 1 ? " week" : " weeks") + " · Includes both dates and any partial week." : "Target must be on or after the start and within 104 weeks."}
        </p> : <label className="flex flex-wrap items-center gap-2 text-sm">Weeks
          <Input type="number" min="1" max="104" className="w-20" value={manualWeeks || ""} onChange={e => setManualWeeks(Number(e.target.value))} />
          <span className="text-xs text-muted-foreground">Or set a target date to calculate this automatically.</span>
        </label>}
        <fieldset className="space-y-2">
          <legend className="text-sm">Training focus</legend>
          <div className="flex flex-wrap gap-2">
            {focuses.map(area => <Button size="sm" key={area} aria-pressed={focus.includes(area)} variant="outline"
              className={cn("gap-1.5 rounded-full", focus.includes(area) && "border-primary bg-primary/10 text-primary")}
              onClick={() => setFocus(focus.includes(area) ? focus.filter(f => f !== area) : [...focus, area])}>
              {focus.includes(area) && <Check className="size-3" />}{area}
            </Button>)}
          </div>
        </fieldset>
        <Textarea aria-label="Plan notes" placeholder="Plan notes, preferences or constraints…" value={notes} onChange={e => setNotes(e.target.value)} />
      </>}
      {step === 1 && <PlanOutline phases={outline} weeks={weeks} onChange={setPhases} />}
      {step === 2 && <>
        {skipped > 0 && <p role="status" className="text-sm text-muted-foreground">{skipped} scanned {skipped === 1 ? "session was" : "sessions were"} outside this window and left out. Keep later goals in your outline.</p>}
        <PlanSchedule start={start} target={end} today={today} cadence={cadence} sessions={sessions}
          defaultSport={focus.includes("Strength") && !focus.includes("Endurance") ? "strength" : "run"}
          onCadence={next => {
            const problem = windowError(next)
            setError(problem)
            if (!problem) setCadence(next)
          }}
          onChange={next => { setSessions(next); setError("") }} />
      </>}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <div className="flex items-center justify-between gap-3 border-t pt-4">
        <Button variant="ghost" className="gap-2" disabled={save.isPending} onClick={() => step ? move(step - 1) : onClose()}>
          {step ? <><ArrowLeft className="size-4" /> Back</> : "Cancel"}
        </Button>
        <Button className="gap-2" disabled={save.isPending} onClick={advance}>
          {save.isPending ? "Saving…" : last ? (plan ? "Save changes" : "Create plan") : step ? "Schedule sessions" : "Build outline"}
          {!last && <ArrowRight className="size-4" />}
        </Button>
      </div>
    </CardContent>
  </Card>
}
