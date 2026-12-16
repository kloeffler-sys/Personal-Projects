import { EditSessionLink } from "@/components/edit-session-link"
import { sessionFetch } from "@workspace/api-client-react"
import { useState, useCallback, useMemo } from "react"
import FullCalendar from "@fullcalendar/react"
import dayGridPlugin from "@fullcalendar/daygrid"
import interactionPlugin from "@fullcalendar/interaction"
import type { EventClickArg, DatesSetArg, EventContentArg } from "@fullcalendar/core"
import { useQuery } from "@tanstack/react-query"
import { Link, useSearch } from "wouter"
import { trainingDate } from "@/lib/training"
import { X, Activity, Dumbbell, Calendar as CalIcon, CalendarClock, ArrowRight, CheckCircle2 } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { compareSessions, validDate, type ScheduledWorkout } from "@workspace/planning"
import { fetchPlans } from "@/lib/plans"
import { ScheduledWorkoutCard } from "@/components/scheduled-workout"
import { planComparison } from "@/lib/plan-links"
import { cn } from "@/lib/utils"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import "./calendar.css"


// ─── Types ────────────────────────────────────────────────────────────────────

interface RunActivity {
  id: number
  type: string
  distanceMiles: number
  durationSeconds: number
  notes: string | null
  avgHr: number | null
  rpe: number | null
  treadmill?: boolean
  inclinePercent?: number | null
}

interface LiftActivity {
  id: number
  name?: string | null
  durationSeconds?: number | null
  notes: string | null
  exerciseNames: string[]
  tonnage: number
}

interface OtherActivity {
  id: number
  activityType: string
  durationMinutes: number
  durationSeconds?: number | null
  distanceMiles: number | null
  rpe: number | null
  notes: string | null
}

interface DayData {
  runs: RunActivity[]
  lifts: LiftActivity[]
  activities: OtherActivity[]
  totalMiles: number
  totalTonnage: number
}

type ScheduledSession = ScheduledWorkout & { planId: number; planName: string }

const emptyDay: DayData = { runs: [], lifts: [], activities: [], totalMiles: 0, totalTonnage: 0 }

interface CalendarData {
  year: number
  month: number
  days: Record<string, DayData>
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatPace(seconds: number, miles: number): string {
  if (!miles) return "—"
  const ps = seconds / miles
  const pm = Math.floor(ps / 60)
  const psRem = Math.round(ps % 60)
  return `${pm}:${String(psRem).padStart(2, "0")}/mi`
}

function getRunTypeColor(type: string) {
  const map: Record<string, string> = {
    Easy: "#22c55e",
    Tempo: "#f59e0b",
    Long: "#3b82f6",
    Race: "#ef4444",
    Trail: "#8b5cf6",
    Interval: "#ec4899",
    Recovery: "#14b8a6",
  }
  return map[type] ?? "#64748b"
}

const activityLabels: Record<string, string> = {
  swimming: "Swim",
  cycling: "Bike",
  elliptical: "Elliptical",
  stairmaster: "StairMaster",
  sauna: "Sauna",
}

const activityColors: Record<string, string> = {
  swimming: "#06b6d4",
  cycling: "#84cc16",
  elliptical: "#a78bfa",
  stairmaster: "#f97316",
  sauna: "#fb7185",
}

// A same-day result is already represented by its scheduled card. On a
// different date, keep the actual on the day it happened. Never filter totals.
function sameDayResults(sessions: ScheduledSession[]) {
  return new Set(sessions.flatMap(s => s.workout?.date === s.date
    ? [s.workout.kind + "-" + s.workout.workoutId] : []))
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function CalendarPage() {
  const requested = new URLSearchParams(useSearch()).get("date") ?? ""
  const initial = validDate(requested) ? trainingDate(requested) : new Date()
  const [year, setYear] = useState(initial.getFullYear())
  const [month, setMonth] = useState(initial.getMonth() + 1)
  const [selectedDate, setSelectedDate] = useState<string | null>(validDate(requested) ? requested : null)
  const monthKey = year + "-" + String(month).padStart(2, "0")
  const { data: plans, isError: plansError, isLoading: plansLoading } = useQuery({
    queryKey: ["plans"], queryFn: fetchPlans, staleTime: 30_000,
  })
  const planned = useMemo(() => (plans ?? []).flatMap((plan) =>
    (plan.programming?.sessions ?? []).filter((s) => s.date.startsWith(monthKey + "-"))
      .map((session) => ({ ...session, planId: plan.id, planName: plan.name })),
  ).sort(compareSessions), [monthKey, plans])

  const { data, isLoading, isError } = useQuery<CalendarData>({
    queryKey: ["calendar", year, month],
    queryFn: async () => {
      const r = await sessionFetch(`/api/calendar?year=${year}&month=${month}`)
      if (!r.ok) throw new Error("Failed to load calendar")
      return r.json()
    },
    staleTime: 60_000,
  })

  // Build FullCalendar events from day data
  const linked = sameDayResults(planned)
  const events = data
    ? Object.entries(data.days).flatMap(([date, day]) => {
        const evts: object[] = []
        day.runs.forEach((run) => {
          if (linked.has("run-" + run.id)) return
          evts.push({
            id: `run-${run.id}`,
            title: `${run.distanceMiles.toFixed(1)} mi • ${run.type}`,
            date,
            backgroundColor: getRunTypeColor(run.type),
            borderColor: "transparent",
            extendedProps: { kind: "run", date, runId: run.id },
          })
        })
        day.lifts.forEach((lift) => {
          if (linked.has("lift-" + lift.id)) return
          evts.push({
            id: `lift-${lift.id}`,
            title: lift.name?.trim() || (lift.exerciseNames.length
              ? lift.exerciseNames[0]! + (lift.exerciseNames.length > 1 ? ` +${lift.exerciseNames.length - 1}` : "")
              : "Lift"),
            date,
            backgroundColor: "#f97316",
            borderColor: "transparent",
            extendedProps: { kind: "lift", date, liftId: lift.id },
          })
        })
        day.activities.forEach((activity) => {
          if (linked.has("activity-" + activity.id)) return
          const label = activityLabels[activity.activityType] ?? activity.activityType
          evts.push({
            id: `activity-${activity.id}`,
            title: `${label} · ${activity.durationSeconds != null ? formatWorkoutDuration(activity.durationSeconds) : `${activity.durationMinutes}m`}`,
            date,
            backgroundColor: activityColors[activity.activityType] ?? "#64748b",
            borderColor: "transparent",
            extendedProps: { kind: "activity", date, activityId: activity.id },
          })
        })
        return evts
      })
    : []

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
        comparison: session.workout ? planComparison(session.durationMinutes, session.workout) : null,
      },
    })
  }

  const handleDatesSet = useCallback((arg: DatesSetArg) => {
    // FullCalendar fires this on navigation — detect which month is being shown
    const mid = new Date((arg.start.getTime() + arg.end.getTime()) / 2)
    setYear(mid.getFullYear())
    setMonth(mid.getMonth() + 1)
    setSelectedDate(current => current?.startsWith(mid.getFullYear() + "-" + String(mid.getMonth() + 1).padStart(2, "0")) ? current : null)
  }, [])

  const handleEventClick = useCallback((arg: EventClickArg) => {
    const date = arg.event.extendedProps["date"] as string
    setSelectedDate(date)
  }, [])

  const handleDateClick = useCallback((arg: { dateStr: string }) => {
    if (data?.days[arg.dateStr] || planned.some((session) => session.date === arg.dateStr)) {
      setSelectedDate(arg.dateStr)
    }
  }, [data, planned])

  const selectedDay = selectedDate ? data?.days[selectedDate] : null
  const selectedSessions = planned.filter((session) => session.date === selectedDate)

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex items-center gap-4">
        <div className="size-10 rounded-full bg-primary/15 flex items-center justify-center">
          <CalIcon className="size-5 text-primary" />
        </div>
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Training Calendar</h1>
          <p className="text-muted-foreground mt-1">See planned sessions alongside the training you’ve logged.</p>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="rounded border border-dashed border-primary/70 bg-primary/5 p-0.5 text-primary"><CalendarClock className="size-3" /></span>
          Planned
        </span>
        <span className="flex items-center gap-1.5"><CheckCircle2 className="size-3.5 text-emerald-500" />Completed</span>
        <span className="line-through">Skipped</span>
        {[
          { label: "Easy", color: "#22c55e" }, { label: "Tempo", color: "#f59e0b" },
          { label: "Long", color: "#3b82f6" }, { label: "Race", color: "#ef4444" },
          { label: "Trail", color: "#8b5cf6" }, { label: "Interval", color: "#ec4899" },
          { label: "Lift", color: "#f97316" },
          { label: "Swim", color: "#06b6d4" }, { label: "Bike", color: "#84cc16" },
          { label: "Elliptical", color: "#a78bfa" }, { label: "StairMaster", color: "#f97316" },
          { label: "Sauna", color: "#fb7185" },
        ].map(({ label, color }) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm shrink-0" style={{ backgroundColor: color }} />
            {label}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Calendar */}
        <div className="min-w-0 space-y-2 lg:col-span-2">
          {plansError && <p role="alert" className="text-sm text-destructive">Couldn’t load planned sessions.</p>}
          {isError && <p role="alert" className="text-sm text-destructive">Couldn’t load completed activities.</p>}
          <div className="uft-calendar rounded-xl border border-border/60 overflow-hidden bg-card" aria-busy={isLoading || plansLoading}>
            <FullCalendar
              plugins={[dayGridPlugin, interactionPlugin]}
              initialView="dayGridMonth"
              initialDate={initial}
              events={events}
              datesSet={handleDatesSet}
              eventClick={handleEventClick}
              dateClick={handleDateClick}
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
        <div className="min-w-0 lg:col-span-1" aria-live="polite">
          {selectedDate && (selectedDay || selectedSessions.length > 0) ? (
            <DayDetailPanel
              date={selectedDate}
              day={selectedDay ?? emptyDay}
              planned={selectedSessions}
              onClose={() => setSelectedDate(null)}
            />
          ) : (
            <Card className="border-dashed border-border/40">
              <CardContent className="p-8 flex flex-col items-center justify-center text-center gap-3 text-muted-foreground">
                <CalIcon className="size-10 opacity-20" />
                <p className="text-sm">Click any highlighted day to see details.</p>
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
  if (arg.event.extendedProps.kind === "planned") {
    const time = arg.event.extendedProps.time as string | undefined
    const label = (time ? time + " · " : "") + arg.event.title
    const { status, comparison } = arg.event.extendedProps
    const completed = status === "completed"
    const skipped = status === "skipped"
    const Icon = completed ? CheckCircle2 : CalendarClock
    const state = completed ? "Completed" : skipped ? "Skipped" : "Planned"
    return (
      <div className={cn("rounded border px-1 py-0.5 text-[11px] font-medium",
          completed ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
            : skipped ? "border-transparent text-muted-foreground line-through"
            : "border-dashed border-primary/70 bg-primary/5 text-primary")}
        title={[state, label, comparison].filter(Boolean).join(" · ")}>
        <span className="flex items-center gap-1">
          <Icon className="size-3 shrink-0" aria-hidden />
          <span className="sr-only">{state} </span>
          <span className="truncate">{label}</span>
        </span>
        {comparison && <span className="block truncate">{comparison}</span>}
      </div>
    )
  }
  const color = arg.event.backgroundColor
  return (
    <div
      className="px-1.5 py-0.5 rounded text-[11px] font-medium truncate cursor-pointer"
      style={{ backgroundColor: `light-dark(color-mix(in srgb, ${color} 58%, black), ${color})`, color: "#fff" }}
    >
      {arg.event.title}
    </div>
  )
}

// ─── Day detail panel ─────────────────────────────────────────────────────────

function DayDetailPanel({ date, day, planned, onClose }: {
  date: string; day: DayData; planned: ScheduledSession[]; onClose: () => void
}) {
  const d = new Date(date + "T12:00:00")
  const linked = sameDayResults(planned)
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
          <Button variant="ghost" size="icon" aria-label="Close day details" className="size-7 shrink-0" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </div>

        {/* Summary badges use logged activities only. */}
        <div className="flex flex-wrap gap-2 empty:hidden">
          {day.totalMiles > 0 && (
            <Badge variant="outline" className="font-mono">
              <Activity className="size-3 mr-1" />
              {day.totalMiles.toFixed(1)} mi
            </Badge>
          )}
          {day.totalTonnage > 0 && (
            <Badge variant="outline" className="font-mono">
              <Dumbbell className="size-3 mr-1" />
              {day.totalTonnage >= 1000 ? `${(day.totalTonnage / 1000).toFixed(1)}k` : day.totalTonnage} lbs
            </Badge>
          )}
          {activitySeconds > 0 && (
            <Badge variant="outline" className="font-mono">
              {formatWorkoutDuration(activitySeconds)} cross-training / recovery
            </Badge>
          )}
        </div>

        {planned.length > 0 && (
          <section className="space-y-2" aria-label="Planned sessions">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
              <CalendarClock className="size-3.5" /> Training plan
            </h4>
            {planned.map((session) => (
              <div key={session.planId + "-" + session.id}>
                <ScheduledWorkoutCard session={session} planId={session.planId} planName={session.planName} />
                {session.workout && <div className="flex justify-end">
                  <EditSessionLink kind={session.workout.kind} id={session.workout.workoutId} from="calendar" />
                </div>}
              </div>
            ))}
          </section>
        )}

        {planned.length > 0 && (other.runs.length + other.lifts.length + other.activities.length > 0) && (
          <h4 className="border-t pt-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Other workouts</h4>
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
                  <span
                    className="text-xs font-bold px-2 py-0.5 rounded-full"
                    style={{ backgroundColor: getRunTypeColor(run.type) + "33", color: `light-dark(hsl(var(--foreground)), ${getRunTypeColor(run.type)})` }}
                  >
                    {run.type}
                  </span>
                  <EditSessionLink kind="run" id={run.id} from="calendar" />
                  <Link href={`/workout?tab=history&run=${run.id}`}>
                    <span className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-0.5">
                      View <ArrowRight className="size-3" />
                    </span>
                  </Link>
                </div>
                <div className="grid grid-cols-2 gap-1 text-sm">
                  <span className="font-mono font-bold">{run.distanceMiles.toFixed(2)} mi</span>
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
                {lift.name?.trim() && <p className="text-sm font-semibold break-words">{lift.name}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-mono text-orange-400 font-bold">
                    {lift.durationSeconds != null && <>{formatWorkoutDuration(lift.durationSeconds)} · </>}
                    {lift.tonnage >= 1000 ? `${(lift.tonnage / 1000).toFixed(1)}k` : lift.tonnage} lbs volume
                  </span>
                  <EditSessionLink kind="lift" id={lift.id} from="calendar" />
                  <Link href={`/lifts/${lift.id}`}>
                    <span className="text-xs text-muted-foreground hover:text-primary transition-colors flex items-center gap-0.5">
                      View <ArrowRight className="size-3" />
                    </span>
                  </Link>
                </div>
                <div className="flex flex-wrap gap-1">
                  {lift.exerciseNames.map((name) => (
                    <span key={name} className="text-xs bg-orange-500/10 text-orange-300 px-1.5 py-0.5 rounded">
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
            {other.activities.map((activity) => {
              const label = activityLabels[activity.activityType] ?? activity.activityType
              const color = activityColors[activity.activityType] ?? "#64748b"
              return (
                <div key={activity.id} className="bg-muted/30 rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ color: `light-dark(hsl(var(--foreground)), ${color})`, backgroundColor: `${color}22` }}>
                      {label}
                    </span>
                    <span className="text-xs font-mono font-semibold">
                      {activity.durationSeconds != null ? formatWorkoutDuration(activity.durationSeconds) : `${activity.durationMinutes} min`}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-3">
                    {activity.distanceMiles != null && <span>{activity.distanceMiles.toFixed(2)} mi</span>}
                    {activity.rpe != null && <span>RPE {activity.rpe}</span>}
                    <EditSessionLink kind="activity" id={activity.id} from="calendar" />
                    <Link href={`/workout?tab=history&activity=${activity.id}`} className="ml-auto flex items-center gap-0.5 hover:text-primary">
                      View <ArrowRight className="size-3" />
                    </Link>
                  </div>
                  {activity.notes && (
                    <p className="text-xs text-muted-foreground italic border-t border-border/40 pt-1 leading-relaxed">
                      {activity.notes}
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
