import { activityHref } from "@/workout/history"
import { EditSessionLink } from "@/components/edit-session-link"
import { getCalendar, type CalendarDay, type CalendarRun, type CalendarActivity, type CalendarLift, type RaceEvent } from "@workspace/api-client-react"
import {
  calendarLegend, calendarActivityLabel, categoryColor, categoryDetails, categoryFor, categoryStyle, eventColors, sameDayResults,
} from "@/lib/calendar-categories"
import { useState, useCallback, useLayoutEffect, useMemo, useRef } from "react"
import FullCalendar from "@fullcalendar/react"
import dayGridPlugin from "@fullcalendar/daygrid"
import interactionPlugin from "@fullcalendar/interaction"
import type { DatesSetArg, EventContentArg, EventInput } from "@fullcalendar/core"
import { useQuery } from "@tanstack/react-query"
import { Link, useLocation, useSearch } from "wouter"
import { localDateInput, trainingDate } from "@/lib/training"
import { X, Activity, Dumbbell, Calendar as CalIcon, CalendarClock, ArrowRight, CheckCircle2, Trophy, Flag, Plus } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { countdown, detailOptions, formatActivityDistance, stairStats, trackSummary, validDate } from "@workspace/planning"
import { useToday } from "@/hooks/use-today"
import { calendarSessions, type TodaySession as ScheduledSession } from "@/lib/today"
import { TrackAttempts } from "@/components/track-attempts"
import { fetchPlans, type TrainingPlan } from "@/lib/plans"
import { type EventDraft, personalEventPlan, useEvents } from "@/lib/events"
import { upcomingRaces } from "@/lib/upcoming-races"
import { CalendarEventDetails, UpcomingEvents } from "@/components/calendar-events"
import { EventDialog } from "@/components/event-dialog"
import { ScheduledWorkoutCard } from "@/components/scheduled-workout"
import { planComparison } from "@/lib/plan-links"
import { plannedDetails } from "@/lib/plan-days"
import { cn } from "@/lib/utils"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import "./calendar.css"

type CalendarWorkout = CalendarRun | CalendarLift | CalendarActivity

const competitionCategory = categoryDetails("competition")
const emptyDay: CalendarDay = { runs: [], lifts: [], activities: [], totalMiles: 0, totalTonnage: 0, totalActivityMinutes: 0 }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatPace(seconds: number, miles: number): string {
  if (!miles) return "—"
  const ps = seconds / miles
  const pm = Math.floor(ps / 60)
  const psRem = Math.round(ps % 60)
  return `${pm}:${String(psRem).padStart(2, "0")}/mi`
}

function hasTypes(entry: CalendarActivity) {
  return entry.activityType === "sports" || detailOptions(entry.activityType).length > 0
}

function loggedEvent(date: string, entry: CalendarWorkout) {
  const key = categoryFor(entry)
  const kind = "type" in entry ? "run" : "activityType" in entry ? "activity" : "lift"
  return {
    id: kind + "-" + entry.id,
    date,
    title: workoutTitle(entry),
    ...eventColors(key),
    borderColor: "transparent",
    extendedProps: { kind, date, category: key, wrapName: "activityType" in entry && (entry.activityType === "track" || hasTypes(entry)) },
  }
}

function workoutTitle(entry: CalendarWorkout) {
  if ("type" in entry) return entry.distanceMiles.toFixed(1) + " mi • " + entry.type
  if ("activityType" in entry) {
    if (entry.activityType === "track") return calendarActivityLabel(entry)
    const duration = entry.durationSeconds != null || hasTypes(entry)
      ? formatWorkoutDuration(entry.durationSeconds ?? entry.durationMinutes * 60) : entry.durationMinutes + "m"
    return calendarActivityLabel(entry) + " · " + duration
  }
  const [first, ...others] = entry.exerciseNames
  return entry.name?.trim() || (first ? first + (others.length ? " +" + others.length : "") : categoryDetails("lift").label)
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function CalendarPage() {
  const today = useToday()
  const [, navigate] = useLocation()
  const requested = new URLSearchParams(useSearch()).get("date") ?? ""
  const selectedDate = validDate(requested) ? requested : null
  const initial = trainingDate(selectedDate ?? today)
  const [year, setYear] = useState(initial.getFullYear())
  const [month, setMonth] = useState(initial.getMonth() + 1)
  const calendar = useRef<FullCalendar>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<EventDraft | null>(null)
  const monthKey = year + "-" + String(month).padStart(2, "0")
  const races = useEvents(today)
  const monthEvents = useMemo(() => (races.data ?? []).filter(e => e.date.startsWith(monthKey)), [monthKey, races.data])
  const { data: plans, isError: plansError, isLoading: plansLoading } = useQuery({
    queryKey: ["plans"], queryFn: fetchPlans, staleTime: 30_000,
  })
  const upcoming = useMemo(() => upcomingRaces(races.data ?? [], plans ?? [], today), [races.data, plans, today])
  const planned = useMemo(() => calendarSessions(plans ?? [], monthKey), [monthKey, plans])

  const { data, isLoading, isError } = useQuery({
    queryKey: ["calendar", year, month],
    queryFn: () => getCalendar({ year, month }),
    staleTime: 60_000,
  })

  // Keep the previous legend in place until the full month is available.
  const [legend, setLegend] = useState<ReturnType<typeof calendarLegend>>([])
  useLayoutEffect(() => {
    if (!isLoading && !plansLoading) setLegend(calendarLegend(data?.days ?? {}, planned, monthEvents))
  }, [data, planned, monthEvents, isLoading, plansLoading])

  // Build FullCalendar events from day data
  const linked = sameDayResults(planned, monthEvents)
  const events: EventInput[] = monthEvents.map((race, index) => ({
    id: "event-" + race.id,
    date: race.date,
    title: race.name,
    ...eventColors("competition"),
    interactive: true,
    // Positive values sort before missing ones in FullCalendar. Keep the
    // API's start-time order when there are several events on one day.
    extendedProps: { kind: "event", date: race.date, raceOrder: index + 1, remaining: race.result ? "Finished" : countdown(race.date, today) },
  }))
  for (const [date, day] of Object.entries(data?.days ?? {})) {
    for (const entry of [...day.runs, ...day.lifts, ...day.activities]) {
      const event = loggedEvent(date, entry)
      if (!linked.has(event.id)) events.push(event)
    }
  }

  for (const session of planned) {
    events.push({
      id: "planned-" + session.planId + "-" + session.id,
      title: session.title,
      date: session.date,
      backgroundColor: "transparent",
      borderColor: "transparent",
      interactive: true,
      extendedProps: {
        kind: "planned", date: session.date, time: session.time, status: session.status,
        category: categoryFor(session),
        details: plannedDetails(session, !session.workout),
        comparison: session.workout ? planComparison(session.durationMinutes, session.workout, session.distanceMiles) : null,
      },
    })
  }

  const handleDatesSet = useCallback((arg: DatesSetArg) => {
    const start = arg.view.currentStart
    setYear(start.getFullYear())
    setMonth(start.getMonth() + 1)
    if (selectedDate && !selectedDate.startsWith(localDateInput(start).slice(0, 7))) {
      navigate("/calendar", { replace: true })
    }
  }, [navigate, selectedDate])

  // FullCalendar reads initialDate once. Follow links, newly saved events and
  // Back even when the page is already mounted in a different month.
  useLayoutEffect(() => {
    if (selectedDate) calendar.current?.getApi().gotoDate(selectedDate)
  }, [selectedDate])
  const loading = isLoading || plansLoading || races.isLoading
  useLayoutEffect(() => {
    if (!selectedDate?.startsWith(monthKey) || loading) return
    const frame = requestAnimationFrame(() => panel.current?.scrollIntoView({ block: "start" }))
    return () => cancelAnimationFrame(frame)
  }, [selectedDate, monthKey, loading])
  function openDay(date: string) {
    if (date === selectedDate) panel.current?.scrollIntoView({ block: "start" })
    else navigate("/calendar?date=" + date)
  }

  const selectedDay = selectedDate ? data?.days[selectedDate] : null
  const selectedSessions = planned.filter((session) => session.date === selectedDate)
  const selectedEvents = monthEvents.filter(event => event.date === selectedDate)

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex items-center gap-2 sm:gap-4">
        <div className="hidden size-10 shrink-0 items-center justify-center rounded-full bg-muted sm:flex">
          <CalIcon className="size-5 text-muted-foreground" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold tracking-tight sm:text-3xl">Training Calendar</h1>
          <p className="mt-1 hidden text-muted-foreground sm:block">See planned sessions alongside the training you’ve logged.</p>
        </div>
        <Button className="h-11 shrink-0 gap-1.5 px-3" onClick={() => setDraft({ date: today })}>
          <Plus className="size-4" aria-hidden />Add event
        </Button>
      </div>

      {races.isError && <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
        Couldn’t load events. <Button className="h-11" variant="outline" onClick={() => races.refetch()}>Try again</Button>
      </p>}
      {(upcoming.length > 0 || (races.isSuccess && !plansLoading && !plansError)) &&
        <UpcomingEvents events={upcoming} today={today} open={openDay} />}
      {draft && <EventDialog draft={draft} close={() => setDraft(null)} />}

      <ul aria-label="Calendar legend"
        className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-[11px] font-medium text-muted-foreground max-sm:justify-between sm:gap-x-4 sm:text-xs [&>li]:flex [&>li]:items-center [&>li]:gap-1 [&>li]:whitespace-nowrap">
        <li>
          <span className="rounded border border-dashed border-primary bg-primary/5 p-px text-primary"><CalendarClock className="size-3" aria-hidden /></span>
          Planned
        </li>
        <li><CheckCircle2 className="size-3.5 text-success-foreground" aria-hidden />Completed</li>
        <li className="line-through">Skipped</li>
        {legend.map(({ key, label }) => (
          <li key={key}>
            {key === "event"
              ? <Flag aria-hidden className="size-3.5" fill="currentColor" style={{ color: categoryColor("competition") }} />
              : <span className="size-2 rounded-sm shrink-0 sm:size-2.5" style={{ backgroundColor: categoryColor(key) }} />}
            {label}
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Calendar */}
        <div className="min-w-0 space-y-2 lg:col-span-2">
          {plansError && <p role="alert" className="text-sm text-destructive">Couldn’t load planned sessions.</p>}
          {isError && <p role="alert" className="text-sm text-destructive">Couldn’t load completed activities.</p>}
          <div className="uft-calendar rounded-xl border border-border/60 overflow-hidden bg-card" aria-busy={loading}>
            <FullCalendar
              ref={calendar}
              plugins={[dayGridPlugin, interactionPlugin]}
              initialView="dayGridMonth"
              initialDate={initial}
              now={today}
              events={events}
              eventOrder="raceOrder,title"
              eventOrderStrict
              datesSet={handleDatesSet}
              eventClick={arg => openDay(arg.event.extendedProps.date)}
              dateClick={arg => openDay(arg.dateStr)}
              navLinks
              navLinkDayClick={date => openDay(localDateInput(date))}
              dayCellClassNames={arg => localDateInput(arg.date) === selectedDate ? ["is-selected"] : []}
              headerToolbar={{
                left: "prev",
                center: "title",
                right: "next",
              }}
              eventContent={renderEventContent}
              height="auto"
              fixedWeekCount={false}
            />
          </div>
          {(isLoading || plansLoading) && <p role="status" className="text-xs text-muted-foreground">Loading sessions…</p>}
        </div>

        {/* Day detail panel */}
        <div ref={panel} className="min-w-0 scroll-mt-4 lg:col-span-1" aria-live="polite">
          {selectedDate ? (
            <DayDetailPanel
              date={selectedDate}
              today={today}
              day={selectedDay ?? emptyDay}
              planned={selectedSessions}
              events={selectedEvents}
              allEvents={races.data ?? []}
              plan={selectedEvents.length ? personalEventPlan(plans ?? [], selectedDate) : undefined}
              ready={!loading && !isError && !plansError && !races.isError}
              openDialog={setDraft}
              onClose={() => navigate("/calendar", { replace: true })}
            />
          ) : (
            <Card className="border-dashed border-border/40">
              <CardContent className="p-8 flex flex-col items-center justify-center text-center gap-3 text-muted-foreground">
                <CalIcon className="size-10 opacity-20" />
                <p className="text-sm">Select any day to see details.</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Event content renderer ───────────────────────────────────────────────────

function renderEventContent(arg: EventContentArg) {
  if (arg.event.extendedProps.kind === "event") {
    const remaining: string | null = arg.event.extendedProps.remaining
    return <div className="flex items-start gap-1 whitespace-normal px-1 py-1 text-[11px] leading-tight [overflow-wrap:anywhere] max-sm:min-h-11 max-sm:flex-col max-sm:items-center max-sm:justify-center max-sm:gap-0.5 max-sm:px-px max-sm:text-center max-sm:text-[10px] max-sm:tracking-tight"
      title={arg.event.title}>
      <Flag className="size-3 shrink-0" fill="currentColor" aria-hidden />
      <span className="min-w-0 max-w-full">
        <span className="sr-only">Event </span>
        <span className="line-clamp-2 font-semibold">{arg.event.title}</span>
        {remaining && <span className="mt-0.5 block font-medium tabular-nums">
          <span className="max-sm:sr-only">{remaining}</span>
          <span aria-hidden className="sm:hidden">{remaining === "Tomorrow" ? "1 day left" : remaining.replace("weeks", "wk")}</span>
        </span>}
      </span>
    </div>
  }
  if (arg.event.extendedProps.kind === "planned") {
    const { status, comparison, details, time } = arg.event.extendedProps
    const completed = status === "completed"
    const skipped = status === "skipped"
    const competition = !completed && !skipped && arg.event.extendedProps.category === "competition"
    const Icon = completed ? CheckCircle2 : competition ? Trophy : CalendarClock
    const state = completed ? "Completed" : skipped ? "Skipped" : competition ? "Planned competition" : "Planned"
    return (
      <div className={cn("space-y-0.5 rounded border px-px py-1 text-[10px] font-medium leading-tight max-sm:text-center max-sm:tracking-tight sm:px-1 sm:text-[11px]",
          completed ? "border-success bg-success/10 text-success-foreground"
            : skipped ? "border-transparent text-muted-foreground line-through"
            : competition ? "border-dashed"
            : "border-dashed border-primary bg-card text-primary")}
        style={competition ? { ...categoryStyle("competition"), borderColor: categoryColor("competition") } : undefined}
        title={[state, time, arg.event.title, details, comparison].filter(Boolean).join(" · ")}>
        <span className="flex items-center gap-1 max-sm:flex-col max-sm:gap-0.5">
          <Icon className="size-3 shrink-0" aria-hidden />
          <span className="sr-only">{state} </span>
          <span className="line-clamp-2 min-w-0 max-w-full whitespace-normal break-words font-semibold">{arg.event.title}</span>
        </span>
        {time && <span className="block font-mono tabular-nums">{time}</span>}
        <EventMetrics text={details} />
        {comparison && <EventMetrics text={comparison} />}
      </div>
    )
  }
  const { category, kind, wrapName } = arg.event.extendedProps
  const competition = category === "competition"
  const label = competition ? competitionCategory.label + " · " + arg.event.title : arg.event.title
  return (
    <div className="flex items-center justify-center gap-0.5 px-0.5 py-0.5 text-[11px] font-semibold leading-tight max-sm:min-h-11 max-sm:flex-col sm:justify-start sm:gap-1 sm:px-1" title={label}>
      {competition && <><Trophy className="size-3 shrink-0" aria-hidden /><span className="sr-only">{competitionCategory.label} </span></>}
      <span className="min-w-0 max-w-full max-sm:text-center max-sm:text-[10px] max-sm:tracking-tight">
        {kind === "lift"
          ? <span className="line-clamp-2 whitespace-normal break-words">{arg.event.title}</span>
          : <EventMetrics text={arg.event.title} separator={kind === "run" ? " • " : " · "} compact={!wrapName} />}
      </span>
    </div>
  )
}

// Keep distances and units together. In narrow month cells, stack each
// detail instead of leaving separators stranded at the ends of lines.
function EventMetrics({ text, separator = " · ", compact = false }: { text: string; separator?: string; compact?: boolean }) {
  return (
    <span className="block whitespace-normal">
      {text.split(separator).map((part, i) => (
        <span key={i} className="max-sm:block">
          {i > 0 && <span className="max-sm:sr-only">{separator}</span>}
          <span className={cn("inline-block max-w-full align-top", /\d/.test(part) && "font-mono tabular-nums", compact ? "truncate" : "break-words text-balance")}>{part}</span>
        </span>
      ))}
    </span>
  )
}

function CategoryChip({ entry }: { entry: CalendarWorkout }) {
  const { key, label } = categoryDetails(categoryFor(entry))
  const competition = key === "competition"
  const sport = "activityType" in entry ? calendarActivityLabel(entry) : null
  return (
    <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-xs font-semibold [overflow-wrap:anywhere]">
      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5" style={categoryStyle(key)}>
        {competition && <Trophy className="size-3" aria-hidden />}
        {"type" in entry ? entry.type : competition ? label : sport ?? label}
      </span>
      {competition && sport}
    </span>
  )
}

// ─── Day detail panel ─────────────────────────────────────────────────────────

function timedSummary(activity: CalendarActivity) {
  if (activity.activityType === "track") {
    const seconds = activity.durationSeconds ?? activity.durationMinutes * 60
    return seconds > 0 ? formatWorkoutDuration(seconds) : null
  }
  const duration = activity.durationSeconds != null || activity.activityType === "stairmaster" || detailOptions(activity.activityType).length
    ? formatWorkoutDuration(activity.durationSeconds ?? activity.durationMinutes * 60)
    : `${activity.durationMinutes} min`
  return [...stairStats(activity), duration].join(" · ")
}

function DayDetailPanel({ date, today, day, planned, events, allEvents, plan, ready, openDialog, onClose }: {
  date: string; today: string; day: CalendarDay; planned: ScheduledSession[]; events: RaceEvent[]
  allEvents: RaceEvent[]
  plan?: TrainingPlan; ready: boolean; openDialog: (draft: EventDraft) => void; onClose: () => void
}) {
  const d = trainingDate(date)
  const finished = new Set(allEvents.flatMap(e => e.result ? [e.result.kind + "-" + e.result.id] : []))
  const available = [...day.runs, ...day.lifts, ...day.activities].flatMap(workout => {
    const kind = "type" in workout ? "run" : "activityType" in workout ? "activity" : "lift"
    const sport = "type" in workout ? "run" : "activityType" in workout ? workout.activityType : "strength"
    return finished.has(kind + "-" + workout.id) ? [] : [{ kind, sport, id: workout.id, title: workoutTitle(workout) }]
  })
  const linked = sameDayResults(planned, events)
  const empty = !events.length && !planned.length && !day.runs.length && !day.lifts.length && !day.activities.length
  // Same-day linked sessions use the scheduled card instead of the activity
  // row, so keep the actual type, pack weight and climbing stats there too.
  const loggedDetails = new Map(day.activities.map(a => [a.id, [
    a.activityDetail && calendarActivityLabel(a),
    a.carriedWeightLbs != null && a.carriedWeightLbs + " lb",
    ...stairStats(a),
  ].filter(Boolean).join(" · ")]))
  const other = {
    runs: day.runs.filter(run => !linked.has("run-" + run.id)),
    lifts: day.lifts.filter(lift => !linked.has("lift-" + lift.id)),
    activities: day.activities.filter(activity => !linked.has("activity-" + activity.id)),
  }
  const activitySeconds = day.activities.reduce(
    (total, activity) => total + (activity.durationSeconds ?? activity.durationMinutes * 60),
    0,
  )

  return (
    <Card className="border-border/60 animate-in slide-in-from-right-4 duration-200">
      <CardContent className="p-5 space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {d.toLocaleDateString(undefined, { weekday: "long" })}
            </p>
            <h3 className="font-bold text-lg leading-tight">
              {d.toLocaleDateString(undefined, { month: "long", day: "numeric" })}
            </h3>
          </div>
          <Button variant="ghost" size="icon" aria-label="Close day details" className="-mr-2 -mt-2 size-11 shrink-0" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </div>

        {events.map(event => (
          <CalendarEventDetails key={event.id} event={event} today={today} plan={plan} planned={planned}
            workouts={available.filter(w => !event.sport || event.sport === w.sport)} edit={() => openDialog({ event })} />
        ))}
        {empty && ready && <p className="text-sm text-muted-foreground">Nothing on this day.</p>}
        {/* Summary badges use logged activities only. */}
        <div className="flex flex-wrap gap-2 empty:hidden">
          {day.totalMiles > 0 && (
            <Badge variant="outline" className="font-mono tabular-nums" style={categoryStyle("run")}>
              <Activity className="size-3 mr-1" />
              {day.totalMiles.toFixed(1)} mi
            </Badge>
          )}
          {day.totalTonnage > 0 && (
            <Badge variant="outline" className="font-mono tabular-nums" style={categoryStyle("lift")}>
              <Dumbbell className="size-3 mr-1" />
              {day.totalTonnage >= 1000 ? `${(day.totalTonnage / 1000).toFixed(1)}k` : day.totalTonnage} lbs
            </Badge>
          )}
          {activitySeconds > 0 && (
            <Badge variant="outline" className="gap-1">
              <span className="font-mono tabular-nums">{formatWorkoutDuration(activitySeconds)}</span> cross-training / recovery
            </Badge>
          )}
        </div>

        {planned.length > 0 && (
          <section className="space-y-2" aria-label="Planned sessions">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <CalendarClock className="size-3.5" /> Training plan
            </h4>
            {planned.map((session) => (
              <div key={session.planId + "-" + session.id}>
                <ScheduledWorkoutCard session={session} planId={session.planId} planName={session.planName} creatorName={session.creatorName} ended={session.ended} />
                {session.workout && (session.workout.date !== date || linked.has(session.workout.kind + "-" + session.workout.workoutId)) && <>
                  {!!session.workout.results?.length && <div className="mt-3 px-2">
                    <TrackAttempts results={session.workout.results} />
                  </div>}
                  <div className="flex flex-wrap items-center justify-end gap-x-2">
                    {session.workout.kind === "activity" &&
                      <span className="mr-auto font-mono text-xs tabular-nums empty:hidden">{loggedDetails.get(session.workout.workoutId)}</span>}
                    <EditSessionLink kind={session.workout.kind} id={session.workout.workoutId} from="calendar" />
                  </div>
                </>}
              </div>
            ))}
          </section>
        )}

        {planned.length > 0 && (other.runs.length + other.lifts.length + other.activities.length > 0) && (
          <h4 className="border-t pt-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {events.length ? "Logged workouts" : "Other workouts"}
          </h4>
        )}

        {/* Runs */}
        {other.runs.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Activity className="size-3" /> Runs
            </p>
            {other.runs.map((run) => (
              <div key={run.id} className="bg-muted/30 rounded-lg p-3 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CategoryChip entry={run} />
                  <EditSessionLink kind="run" id={run.id} from="calendar" />
                  <Link href={activityHref("run", run.id)}>
                    <span className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-0.5">
                      View <ArrowRight className="size-3" />
                    </span>
                  </Link>
                </div>
                <div className="grid grid-cols-2 gap-1 font-mono text-sm tabular-nums">
                  <span className="font-semibold">{run.distanceMiles.toFixed(2)} mi</span>
                  <span className="text-muted-foreground text-right">{formatWorkoutDuration(run.durationSeconds)}</span>
                  <span className="text-xs text-muted-foreground col-span-2">
                    {formatPace(run.durationSeconds, run.distanceMiles)}
                    {run.avgHr ? ` • ${run.avgHr} bpm avg` : ""}
                    {run.rpe ? ` • RPE ${run.rpe}` : ""}
                    {run.treadmill ? ` • treadmill${run.inclinePercent != null ? ` at ${run.inclinePercent}% incline` : ""}` : ""}
                  </span>
                </div>
                {run.notes && (
                  <p className="text-xs text-muted-foreground italic border-t border-border/40 pt-1 mt-1 leading-relaxed">
                    {run.notes}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Lifts */}
        {other.lifts.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Dumbbell className="size-3" /> Lifts
            </p>
            {other.lifts.map((lift) => (
              <div key={lift.id} className="bg-muted/30 rounded-lg p-3 space-y-1.5">
                {lift.competition && <CategoryChip entry={lift} />}
                {lift.name?.trim() && <p className="text-sm font-semibold break-words">{lift.name}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-mono font-semibold tabular-nums">
                    {lift.durationSeconds != null && <>{formatWorkoutDuration(lift.durationSeconds)} · </>}
                    {lift.tonnage >= 1000 ? `${(lift.tonnage / 1000).toFixed(1)}k` : lift.tonnage} lbs volume
                  </span>
                  <EditSessionLink kind="lift" id={lift.id} from="calendar" />
                  <Link href={activityHref("lift", lift.id)}>
                    <span className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-0.5">
                      View <ArrowRight className="size-3" />
                    </span>
                  </Link>
                </div>
                <div className="flex flex-wrap gap-1">
                  {lift.exerciseNames.map((name) => (
                    <span key={name} className="text-xs px-1.5 py-0.5 rounded" style={categoryStyle("lift")}>
                      {name}
                    </span>
                  ))}
                </div>
                {lift.notes && (
                  <p className="text-xs text-muted-foreground italic border-t border-border/40 pt-1 leading-relaxed">
                    {lift.notes}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {other.activities.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Activity className="size-3" /> Cross-training & recovery
            </p>
            {other.activities.map((activity) => (
              <div key={activity.id} className="bg-muted/30 rounded-lg p-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CategoryChip entry={activity} />
                  <span className="text-xs font-mono font-semibold tabular-nums empty:hidden">{timedSummary(activity)}</span>
                </div>
                {!!activity.results?.length && <>
                  <p className="border-b border-border/60 pb-2 text-pretty text-sm">{trackSummary(activity.results, 2)}</p>
                  <TrackAttempts results={activity.results} />
                </>}
                <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-3">
                  {activity.distanceMiles != null && <span className="font-mono tabular-nums">
                    {formatActivityDistance(activity.distanceMiles, activity.activityType, activity.activityDetail,
                      activity.distanceMiles.toFixed(2), activity.distanceUnit)}
                  </span>}
                  {activity.carriedWeightLbs != null && <span className="font-mono tabular-nums">{activity.carriedWeightLbs} lb</span>}
                  {activity.rpe != null && <span className="font-mono tabular-nums">RPE {activity.rpe}</span>}
                  <EditSessionLink kind="activity" id={activity.id} from="calendar" />
                  <Link href={activityHref("activity", activity.id)} className="ml-auto flex items-center gap-0.5 hover:text-primary">
                    View <ArrowRight className="size-3" />
                  </Link>
                </div>
                {activity.notes && (
                  <p className="text-xs text-muted-foreground italic border-t border-border/40 pt-1 leading-relaxed">
                    {activity.notes}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
        {date >= today && <Button variant="outline" className="h-11 w-full gap-1.5" onClick={() => openDialog({ date })}>
          <Plus className="size-4" aria-hidden />Add event
        </Button>}
      </CardContent>
    </Card>
  )
}
