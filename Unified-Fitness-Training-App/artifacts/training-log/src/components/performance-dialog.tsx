import { useMemo, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { createGoal, createResult, deleteGoal, deleteResult, updateGoal, updateResult, getGetExerciseNamesQueryKey, useGetExerciseNames } from "@workspace/api-client-react"
import {
  parseTrack, trackEvent, trackEvents, trackGroups, trackMeasure, trackText, type TrackKey, type TrackTiming,
  benchmarks, bestPerformance, defaultMeasure, goalInputSchema, goalProgress, goalSports, measureSchema, metricInfo,
  metricsFor, resultInputSchema, sportNames, type Measure, type Metric, type WorkoutType,
} from "@workspace/planning"
import { TimingChoice, TrackInput } from "@/components/track-input"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { checkReached } from "@/lib/goal-notice"
import { formatValue, measureTitle, naturalUnit, paceLabel, sameMeasure, unitMeters,
  type Editor, type Goal, type PerformanceData, type PerformanceResult } from "@/lib/goals"
import { invalidateRecords } from "@/lib/invalidate-training"
import { localDateInput, trainingDate } from "@/lib/training"
import { dialogStyle } from "@/workout/shared"

const select = "block h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base disabled:opacity-70"
const input = "h-11 min-w-0 text-base"
const label = "grid min-w-0 gap-1.5 text-sm font-medium"
const distanceRow = "grid min-w-0 grid-cols-[minmax(0,1fr)_5.5rem] items-end gap-3"
const units = ["mi","m","yd"] as const
type Unit = typeof units[number]
const decimal = (n: number) => String(Number(n.toFixed(5)))
type Props = { editor: Editor; data: PerformanceData; onClose: () => void }

export function PerformanceDialog({ editor, data, onClose }: Props) {
  const goal = editor.kind === "goal"
  const fixed = goal && !!editor.id
  const [m, setMeasure] = useState<Measure>(editor.measure)
  const [custom, setCustom] = useState(() => m.metric === "time" && !benchmarks.some(b =>
    b.sport === m.sport && (b.activityDetail ?? null) === (m.activityDetail ?? null) && b.meters === m.distanceMeters))
  const [unit, setUnit] = useState<Unit>(naturalUnit(m))
  const [distance, setDistance] = useState(() => m.distanceMeters ? decimal(m.distanceMeters / unitMeters[unit]) : "")
  const [busy, setBusy] = useState(false)
  const names = useGetExerciseNames({ query: { queryKey: getGetExerciseNamesQueryKey(), enabled: m.metric === "weight" } })
  const exercises = useMemo(() => [...new Set([...(names.data ?? []), ...data.performances.flatMap(p =>
    p.exerciseName ? [p.exerciseName] : [])])].sort(), [names.data, data.performances])
  const track = m.sport === "track"
  const options = track ? [] : metricsFor(m.sport)
  const choices = benchmarks.filter(b => b.sport === m.sport && (b.activityDetail ?? null) === (m.activityDetail ?? null))
  const detail = m.sport === "skiing" ? "ski-erg" : m.sport === "hiking" ? "ruck" : null
  const open = goal ? data.goals.find(g => editor.id ? editor.id === g.id : !g.reached && sameMeasure(m, g)) : undefined
  const result = !goal && editor.id ? data.results.find(r => r.id === editor.id) : undefined
  const title = goal ? open ? "Edit goal" : "Add goal" : result ? "Edit result" : "Add a result"

  function change(sport: WorkoutType, metric: Metric, activityDetail?: Measure["activityDetail"]) {
    if (sport === "track") { setMeasure(defaultMeasure("track")); return }
    const next: Measure = { sport, metric, activityDetail: metric === "carried_weight" ? "ruck" : activityDetail }
    if (metric === "weight") Object.assign(next, { reps: 1, exerciseName: "" })
    const preset = benchmarks.find(b => b.sport === sport && (b.activityDetail ?? null) === (next.activityDetail ?? null))
    if (metric === "time") next.distanceMeters = preset?.meters
    setMeasure(next)
    setCustom(!preset)
    setDistance("")
    setUnit(naturalUnit(next))
  }

  return <Dialog open onOpenChange={value => { if (!value && !busy) onClose() }}>
    <DialogContent className={dialogStyle + " max-w-md gap-4 overflow-y-auto overscroll-contain"}
      onInteractOutside={event => event.preventDefault()}>
      <div className="space-y-1 pr-8">
        <DialogTitle className="text-xl">{title}</DialogTitle>
        <DialogDescription>{goal
          ? open && !editor.id ? "You already have an open goal for this effort. Save to update it."
            : "Compare your target with the best effort in your log."
          : "For a race or lift that isn't in your workouts. It counts for PRs and goals, not your training totals."}</DialogDescription>
      </div>
      <fieldset className="grid min-w-0 gap-3" disabled={busy}>
        <div className="grid min-w-0 sm:grid-cols-2 gap-3">
          <label className={label + (options.length < 2 ? " sm:col-span-2" : "")}>Activity
            <select className={select} aria-label="Activity" value={m.sport} disabled={fixed} onChange={e => {
              const next = defaultMeasure(e.target.value as WorkoutType)
              change(next.sport, next.metric, next.activityDetail)
            }}>
              {goalSports.map(s => <option key={s} value={s}>{sportNames[s]}</option>)}
            </select>
          </label>
          {options.length > 1 && <label className={label}>Measure
            <select className={select} aria-label="Measure" value={m.metric} disabled={fixed}
              onChange={e => change(m.sport, e.target.value as Metric, m.activityDetail)}>
              {options.map(metric => <option key={metric} value={metric}>{metricInfo[metric].label}</option>)}
            </select>
          </label>}
        </div>
        {track && <label className={label}>Event
          <select aria-label="Event" disabled={fixed} className={select} value={m.activityDetail ?? ""}
            onChange={e => setMeasure(trackMeasure(e.target.value as TrackKey))}>
            {trackGroups.map(group => <optgroup key={group} label={group}>
              {trackEvents.filter(e => e.group === group).map(e => <option key={e.key} value={e.key}>{e.label}</option>)}
            </optgroup>)}
          </select>
        </label>}
        {detail && m.metric !== "carried_weight" && <label className={label}>Type
          <select className={select} disabled={fixed} value={m.activityDetail ?? ""}
            onChange={e => change(m.sport, m.metric, e.target.value ? detail : null)}>
            <option value="">{detail === "ruck" ? "All hikes and rucks" : "Skiing and snowboarding"}</option>
            <option value={detail}>{detail === "ruck" ? "Ruck" : "SkiErg"}</option>
          </select>
        </label>}
        {m.metric === "weight" && <div className="grid min-w-0 grid-cols-[1fr_5.5rem] gap-3">
          <label className={label}>Exercise
            <Input aria-label="Exercise" placeholder="Bench Press" list="goal-exercises" className={input}
              value={m.exerciseName ?? ""} disabled={fixed} maxLength={150}
              onChange={e => setMeasure({...m,exerciseName:e.target.value})} />
            <datalist id="goal-exercises">{exercises.map(name => <option key={name}>{name}</option>)}</datalist>
          </label>
          <label className={label}>Reps
            <Input className={input} type="number" inputMode="numeric" min={1} max={1000}
              value={m.reps ?? ""} onChange={e => setMeasure({...m,reps:e.target.value ? Number(e.target.value) : null})} />
          </label>
        </div>}
        {!track && m.metric === "time" && <>
          {!!choices.length && <label className={label}>Distance
            <select className={select} aria-label="Distance" disabled={fixed} value={custom ? "" : m.distanceMeters ?? ""}
              onChange={e => {
                setCustom(!e.target.value)
                setDistance("")
                setMeasure({...m, distanceMeters: Number(e.target.value) || null})
              }}>
              {choices.map(b => <option key={b.meters} value={b.meters ?? ""}>{b.label}</option>)}
              <option value="">Custom</option>
            </select>
          </label>}
          {(custom || !choices.length) && <div className={distanceRow}>
            <label className={label}>Custom distance
              <Input className={input} inputMode="decimal" disabled={fixed} value={distance} onChange={e => {
                setDistance(e.target.value)
                setMeasure({...m, distanceMeters:Number((Number(e.target.value) * unitMeters[unit]).toFixed(2))})
              }} />
            </label>
            <label className={label}>Unit
              <select className={select} disabled={fixed} value={unit} onChange={e => {
                const next = e.target.value as Unit
                setUnit(next)
                setMeasure({...m, distanceMeters:Number((Number(distance) * unitMeters[next]).toFixed(2))})
              }}>{units.map(u => <option key={u}>{u}</option>)}</select>
            </label>
          </div>}
        </>}
      </fieldset>
      <Target key={[m.sport,m.metric,m.activityDetail,open?.id,result?.id].join("/")} measure={m} goal={goal}
        existing={open} result={result} data={data} onClose={onClose} setBusy={setBusy} />
    </DialogContent>
  </Dialog>
}

function Target({ measure: m, goal, existing, result, onClose, data, setBusy }: {
  measure: Measure; goal: boolean; existing?: Goal; result?: PerformanceResult; onClose: () => void
  data: PerformanceData; setBusy: (value: boolean) => void
}) {
  const client = useQueryClient()
  const today = localDateInput()
  const event = m.sport === "track" ? trackEvent(m.activityDetail) : undefined
  const initial = existing?.targetValue ?? result?.value
  const [attempt,setAttempt] = useState(() => event && result?.activityDetail === event.key && initial != null
    ? trackText(event.key,initial) : event && existing ? trackText(event.key,existing.targetValue) : {major:"",minor:""})
  const [timing,setTiming] = useState<TrackTiming|null>(() => event && event.metric === "time"
    ? result?.timing ?? data.performances.find(p => p.sport === "track" && p.activityDetail === event.key && p.timing)?.timing ?? null
    : null)
  const parsed = event && parseTrack(event.key,attempt)
  const info = metricInfo[m.metric]
  const timed = !event && info.unit === "sec"
  const [unit,setUnit] = useState<Unit>(naturalUnit(m))
  const [amount,setAmount] = useState(initial == null ? "" : m.metric === "distance" ? decimal(initial / unitMeters[unit]) : String(initial))
  const [clock,setClock] = useState(initial == null ? ["","",""] :
    [Math.floor(initial / 3600),Math.floor(initial / 60) % 60,Number((initial % 60).toFixed(2))].map(String))
  const [date,setDate] = useState(goal ? existing?.targetDate ?? "" : result?.date ?? today)
  const [notes,setNotes] = useState(result?.notes ?? "")
  const [hr,min,sec] = clock.map(Number)
  const value = event ? parsed?.value ?? NaN : timed ? Number((hr * 3600 + min * 60 + sec).toFixed(2))
    : !amount.trim() ? NaN : m.metric === "distance" ? Number((Number(amount) * unitMeters[unit]).toFixed(3)) : Number(amount)
  const validClock = !timed || (clock.slice(0,2).every(v => /^\d{0,2}$/.test(v)) && min < 60 && sec < 60 && /^\d{0,2}(?:\.\d{1,2})?$/.test(clock[2]))
  const measure = measureSchema.safeParse(m)
  const target = goalInputSchema.safeParse({ ...m, targetValue:value, targetDate:date || null })
  const entry = resultInputSchema.safeParse({ ...m, value, date, timing, notes:notes.trim() || null })
  const best = measure.success && bestPerformance(m, data.performances, today, value)
  const reached = goal && target.success && goalProgress({...m,targetValue:value},data.performances,today).reached
  const pace = validClock && Number.isFinite(value) && paceLabel(m,value)
  const valid = validClock && (goal ? target.success && (!date || date >= today || date === existing?.targetDate) && !reached
    : entry.success && date <= today)
  const save = useMutation({
    mutationFn: async (remove: boolean) => {
      if (remove) {
        if (existing) await deleteGoal(existing.id)
        if (result) await deleteResult(result.id)
      } else if (goal && target.success) {
        if (existing) await updateGoal(existing.id,{targetDate:date || null,targetValue:value,...(m.reps && {reps:m.reps})},{today})
        else await createGoal(target.data,{today})
      } else if (!goal && entry.success) {
        const saved = result ? await updateResult(result.id,entry.data,{today}) : await createResult(entry.data,{today})
        return saved.id
      }
      return undefined
    },
    onMutate: () => setBusy(true),
    onSettled: () => setBusy(false),
    onSuccess: id => {
      invalidateRecords(client)
      if (id) checkReached(client,{source:"result",sourceId:id})
      onClose()
    },
  })
  const noun = goal ? "goal" : "result"
  return <form className="grid min-w-0 gap-4" onSubmit={e => { e.preventDefault(); if (valid && !save.isPending) save.mutate(false) }}>
    <fieldset disabled={save.isPending} className="grid min-w-0 gap-3">
      {event ? <div className="grid min-w-0 gap-2">
        <span className="text-sm font-medium">{goal ? "Target" : "Result"}</span>
        <TrackInput event={event.key} label={goal ? "Target" : "Result"} value={attempt} onChange={setAttempt} />
        {!goal && event.metric === "time" && <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm">Timing (optional)</span>
          <TimingChoice value={timing} onChange={setTiming} />
        </div>}
      </div> : timed ? <fieldset className="grid grid-cols-3 gap-2">
        <legend className="mb-1.5 text-sm font-medium">{goal ? "Target time" : "Time"}</legend>
        {["Hours","Minutes","Seconds"].map((name,i) => <label key={name} className="relative">
          <Input className={input + " pr-9 tabular-nums"} placeholder="0" aria-label={name} inputMode={i === 2 ? "decimal" : "numeric"}
            value={clock[i]} onChange={e=>setClock(clock.map((v,j)=>j===i?e.target.value:v))}/>
          <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-muted-foreground">{["hr","min","sec"][i]}</span>
        </label>)}
      </fieldset> : <div className={m.metric === "distance" ? distanceRow : "min-w-0"}>
        <label className={label}>{goal ? "Target" : "Result"}{m.metric !== "distance" && " (" + info.unit + ")"}
          <Input className={input} type="number" step="any" inputMode="decimal" value={amount} min={0}
            onChange={e=>setAmount(e.target.value)} />
        </label>
        {m.metric === "distance" && <label className={label}>Unit
          <select className={select} aria-label="Distance unit" value={unit} onChange={e=>setUnit(e.target.value as Unit)}>
            {units.map(u => <option key={u}>{u}</option>)}
          </select>
        </label>}
      </div>}
      {!validClock && <p className="text-sm text-destructive">Use whole hours and minutes. Minutes and seconds must be under 60.</p>}
      {m.metric === "weight" && <p className="text-xs text-muted-foreground">Enter 0 lb for bodyweight reps.</p>}
      {(pace || best) && <div className="grid gap-1.5 rounded-lg bg-muted p-3 text-sm tabular-nums" role="status">
        {pace && <p>{goal ? "Target pace" : "Pace"} <strong>{pace}</strong></p>}
        {best && <p>Best {formatValue(m,best.value,value)} · {trainingDate(best.date).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})}</p>}
        {reached && best && <p>Reached with {formatValue(m,reached.value,value)} on {trainingDate(reached.date).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})}. Choose a harder target to save this goal.</p>}
      </div>}
      <label className={label}>{goal ? "Target date" : "Date"}
        <Input className={input} type="date" required={!goal} min={goal && date !== existing?.targetDate ? today : undefined} max={!goal ? today : undefined}
          value={date} onChange={e=>setDate(e.target.value)} />
      </label>
      {!goal && <label className={label}>Notes
        <Textarea maxLength={2000} rows={2} value={notes} onChange={e=>setNotes(e.target.value)} />
      </label>}
      {save.isError && <p role="alert" className="text-sm text-destructive">Couldn’t update this {noun}. Check your entries and try again.</p>}
      <Button className="h-11" type="submit" disabled={!valid || data.loading || data.error}>{save.isPending ? "Saving…" : "Save " + noun}</Button>
      {(existing || result) && <Button variant="ghost" className="h-11 text-destructive" type="button"
        onClick={()=>{if(window.confirm("Delete this " + noun + "? Your workouts won’t be affected."))save.mutate(true)}}>Delete {noun}</Button>}
    </fieldset>
  </form>
}
