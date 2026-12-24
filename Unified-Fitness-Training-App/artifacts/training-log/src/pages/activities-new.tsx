import { activityHref } from "@/workout/history"
import { useLayoutEffect, useRef, useState, type FormEvent } from "react"
import { Link, useLocation, useSearch } from "wouter"
import { ArrowLeft, ChevronRight, History, Timer } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import {
  getListTrainingActivitiesQueryKey, useCreateTrainingActivity, useListTrainingActivities,
  type RaceEvent, type TrainingActivity, type TrainingActivityInput,
} from "@workspace/api-client-react"
import { activityDistanceUnit, activityLabel, detailOptions, type ActivityDetail, type SportsDetails, type SwimUnit } from "@workspace/planning"
import { ActivityDistance } from "@/components/activity-distance"
import { ActivitySelect } from "@/components/activity-select"
import { ActivityTypePicker } from "@/components/activity-type-picker"
import { CarriedWeight } from "@/components/carried-weight"
import { CompetitionField } from "@/components/competition-field"
import { RaceEventPicker, raceEventError } from "@/components/race-event-picker"
import { useRaceStart } from "@/lib/events"
import { SportsFields } from "@/components/sports-fields"
import { StairFields } from "@/components/stair-fields"
import { TrackResults } from "@/components/track-results"
import { attemptIssue } from "@/lib/track-entry"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useLoggedWorkout } from "@/hooks/use-logged-workout"
import { plannedDetails } from "@/lib/plan-days"
import { plannedTargets } from "@/lib/plan-links"
import { fetchPlannedStart, type PlannedStart } from "@/lib/plans"
import { shortDate } from "@/workout/history"
import {
  activityMeasurements, activityPayload, activityValues, carriedWeightIssue, convertDistance, hasActivityDistance, stairIssue, stairValues, swimUnit, type EditMode,
} from "@/lib/edit-session"
import { localDateInput } from "@/lib/training"
import { cn } from "@/lib/utils"
import { useWorkout } from "@/workout/context"
import { missingSport, sportNames, types, type Sport } from "@/workout/model"
import { panel, SportIcon, sportsHint } from "@/workout/shared"
import LogLiftForm from "./lifts-new"
import LogRunForm from "./runs-new"

const hints: Record<Sport, string> = {
  strength: "Exercises, sets and reps", run: "Distance, pace and heart rate",
  track: "Sprints, track times, jumps and power",
  cycling: "Road, trail or indoor ride", swimming: "Pool or open water",
  rowing: "Machine or on the water", skiing: "Cross-country, downhill or SkiErg", hiking: "Trails, rucks and walks",
  elliptical: "Time, distance and effort", stairmaster: "Floors, steps and time",
  conditioning: "CrossFit, Hyrox, HIIT and circuits", sports: sportsHint,
  mobility: "Yoga, Pilates and stretching", sauna: "Recovery time and notes",
}

function ActivityPicker() {
  const { workout } = useWorkout()
  return <>
    <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
      {types.map(sport => <Link key={sport} href={`/activities/new?type=${sport}`}
        data-testid={`activity-type-${sport}`} aria-label={sportNames[sport]}
        className={cn(panel, "group flex items-center gap-3 p-3 transition hover:border-primary/60 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-primary sm:p-5 sm:last:odd:col-span-2")}>
        <SportIcon sport={sport} className="sm:size-12" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{sportNames[sport]}</span>
          <span className="block text-sm text-muted-foreground">{hints[sport]}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
      </Link>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-4 text-sm font-semibold text-primary">
      <Link href="/workout?tab=history" className="flex items-center gap-2 hover:underline"><History className="size-4" />Workout history</Link>
      {!workout && <Link href="/workout" className="flex items-center gap-2 hover:underline"><Timer className="size-4" />Start a timed workout</Link>}
    </div>
  </>
}

export default function NewActivity() {
  const [, navigate] = useLocation()
  const query = useSearch()
  const params = new URLSearchParams(query)
  const type = params.get("type")
  const sport = types.find(value => value === type)
  const eventId = Number(params.get("eventId"))
  const events = useRaceStart(eventId)
  const race = events.data && (!events.data.sport || events.data.sport === sport) ? events.data : undefined
  const fromPlan = !!sport && (params.has("planId") || params.has("sessionId"))
  const plan = useQuery({
    queryKey: ["planned-start", query], queryFn: () => fetchPlannedStart(params, sport!),
    enabled: fromPlan, retry: false, gcTime: 0, refetchOnWindowFocus: false,
  })
  const planned = plan.data
  const targets = planned && plannedTargets(planned)
  const page = useRef<HTMLDivElement>(null)
  const edited = useRef(false)
  useLayoutEffect(() => {
    edited.current = false
    page.current?.closest("main")?.scrollTo(0, 0)
  }, [query])

  function canChangeActivity() {
    return !edited.current || window.confirm("Discard your unsaved entry and change activity?")
  }

  return <div ref={page} className="mx-auto max-w-3xl space-y-5 pb-5 animate-in fade-in duration-300">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        {sport && <Button asChild variant="outline" size="icon" className="size-11 rounded-xl">
          <Link href={race ? "/calendar?date=" + race.date : fromPlan ? "/progress?tab=plans" : "/activities/new"}
            aria-label={race ? "Back to calendar" : fromPlan ? "Back to plans" : "Back to activity choices"}
            onClick={event => { if (!canChangeActivity()) event.preventDefault() }}><ArrowLeft className="size-5" /></Link>
        </Button>}
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Log Activity</h1>
          {!sport && <p className="mt-1 text-muted-foreground">Choose the activity you completed.</p>}
        </div>
      </div>
      {sport && !fromPlan && <ActivitySelect value={sport} className="w-full sm:w-48"
        onValueChange={value => { if (canChangeActivity()) navigate(`/activities/new?type=${value}`, { replace: true }) }} />}
    </header>
    {!sport ? <ActivityPicker /> : eventId && !race
      ? events.isPending ? <p role="status">Loading event…</p> : <p role="alert">This event is unavailable or already has a result. <Link href="/calendar" className="underline">Back to calendar</Link></p>
      : fromPlan && !planned
      ? plan.isError ? <p role="alert" className="text-destructive">{plan.error.message} <Button variant="outline" onClick={() => plan.refetch()}>Retry</Button></p>
        : <p role="status">Loading planned session…</p>
      : <div key={query} className="space-y-4" onChangeCapture={() => { edited.current = true }}>
        {planned && <div className="flex items-center gap-3 rounded-xl bg-card border p-4">
          <SportIcon sport={sport} />
          <div className="min-w-0">
            <h2 className="break-words font-semibold">{planned.title}</h2>
            <p className="text-sm text-muted-foreground">{shortDate(planned.date)} · {planned.competition && "Race / competition · "}
              <span className="font-mono tabular-nums">{plannedDetails({ ...planned, sport }, false)}</span></p>
            {targets && <p className="text-sm text-muted-foreground">Planned <span className="font-mono tabular-nums">{targets}</span></p>}
          </div>
        </div>}
        {sport === "strength" ? <LogLiftForm planned={planned} race={race} /> : sport === "run" ? <LogRunForm planned={planned} race={race} /> :
          <ActivityForm activityType={sport} planned={planned} race={race} onEdit={() => { edited.current = true }} />}
      </div>}
  </div>
}

export function ActivityForm({ activityType: initialType, planned, edit, onEdit, race }: {
  activityType: TrainingActivityInput["activityType"]
  race?: RaceEvent
  planned?: PlannedStart
  edit?: EditMode<TrainingActivity, TrainingActivityInput>
  onEdit?: () => void
}) {
  const [activityType, setActivityType] = useState(initialType)
  const [initial] = useState(() => edit ? activityValues(edit.session) : undefined)
  const [eventId, setEventId] = useState(edit?.session.eventId ?? race?.id ?? null)
  const [competition, setCompetition] = useState(!!race || !!initial?.competition || !!planned?.competition)
  const [date, setDate] = useState(initial?.date ?? race?.date ?? planned?.date ?? localDateInput())
  const [minutes, setMinutes] = useState(String(initial?.minutes ?? ""))
  const [seconds, setSeconds] = useState(String(initial?.seconds ?? ""))
  const [results, setResults] = useState(initial?.results ?? [])
  const [stairs, setStairs] = useState(() => stairValues(edit?.session))
  const [choice, setChoice] = useState<(SportsDetails & { activityDetail?: ActivityDetail | null }) | undefined>(initial ?? planned ??
    (race && !race.sport && initialType === "sports" ? { sportType: "other", sportName: "Multi-sport" } : undefined))
  const [distance, setDistance] = useState(String(initial?.distance ?? ""))
  const [chosenUnit, setChosenUnit] = useState<SwimUnit | undefined>(
    edit?.session.activityType === "swimming" ? swimUnit(edit.session) : undefined)
  const [weight, setWeight] = useState(initial?.carriedWeightLbs ?? "")
  // Only suggest a sport in a fresh manual log. Never overwrite a choice made
  // while history loads, or carry over the previous game and competition flags.
  const { data: activities } = useListTrainingActivities(undefined, { query: {
    queryKey: getListTrainingActivitiesQueryKey(),
    enabled: (activityType === "swimming" && chosenUnit === undefined)
      || ((activityType === "sports" || detailOptions(activityType).length > 0) && !choice),
    refetchOnWindowFocus: false,
  } })
  const recent = activities?.find(a => a.activityType === activityType)
  const distanceUnit = chosenUnit === undefined ? swimUnit(activities?.find(a => a.activityType === "swimming")) : chosenUnit
  const details = choice ?? { sportType: recent?.sportType, sportName: recent?.sportName, activityDetail: recent?.activityDetail }
  const unit = activityDistanceUnit(activityType, details.activityDetail, distanceUnit)
  const showDistance = hasActivityDistance(activityType) ||
    (activityType === "sauna" && initialType === "sauna" && edit?.session.distanceMiles != null)
  const [, navigate] = useLocation()
  const name = activityLabel(activityType, details)
  const { clientSessionId, mutation } = useLoggedWorkout(planned, "activity", name + " saved")
  const create = useCreateTrainingActivity({ mutation })
  const [error, setError] = useState("")

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (activityType === "sports" && !details.sportType) {
      setError(missingSport)
      return
    }
    const issue = activityType === "track" ? attemptIssue(results)
      : activityType === "stairmaster" ? stairIssue(stairs) : details.activityDetail === "ruck" && carriedWeightIssue(weight)
    if (issue) return setError(issue)
    const fields = new FormData(event.currentTarget)
    const data = activityPayload(activityType, {
      ...details,
      ...stairs,
      results,
      date, minutes: Number(minutes), seconds: Number(seconds),
      distance: showDistance ? distance : "", distanceUnit, carriedWeightLbs: weight,
      rpe: fields.get("rpe") ? Number(fields.get("rpe")) : "",
      competition,
      notes: String(fields.get("notes")),
    })
    data.eventId = competition ? eventId : null
    if (!data.durationSeconds && !data.results?.length) {
      setError(activityType === "track" ? "Add a result or a duration." : "Enter a duration of at least one second.")
      return
    }
    setError("")
    if (edit) return edit.save(data)
    create.mutate({ data: { ...data, clientSessionId } }, {
      onSuccess: saved => {
        navigate(activityHref("activity", saved.id), { replace: true })
      },
      onError: error => setError(raceEventError(error) ?? "Your session could not be saved. Check your connection and try again."),
    })
  }

  return <Card className="rounded-2xl">
    <CardContent className="p-4 sm:p-6">
      <form onSubmit={submit} onChange={() => setError("")} className="space-y-5 [&_input:not([type=checkbox])]:min-h-11 [&_button]:min-h-11">
        {edit && <div className="space-y-2">
          <p className="text-sm font-medium">Activity</p>
          <ActivitySelect value={activityType} options={types.filter(type => type !== "strength" && type !== "run")}
            onValueChange={value => {
              if (value !== "strength" && value !== "run") {
                if (activityType === "track" && value !== "track" && results.length) {
                  if (!window.confirm("Changing activity will remove all Track & Jumps results. Continue?")) return
                  setResults([])
                }
                if (value !== "stairmaster") setStairs(stairValues())
                if (value !== activityType) setEventId(null)
                setChoice({})
                setWeight("")
                if (value === "swimming" && distance) setChosenUnit(distanceUnit)
                setDistance(hasActivityDistance(value) ? convertDistance(distance, unit, activityDistanceUnit(value, null, distanceUnit)) : "")
                setActivityType(value)
                setError("")
                edit.changed()
              }
            }} />
        </div>}
        {activityType === "sports" && <SportsFields value={details} onChange={next => {
          setChoice(next)
          setError("")
          edit?.changed()
          onEdit?.()
        }} />}
        <ActivityTypePicker sport={activityType} value={details.activityDetail} onChange={activityDetail => {
          setChoice({ activityDetail })
          setDistance(convertDistance(distance, unit, activityDistanceUnit(activityType, activityDetail, distanceUnit)))
          if (activityDetail !== "ruck") setWeight("")
        }} />
        <div className="grid gap-5 sm:grid-cols-2">
          <label className={cn("block min-w-0 space-y-2 text-sm font-medium", activityType === "track" && "sm:col-span-2")}>Date
            <Input data-testid="input-activity-date" name="date" type="date" required value={date} onChange={e => setDate(e.target.value)} />
          </label>
          {activityType === "track" && <div className="min-w-0 sm:col-span-2">
            <TrackResults value={results} onChange={next => {
              setResults(next)
              setError("")
              edit?.changed()
              onEdit?.()
            }} />
          </div>}
          <div className="grid grid-cols-2 gap-3">
            <label className="min-w-0 space-y-2 text-sm font-medium">Duration (min)
              <Input data-testid="input-activity-duration" name="minutes" value={minutes} onChange={e => setMinutes(e.target.value)} type="number" min="0"
                placeholder={activityType === "track" ? "Optional" : "0"} />
            </label>
            <label className="min-w-0 space-y-2 text-sm font-medium">Seconds
              <Input name="seconds" value={seconds} onChange={e => setSeconds(e.target.value)} type="number" min="0" max="59" placeholder="0" />
            </label>
          </div>
          {activityType === "stairmaster" && <div className="sm:col-span-2">
            <StairFields value={stairs} onChange={setStairs} />
          </div>}
          {details.activityDetail === "ruck" && <CarriedWeight value={weight} onChange={setWeight} />}
          {showDistance && <ActivityDistance sport={activityType} activityDetail={details.activityDetail}
            distanceUnit={distanceUnit} distance={distance} onChange={(value, nextUnit) => {
              // Never relabel entered distances when previous activities finish loading.
              if (!choice && activityType === "skiing") setChoice(details)
              if (activityType === "swimming") setChosenUnit(nextUnit)
              setDistance(value)
            }} />}
          <label className="block space-y-2 text-sm font-medium">Effort (RPE 1–10)
            <Input data-testid="input-activity-rpe" name="rpe" defaultValue={initial?.rpe} type="number" min="1" max="10" placeholder="Optional" />
          </label>
        </div>
        <CompetitionField name="competition" checked={competition} onChange={e => setCompetition(e.target.checked)} />
        {competition ? <RaceEventPicker sport={activityType} date={date} eventId={eventId} originalId={edit?.session.eventId}
          onChange={setEventId} disabled={create.isPending || edit?.saving} durationSeconds={Number(minutes) * 60 + Number(seconds)}
          distanceMiles={activityMeasurements(activityType, { ...details, distance, distanceUnit }).distanceMiles} />
          : edit?.session.eventId && <p className="text-sm text-muted-foreground">Saving will unlink the race result.</p>}
        <label className="block space-y-2 text-sm font-medium">Notes
          <Textarea data-testid="input-activity-notes" name="notes" defaultValue={initial?.notes} rows={3} placeholder="How did it feel?" className="resize-none" />
        </label>
        {error && <p role="alert" data-testid="status-activity-error" className="rounded-lg border border-destructive/30 bg-destructive/15 px-3 py-2 text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-border/50 pt-4">
          <Button type="button" variant="ghost" onClick={edit ? edit.cancel : () => navigate("/activities/new")}>Cancel</Button>
          <Button type="submit" disabled={create.isPending || edit?.saving} data-testid="button-save-activity">{create.isPending || edit?.saving ? "Saving…" : edit ? "Save changes" : "Save activity"}</Button>
        </div>
      </form>
    </CardContent>
  </Card>
}
