import { activityHref } from "@/workout/history"
import { useEffect, useRef, useState } from "react"
import { useLocation, useSearch } from "wouter"
import { useQueryClient } from "@tanstack/react-query"
import {
  createLiftSession, createRun, createTrainingActivity, getListTrainingActivitiesQueryKey, useListTrainingActivities,
} from "@workspace/api-client-react"
import { activityDistanceUnit, activityLabel, distanceToMiles, swimPaceSeconds } from "@workspace/planning"
import { ActivityDistance } from "@/components/activity-distance"
import { AlertTriangle, Check, Pause, Play, Trash2 } from "lucide-react"
import { ActivityTypePicker } from "@/components/activity-type-picker"
import { CarriedWeight } from "@/components/carried-weight"
import { CompetitionField } from "@/components/competition-field"
import { RaceEventPicker, raceEventError } from "@/components/race-event-picker"
import { SportsFields } from "@/components/sports-fields"
import { StairFields } from "@/components/stair-fields"
import { TrackResults } from "@/components/track-results"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { runTypes } from "@/lib/training"
import { linkAfterSave } from "@/lib/plans"
import { sportColor } from "@/lib/calendar-categories"
import { activityMeasurements, hasActivityDistance, swimUnit } from "@/lib/edit-session"
import { confirmWorkout } from "@/lib/goal-notice"
import { invalidateTraining } from "@/lib/invalidate-training"
import { cn, formatTonnage } from "@/lib/utils"
import {
  changeWorkoutDetail, changeWorkoutRace, changeWorkoutSportDetails, finishDurationSeconds, finishIssue,
  finishPayload, isRaceWorkout, toggleTimer, totals, type Workout,
} from "./model"
import { caption, dialogStyle, panel, selectStyle, SportIcon } from "./shared"
import { Stopwatch, useElapsed } from "./store"
import { useWorkout } from "./context"
import { StrengthLog } from "./strength"
import { SayASet } from "./say-a-set"

type Props = { workout: Workout; update: (next: Workout) => void }

function ActivityFields({ workout, update }: Props) {
  if (workout.sport === "track") return <TrackResults value={workout.results} onChange={results => update({ ...workout, results })} />
  if (workout.sport === "stairmaster") return <StairFields value={workout} onChange={next => update({ ...workout, ...next })} />
  if (workout.sport === "sports") return <SportsFields value={workout} onChange={next => update(changeWorkoutSportDetails(workout, next))} />
  return <>
    <ActivityTypePicker sport={workout.sport} value={workout.activityDetail} onChange={value => update(changeWorkoutDetail(workout, value))} />
    {workout.activityDetail === "ruck" && <CarriedWeight value={workout.carriedWeightLbs}
      onChange={carriedWeightLbs => update({ ...workout, carriedWeightLbs })} />}
  </>
}

function Distance({ workout, update }: Props) {
  return <ActivityDistance timed sport={workout.sport} activityDetail={workout.activityDetail}
    distanceUnit={workout.distanceUnit} distance={workout.distance}
    onChange={(distance, distanceUnit) => update({ ...workout, distance, distanceUnit, lookupSwimUnit: undefined })} />
}

function Endurance({ workout, update }: Props) {
  const seconds = useElapsed(workout)
  const distance = Number(workout.distance)
  const unit = activityDistanceUnit(workout.sport, workout.activityDetail, workout.distanceUnit)
  const swim = workout.sport === "swimming"
  const meters = unit === "m"
  const speed = seconds > 0 ? 3600 * distanceToMiles(distance, unit) / seconds : 0
  const pace = distance > 0 && seconds > 0 ? swim ? swimPaceSeconds(speed, workout.distanceUnit)
    : Math.round(seconds * (meters ? 500 : 1) / distance) : 0
  const run = workout.sport === "run"
  const paceUnit = swim ? (meters ? "/100 m" : "/100 yd") : meters ? "/500 m" : run ? "/mi" : null
  return <section className={cn(panel, "space-y-5 p-5 sm:p-6")}>
    <div className="flex items-center gap-3">
      <SportIcon sport={workout.sport} />
      <div className="min-w-0"><h2 className="break-words text-xl font-bold">{workout.name}</h2>
        {workout.reference && <p className="text-sm text-muted-foreground">{!workout.planId && "Last time · "}<span className="font-mono tabular-nums">{workout.reference}</span></p>}
      </div>
    </div>
    <ActivityFields workout={workout} update={update} />
    {hasActivityDistance(workout.sport) && <div className={cn("flex items-end gap-4", swim && "max-sm:flex-col max-sm:items-stretch")}>
      <div className="min-w-0 flex-1"><Distance workout={workout} update={update} /></div>
      {(paceUnit || workout.sport === "cycling") && <div className="min-w-28 pb-1">
        <div className={caption}>{paceUnit ? "Avg pace" : "Avg speed"}</div>
        <div className="mt-1 font-mono tabular-nums text-lg font-bold">{distance > 0 && seconds > 0
          ? paceUnit ? `${Math.floor(pace / 60)}:${String(pace % 60).padStart(2, "0")}` : speed.toFixed(1)
          : "—"} <span className="text-xs text-muted-foreground">{paceUnit ?? "mph"}</span></div>
      </div>}
    </div>}
    <div className="grid gap-4 sm:grid-cols-2">
      {run && <label className="grid gap-2 text-sm font-medium">Run type
        <select className={selectStyle} value={workout.runType} onChange={e => update(changeWorkoutRace(workout, { runType: e.target.value }))}>
          {[...new Set([...runTypes, workout.runType])].map(type => <option key={type}>{type}</option>)}
        </select>
      </label>}
      <label className="grid gap-2 text-sm font-medium">Effort (RPE)
        <select className={cn(selectStyle, workout.rpe && "font-mono tabular-nums")} value={workout.rpe} onChange={e => update({ ...workout, rpe: e.target.value })}>
          <option value="">Optional</option>
          {Array.from({ length: 10 }, (_, i) => <option key={i}>{i + 1}</option>)}
        </select>
      </label>
    </div>
    {run && <div className="flex items-center gap-5">
      <label className="inline-flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" className="size-5 accent-primary" checked={workout.treadmill} onChange={e => update({ ...workout, treadmill: e.target.checked })} />Treadmill
      </label>
      {workout.treadmill && <label className="flex-1 space-y-1 text-sm">Incline (%)
        <Input className="font-mono tabular-nums" inputMode="decimal" placeholder="Optional" value={workout.incline} onChange={e => update({ ...workout, incline: e.target.value })} />
      </label>}
    </div>}
  </section>
}

export function ActiveSession({ workout }: { workout: Workout }) {
  const { update, warning } = useWorkout()
  // Start immediately, then use the last swim's unit only if the athlete
  // hasn't entered a distance or picked a unit while history loaded.
  const recent = useListTrainingActivities(undefined, { query: {
    queryKey: getListTrainingActivitiesQueryKey(), enabled: !!workout.lookupSwimUnit,
    refetchOnWindowFocus: false, retry: false,
    select: activities => activities.find(activity => activity.activityType === "swimming"),
  } })
  useEffect(() => {
    if (workout.lookupSwimUnit && !workout.distance && !recent.isPending && !recent.isFetching)
      update({ ...workout, distanceUnit: swimUnit(recent.data), lookupSwimUnit: undefined })
  }, [workout, update, recent.isPending, recent.isFetching, recent.data])
  const [, navigate] = useLocation()
  const requestedStart = useSearch()
  const client = useQueryClient()
  const [dialog, setDialog] = useState<"finish" | "discard" | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const wasRunning = useRef(false)
  const strength = workout.sport === "strength"
  const paused = workout.startedAt === null
  const label = activityLabel(workout.sport, workout)
  const { completed, planned, volume } = totals(workout)
  const issue = finishIssue(workout)
  const remaining = planned - completed

  function review() {
    wasRunning.current = !paused
    if (!paused) update(toggleTimer(workout))
    setError("")
    setDialog("finish")
  }
  function cancel() {
    if (saving) return
    if (dialog === "finish" && wasRunning.current && paused) update(toggleTimer(workout))
    setDialog(null)
  }
  async function save() {
    if (saving || issue) return
    setSaving(true)
    setError("")
    try {
      const payload = finishPayload(workout)
      const saved = payload.kind === "strength" ? await createLiftSession(payload.body)
        : payload.kind === "run" ? await createRun(payload.body) : await createTrainingActivity(payload.body)
      const path = activityHref(payload.kind === "strength" ? "lift" : payload.kind, saved.id)
      const target = workout.planId && workout.sessionId ? { planId: workout.planId, sessionId: workout.sessionId } : undefined
      const linkWarning = await linkAfterSave(target, payload.kind === "strength" ? "lift" : payload.kind, saved.id)
      invalidateTraining(client)
      update(null)
      navigate(path, { replace: true })
      confirmWorkout(client, { source: payload.kind === "strength" ? "lift" : payload.kind, sourceId: saved.id }, saved, {
        variant: linkWarning ? "notice" : "default", duration: linkWarning ? 9000 : 2500, title: "Workout saved",
        description: linkWarning ?? `${workout.name.trim() || label} added to your training history.` })
    } catch (err) {
      setError(raceEventError(err) ?? "Couldn’t confirm the save. Your session is still here. Check your connection and try again.")
      setSaving(false)
    }
  }

  return <div className="mx-auto max-w-3xl space-y-5 pb-5">
    <header className="sticky top-0 z-20 -mx-2 bg-background/95 px-2 pb-3 pt-2 backdrop-blur-md sm:mx-0 sm:px-0">
      <div className={cn(panel, "p-3 shadow-md sm:p-5")}>
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="min-w-0 flex-1">
            <h1 className={cn(caption, "flex items-center gap-1.5 text-[10px] sm:text-xs", !paused && "text-foreground")}>
              <span className="size-1.5 shrink-0 rounded-full bg-current" style={{ backgroundColor: paused ? undefined : sportColor(workout.sport) }} />
              {paused ? "Paused" : label}
            </h1>
            <div className="mt-0.5 text-xl font-bold tracking-tight sm:text-3xl"><Stopwatch workout={workout} /></div>
          </div>
          <Button aria-label={paused ? "Resume timer" : "Pause timer"} variant="outline"
            className="size-11 gap-2 rounded-xl px-0 hover:bg-muted sm:w-auto sm:px-4" onClick={() => update(toggleTimer(workout))}>
            {paused ? <Play className="size-4 fill-current" /> : <Pause className="size-4 fill-current" />}
            <span className="hidden sm:inline">{paused ? "Resume" : "Pause"}</span>
          </Button>
          <Button className="h-11 gap-1.5 rounded-xl px-3 font-semibold sm:px-6" onClick={review}><Check className="size-4" />Finish</Button>
        </div>
        {strength && <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground sm:text-sm">
            <span><strong className={cn("font-mono tabular-nums", completed > 0 ? "text-success-foreground" : "text-foreground")}>{completed} / {planned}</strong> sets done</span>
            <span className="font-mono tabular-nums font-bold text-foreground">{formatTonnage(volume)}</span>
          </div>
          <div role="progressbar" aria-label="Completed sets" aria-valuemin={0} aria-valuenow={completed} aria-valuemax={Math.max(1, planned)}
            className="h-1.5 overflow-hidden rounded-full bg-border">
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${planned ? completed * 100 / planned : 0}%` }} />
          </div>
          <SayASet key={workout.id} workout={workout} update={update} />
        </div>}
      </div>
    </header>
    {requestedStart && <p role="status" className="rounded-lg border p-3 text-sm text-foreground">
      <AlertTriangle aria-hidden className="mr-2 inline size-4 align-text-bottom" />You already have a workout in progress. Finish or discard it before starting another.
    </p>}
    {warning && <p className="rounded-lg border p-3 text-sm text-foreground" role="alert"><AlertTriangle aria-hidden className="mr-2 inline size-4 align-text-bottom" />{warning}</p>}
    {strength ? <StrengthLog workout={workout} update={update} /> : <Endurance workout={workout} update={update} />}
    <label className="block space-y-2">
      <span className={caption}>Session notes</span>
      <Textarea className="min-h-24 rounded-xl bg-card text-base" placeholder="How did it feel?" value={workout.notes}
        onChange={e => update({ ...workout, notes: e.target.value })} />
    </label>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs text-success-foreground">{!warning && "Draft saved in this browser"}</span>
      <button onClick={() => setDialog("discard")} className="flex min-h-11 items-center gap-1.5 text-sm font-medium text-destructive hover:underline">
        <Trash2 className="size-4" />Discard session
      </button>
    </div>
    {dialog !== null && <Dialog open onOpenChange={open => { if (!open) cancel() }}>
      <DialogContent className={cn(dialogStyle, "[&_button]:min-h-11")}>
        {dialog === "discard" ? <>
          <DialogTitle>Discard this session?</DialogTitle>
          <DialogDescription>This clears your timer and current entries. Saved workouts and templates will stay in your history.</DialogDescription>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={cancel}>Keep training</Button>
            <Button variant="destructive" onClick={() => { update(null); navigate("/workout", { replace: true }) }}>Discard</Button>
          </div>
        </> : <>
          <DialogTitle className="text-xl">Finish workout?</DialogTitle>
          <DialogDescription className="break-words">{workout.name.trim() || label} · Timer paused</DialogDescription>
          <div className="flex flex-wrap justify-between gap-4 rounded-xl bg-muted/50 p-4">
            <div><p className={caption}>Duration</p><strong><Stopwatch workout={workout} /></strong></div>
            {strength && <>
              <div><p className={caption}>Sets</p><strong className="font-mono tabular-nums">{completed} / {planned}</strong></div>
              <div><p className={caption}>Volume</p><strong className="font-mono tabular-nums">{formatTonnage(volume)}</strong></div>
            </>}
          </div>
          {strength && remaining > 0 && completed > 0 && <p className="rounded-lg border p-3 text-sm text-foreground">
            <AlertTriangle aria-hidden className="mr-2 inline size-4 align-text-bottom" />
            Only checked sets will be saved. <span className="font-mono tabular-nums">{remaining}</span> unchecked {remaining === 1 ? "set will" : "sets will"} be left out.
          </p>}
          {!strength && workout.sport !== "sauna" && <fieldset className="min-w-0 space-y-4" disabled={saving}>
            <ActivityFields workout={workout} update={update} />
            {hasActivityDistance(workout.sport) && <Distance workout={workout} update={update} />}
          </fieldset>}
          {workout.sport !== "run" && <CompetitionField checked={workout.competition} disabled={saving}
            onChange={event => {
              setError("")
              update(changeWorkoutRace(workout, { competition: event.target.checked }))
            }} />}
          {isRaceWorkout(workout) && <RaceEventPicker sport={workout.sport} date={workout.date}
            eventId={workout.eventId ?? null} disabled={saving} durationSeconds={finishDurationSeconds(workout)}
            distanceMiles={activityMeasurements(workout.sport, workout).distanceMiles || undefined}
            onChange={eventId => {
              setError("")
              update({ ...workout, eventId })
            }} />}
          {issue ? <p role="alert" className="rounded-lg border p-3 text-sm text-foreground"><AlertTriangle aria-hidden className="mr-2 inline size-4 align-text-bottom" />{issue}</p>
            : error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/15 p-3 text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={saving} onClick={cancel}>Go back</Button>
            <Button disabled={!!issue || saving} onClick={save}>{saving ? "Saving…" : "Save workout"}</Button>
          </div>
        </>}
      </DialogContent>
    </Dialog>}
  </div>
}
