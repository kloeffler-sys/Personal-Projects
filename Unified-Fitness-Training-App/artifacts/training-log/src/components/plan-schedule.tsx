import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import { CalendarDays, Plus, Trash2 } from "lucide-react"
import { addDays, programmingWindow, type Cadence, type PlanSession } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { ScheduledWorkoutActions, ScheduledWorkoutCard } from "@/components/scheduled-workout"
import type { TrainingPlan } from "@/lib/plans"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { sportNames, types, type Sport } from "@/workout/model"
import {
  addSessionToDay, changeSessionSport, firstInvalidSession, scheduleCells, selectedDay, sessionErrors, sessionsForDay,
} from "@/lib/plan-days"
import { trainingDate } from "@/lib/training"
import { cn } from "@/lib/utils"
import { randomUuid } from "@/lib/uuid"

const choices = [["day", "Day by day"], ["weeks", "Weeks"], ["month", "One month"]] as const
const shortDay = (date: string) => trainingDate(date).toLocaleDateString(undefined, { month: "short", day: "numeric" })
const dayHeading = (date: string) => trainingDate(date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const sessionCount = (count: number) => count + (count === 1 ? " session" : " sessions")

export function PlanSchedule({
  start, target, today, cadence, sessions, defaultSport, onCadence, onChange, validationAttempt = 0, savedPlan, actionHint,
}: {
  savedPlan?: TrainingPlan; actionHint?: string
  start: string; target: string; today: string; cadence: Cadence; sessions: PlanSession[]; defaultSport: Sport
  onCadence: (next: Cadence) => void; onChange: (sessions: PlanSession[]) => void; validationAttempt?: number
}) {
  const range = programmingWindow(start, target, today, cadence)
  const { from, to, contains } = range
  const [selectedDate, setSelectedDate] = useState(from)
  const [notice, setNotice] = useState("")
  const day = selectedDay(range, selectedDate)
  const visible = sessions.filter(s => contains(s.date))
  const hidden = sessions.length - visible.length
  const onDay = sessionsForDay(visible, day)
  const saved = new Map(savedPlan?.programming.sessions.map(session => [session.id, session]))
  const counts = new Map<string, number>()
  for (const session of visible) counts.set(session.date, (counts.get(session.date) ?? 0) + 1)

  const focusRequest = useRef<{ id: string; preventScroll: boolean } | null>(null)
  const lastAttempt = useRef(validationAttempt)
  useLayoutEffect(() => {
    if (day !== selectedDate) {
      setSelectedDate(day)
      setNotice("")
    }
    if (lastAttempt.current !== validationAttempt) {
      lastAttempt.current = validationAttempt
      const problem = firstInvalidSession(visible)
      if (problem) {
        const { session, field } = problem
        focusRequest.current = { id: "session-" + session.id + "-" + field, preventScroll: false }
        setNotice("")
        if (session.date !== day) {
          setSelectedDate(session.date)
          return // Wait for the newly selected day's fields to mount.
        }
      }
    }
    const request = focusRequest.current
    if (request) {
      focusRequest.current = null
      document.getElementById(request.id)?.focus({ preventScroll: request.preventScroll })
    }
  })

  function selectDay(date: string) {
    setSelectedDate(date)
    setNotice("")
  }

  function navigateDay(event: KeyboardEvent<HTMLButtonElement>, date: string) {
    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key]
    if (!offset || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    const next = addDays(date, offset)
    if (!contains(next)) return
    selectDay(next)
    document.getElementById("plan-day-" + next)?.focus({ preventScroll: true })
  }

  function addSession() {
    const id = randomUuid()
    focusRequest.current = { id: "session-" + id + "-title", preventScroll: true }
    setNotice("")
    onChange(addSessionToDay(sessions, day, defaultSport, id))
  }

  function update(session: PlanSession) {
    if (session.date !== day) setNotice("Moved to " + shortDay(session.date) + ".")
    onChange(sessions.map(s => s.id === session.id ? session : s))
  }

  if (from > to) return <p className="text-sm">This plan has ended. Your outline and saved sessions will stay in your history.</p>
  return <div className="space-y-4">
    <div>
      <h3 className="font-semibold">How far ahead do you want to program?</h3>
      <p className="text-sm text-muted-foreground">Your window moves forward each day. Reopen the plan anytime to program more sessions.</p>
    </div>
    <div className="flex flex-wrap gap-2">
      {choices.map(([interval, label]) => <Button key={interval} type="button" variant={cadence.interval === interval ? "default" : "outline"}
        size="sm" aria-pressed={cadence.interval === interval} onClick={() => onCadence({ ...cadence, interval })}>{label}</Button>)}
    </div>
    {cadence.interval === "weeks" && <div className="flex flex-wrap gap-1.5" aria-label="Weeks ahead" role="group">
      {[1, 2, 3, 4].map(weeks => <Button key={weeks} type="button" size="sm" variant="outline" aria-pressed={cadence.weeks === weeks}
        className={cn("text-xs", weeks === cadence.weeks && "border-primary bg-primary/10 text-primary")}
        onClick={() => onCadence({ ...cadence, weeks })}>{weeks} {weeks === 1 ? "week" : "weeks"}</Button>)}
    </div>}
    <div className="rounded-xl border bg-background/40 p-3">
      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold" aria-live="polite">
        <CalendarDays className="size-4 text-primary" />
        {shortDay(from)}{to !== from && " – " + shortDay(to)} · {sessionCount(visible.length)}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">Select a day to view or schedule training.</p>
      <div role="group" aria-label="Select a training day" className="mt-3 grid grid-cols-7 gap-1 sm:gap-1.5">
        {weekdays.map(label => <span key={label} aria-hidden className="pb-1 text-center text-[11px] font-medium text-muted-foreground">{label}</span>)}
        {scheduleCells(range).map((date, index) => {
          if (!date) return <span key={index} aria-hidden />
          const count = counts.get(date) ?? 0
          const selected = date === day
          return <button key={date} type="button" id={"plan-day-" + date} data-testid={"plan-day-" + date}
            aria-label={dayHeading(date) + ", " + sessionCount(count)} aria-pressed={selected}
            aria-current={date === today ? "date" : undefined} aria-controls="selected-day-sessions" tabIndex={selected ? 0 : -1}
            onClick={() => selectDay(date)} onKeyDown={event => navigateDay(event, date)}
            className={cn("flex h-11 min-w-0 flex-col items-center justify-center rounded-lg border text-sm tabular-nums hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              count > 0 && "border-primary/50 bg-primary/5 text-primary",
              selected && "border-primary bg-primary font-bold text-primary-foreground")}>
            {Number(date.slice(-2))}
            <span aria-hidden className="flex h-3 items-center gap-0.5 text-[10px] font-semibold leading-none">
              {count > 0 && <span className="size-1 rounded-full bg-current" />}{count > 1 && count}
            </span>
          </button>
        })}
      </div>
    </div>
    {hidden > 0 && <p className="text-xs text-muted-foreground">{hidden} saved {hidden === 1 ? "session stays" : "sessions stay"} on the calendar outside this window.</p>}
    <section id="selected-day-sessions" aria-labelledby="selected-day-heading" className="min-w-0 space-y-3 rounded-xl border bg-background/40 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="selected-day-heading" aria-live="polite" className="font-semibold">{dayHeading(day)}</h3>
        <Button type="button" size="sm" data-testid="add-plan-session" className="gap-1.5" onClick={addSession}>
          <Plus aria-hidden className="size-4" /> Add session on {shortDay(day)}
        </Button>
      </div>
      {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
      {!onDay.length && <p className="text-sm text-muted-foreground">Rest day. Nothing planned.</p>}
      {actionHint && day <= today && onDay.some(s => saved.get(s.id)?.status === "planned") &&
        <p role="status" className="text-xs text-muted-foreground">{actionHint}</p>}
      {onDay.map((session, index) => {
        const record = saved.get(session.id)
        if (savedPlan && record && record.status !== "planned") {
          return <div key={session.id} className="space-y-2">
            <h4 className="text-xs font-semibold text-primary">Session {index + 1}</h4>
            <ScheduledWorkoutCard planId={savedPlan.id} session={record} readOnly />
          </div>
        }
        return <div key={session.id} className="space-y-3">
          <SessionEditor session={session} number={index + 1} from={from} to={to} onChange={update}
            onRemove={() => {
              setNotice("")
              onChange(sessions.filter(s => s.id !== session.id))
            }} />
          {savedPlan && record && !actionHint && record.date <= today &&
            <ScheduledWorkoutActions planId={savedPlan.id} session={record} />}
        </div>
      })}
    </section>
  </div>
}

function SessionEditor({ session, number, from, to, onChange, onRemove }: {
  session: PlanSession; number: number; from: string; to: string
  onChange: (next: PlanSession) => void; onRemove: () => void
}) {
  const [dateError, setDateError] = useState("")
  const errors = sessionErrors(session)
  const prefix = "session-" + session.id
  return <fieldset className="min-w-0 space-y-3 border-t pt-2">
    <legend className="pr-2 text-xs font-semibold text-primary">Session {number}</legend>
    <div>
      <div className="flex gap-2">
        <Input id={prefix + "-title"} aria-label="Session name" placeholder="Session name" value={session.title} maxLength={150}
          className="min-w-0" aria-invalid={!!errors.title} aria-describedby={errors.title ? prefix + "-title-error" : undefined}
          onChange={e => onChange({ ...session, title: e.target.value })} />
        <Button type="button" size="icon" variant="ghost" className="shrink-0" aria-label={"Remove session " + number} onClick={onRemove}>
          <Trash2 className="size-4" />
        </Button>
      </div>
      {errors.title && <p id={prefix + "-title-error"} role="alert" className="mt-1 text-xs text-destructive">{errors.title}</p>}
    </div>
    <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2 md:grid-cols-4">
      <label className="min-w-0 space-y-1 text-xs">Date
        <Input type="date" min={from} max={to} className="min-w-0 px-2 text-sm" value={session.date}
          aria-describedby={dateError ? prefix + "-date-error" : undefined}
          onChange={e => {
            const date = e.target.value
            // Keep the valid date until the athlete picks another day in this window.
            if (!date || date < from || date > to) {
              setDateError("Choose a day from " + shortDay(from) + " to " + shortDay(to) + ".")
              return
            }
            setDateError("")
            onChange({ ...session, date })
          }} />
      </label>
      <label className="min-w-0 space-y-1 text-xs">Activity
        <select aria-label="Activity" className="block h-10 w-full rounded-md border border-input bg-background px-2 text-sm" value={session.sport}
          onChange={e => onChange(changeSessionSport(session, e.target.value as Sport))}>
          {types.map(type => <option key={type} value={type}>{sportNames[type]}</option>)}
        </select>
      </label>
      <label className="min-w-0 space-y-1 text-xs">Start time
        <Input type="time" className="min-w-0 px-2 text-sm" value={session.time ?? ""} onChange={e => onChange({ ...session, time: e.target.value || undefined })} />
      </label>
      <label className="min-w-0 space-y-1 text-xs">Minutes
        <Input id={prefix + "-durationMinutes"} type="number" min={1} max={1440} placeholder="Optional" value={session.durationMinutes ?? ""}
          aria-invalid={!!errors.durationMinutes} aria-describedby={errors.durationMinutes ? prefix + "-minutes-error" : undefined}
          onChange={e => onChange({ ...session, durationMinutes: e.target.value ? Number(e.target.value) : undefined })} />
      </label>
    </div>
    {dateError && <p id={prefix + "-date-error"} role="alert" className="text-xs text-destructive">{dateError}</p>}
    {errors.durationMinutes && <p id={prefix + "-minutes-error"} role="alert" className="text-xs text-destructive">{errors.durationMinutes}</p>}
    <Textarea aria-label="Session details" rows={2} placeholder="Sets, reps, pace, intervals or instructions…" maxLength={2000}
      value={session.notes ?? ""} onChange={e => onChange({ ...session, notes: e.target.value || undefined })} />
  </fieldset>
}
