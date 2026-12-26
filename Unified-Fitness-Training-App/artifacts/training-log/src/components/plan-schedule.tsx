import { Fragment, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "wouter"
import type { RaceEvent } from "@workspace/api-client-react"
import { EventGoal } from "@/components/event-goal"
import { googleCalendarQuery } from "@/lib/google-calendar"
import { categoryColor } from "@/lib/calendar-categories"
import { ChooseWorkout } from "@/components/choose-workout"
import { deletedTemplateMessage, templateQuery, templateSummary, type WorkoutTemplate } from "@/lib/workout-templates"
import { CalendarDays, ChevronRight, Copy, Dumbbell, Flag, Moon, Plus, Trash2 } from "lucide-react"
import { activityLabel, addDays, allowsDistance, countdown, plannedRunTypes, programmingWindow, sessionLimits, weekOf, type Cadence, type PlanSession } from "@workspace/planning"
import { ActivityTypePicker } from "@/components/activity-type-picker"
import { SportsFields } from "@/components/sports-fields"
import { Button } from "@/components/ui/button"
import { CompetitionField } from "@/components/competition-field"
import { CopyWeekDialog } from "@/components/copy-week-dialog"
import { GridTotal, PlanWeekTotals } from "@/components/plan-week-totals"
import type { DraftVolumePlan } from "@/lib/plan-volume"
import { useWeekStartsOn } from "@/hooks/use-week-starts-on"
import { ScheduledWorkoutActions, ScheduledWorkoutCard } from "@/components/scheduled-workout"
import type { TrainingPlan } from "@/lib/plans"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { sportNames, types, type Sport } from "@/workout/model"
import {
  addSessionToDay, changeActivityDetail, changeRunType, chooseWorkout, changeSessionSport, changeSportsDetails, duplicateSession, firstInvalidSession, scheduleCells,
  canAddEvent, eventSession, nextUnscheduledDay, scheduleEvents, selectedDay, sessionErrors, sessionsForDay, toggleRestDay, weekHeaders,
} from "@/lib/plan-days"
import { trainingDate } from "@/lib/training"
import { cn } from "@/lib/utils"
import { randomUuid } from "@/lib/uuid"

const choices = [["day", "Day by day"], ["weeks", "Weeks"], ["month", "One month"]] as const
const shortDay = (date: string) => trainingDate(date).toLocaleDateString(undefined, { month: "short", day: "numeric" })
const dayHeading = (date: string) => trainingDate(date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
const sessionCount = (count: number) => count + (count === 1 ? " session" : " sessions")

export function PlanSchedule({
  volumePlan, today, cadence, sessions, restDays, events, eventsError, forGroup, defaultSport, onCadence, onChange, validationAttempt = 0,
  savedPlan, actionHint, editedNames, onNameEdit, onTemplateDirty, onSaveDay, saving, saveBlocked,
}: {
  savedPlan?: TrainingPlan; actionHint?: string
  events: RaceEvent[]; eventsError: boolean; forGroup: boolean
  onSaveDay: (afterSave: () => void) => void; saving: boolean; saveBlocked: boolean
  onTemplateDirty: (dirty: boolean) => void
  editedNames: ReadonlySet<string>; onNameEdit: (id: string) => void
  volumePlan: DraftVolumePlan; today: string; cadence: Cadence; sessions: PlanSession[]; defaultSport: Sport
  onCadence: (next: Cadence) => void; onChange: (sessions: PlanSession[], restDays?: string[]) => void
  restDays: string[]; validationAttempt?: number
}) {
  const { start, target, sports, phases } = volumePlan
  const range = programmingWindow(start, target, today, cadence)
  const { from, to, contains } = range
  const [selectedDate, setSelectedDate] = useState(from)
  const [notice, setNotice] = useState<{ message: string; sessionId?: string } | null>(null)
  const day = selectedDay(range, selectedDate)
  const resting = restDays.includes(day)
  const visible = sessions.filter(s => contains(s.date))
  const outside = sessions.filter(s => !contains(s.date))
  const onDay = sessionsForDay(visible, day)
  const eventsByDay = scheduleEvents(range, events)
  const dayEvents = eventsByDay.get(day) ?? []
  const saved = useMemo(() => new Map(savedPlan?.programming.sessions.map(session => [session.id, session])), [savedPlan])
  const hasLaterWorkouts = outside.some(s => s.date > to && saved.has(s.id))
  const firstDay = useWeekStartsOn()
  const selectedWeek = weekOf(day, firstDay)
  const firstWeek = weekOf(from, firstDay)
  const primary = sports.find(sport => phases.some(p => p.volumeTargets?.some(t => t.sport === sport)))
    ?? sports[0] ?? sessions[0]?.sport ?? defaultSport
  const cells = scheduleCells(range, firstDay)
  const [inspectedDate, setInspectedDate] = useState<string>()
  const readOnlyDay = inspectedDate && !contains(inspectedDate) && weekOf(inspectedDate, firstDay) === selectedWeek ? inspectedDate : undefined
  const previousWeek = weekOf(from, firstDay, 1)
  const hasPreviousWeek = outside.some(s => s.date >= previousWeek && s.date < firstWeek)
  const counts = new Map<string, number>()
  for (const session of visible) counts.set(session.date, (counts.get(session.date) ?? 0) + 1)

  const [choosingId, setChoosingId] = useState<string>()
  const choosing = sessions.find(session => session.id === choosingId && session.sport === "strength")
  const templates = useQuery({ ...templateQuery, enabled: onDay.some(session => session.templateId != null) })
  const attached = (session: PlanSession) => templates.data?.find(t => t.id === session.templateId)
  const focusRequest = useRef<string | null>(null)
  const lastAttempt = useRef(validationAttempt)
  useLayoutEffect(() => {
    if (day !== selectedDate) {
      setSelectedDate(day)
      setNotice(null)
    }
    if (lastAttempt.current !== validationAttempt) {
      lastAttempt.current = validationAttempt
      const problem = firstInvalidSession(visible)
      if (problem) {
        const { session, field } = problem
        focusRequest.current = "session-" + session.id + "-" + field
        setNotice(null)
        if (session.date !== day || readOnlyDay) {
          setInspectedDate(undefined)
          setSelectedDate(session.date)
          return // Wait for the newly selected day's fields to mount.
        }
      }
    }
    const request = focusRequest.current
    if (request && !saving && !choosing) {
      focusRequest.current = null
      const field = document.getElementById(request)
      field?.focus()
      // Center editors above the fixed mobile navigation, even after adding several.
      field?.scrollIntoView({ block: request === "selected-day-heading" ? "start" : "center" })
    }
  })

  function selectDay(date: string) {
    setInspectedDate(undefined)
    setSelectedDate(date)
    setNotice(null)
  }

  function inspectDay(date: string) {
    // Earlier days in this week may be readable but outside the editable window.
    if (contains(date)) selectDay(date)
    else setInspectedDate(date)
    focusRequest.current = "selected-day-heading"
    if (date === (readOnlyDay ?? day)) {
      document.getElementById("selected-day-heading")?.focus()
      focusRequest.current = null
    }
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
    if (defaultSport === "strength") setChoosingId(id)
    else focusRequest.current = "session-" + id + "-title"
    setNotice(null)
    onChange(addSessionToDay(sessions, day, defaultSport, id))
  }

  function addRace({ session, notice }: ReturnType<typeof eventSession>) {
    const id = randomUuid()
    onNameEdit(id)
    focusRequest.current = "session-" + id + "-title"
    setNotice(notice ? { sessionId: id, message: notice } : null)
    onChange([...sessions, { ...session, id }])
  }

  function closeChooser() {
    if (choosing) focusRequest.current = "session-" + choosing.id + "-workout"
    setChoosingId(undefined)
  }

  function saveDay() {
    setNotice(null)
    onSaveDay(() => {
      const next = nextUnscheduledDay(range, sessions, day, restDays, eventsByDay.keys())
      focusRequest.current = "selected-day-heading"
      if (next) setSelectedDate(next)
      setNotice({ message: "Saved " + dayHeading(day) + ". " + (next
        ? "Now on " + dayHeading(next) + "."
        : "No open days left after this one in your window.") })
    })
  }

  function update(session: PlanSession) {
    if (session.date !== day) setNotice({ message: "Moved to " + shortDay(session.date) + "." })
    else if (!notice?.sessionId) setNotice(null)
    onChange(sessions.map(s => s.id === session.id ? session : s))
  }

  function copySession(session: PlanSession) {
    setInspectedDate(undefined)
    const id = randomUuid()
    if (editedNames.has(session.id)) onNameEdit(id)
    focusRequest.current = "session-" + id + "-date"
    setNotice({ sessionId: id, message: "Copied. Change the date to move it to another day." })
    onChange(duplicateSession(sessions, session.id, id, contains(session.date) ? session.date : day))
  }

  function copyWeekButton(sourceStart: string) {
    return <CopyWeekDialog sourceStart={sourceStart} sessions={sessions} restDays={restDays} saved={saved} window={range} planEnd={target} plan={volumePlan}
      newId={source => {
        const id = randomUuid()
        if (editedNames.has(source.id)) onNameEdit(id)
        return id
      }}
      onCopy={(next, destination, message, nextMarks) => {
        setInspectedDate(undefined)
        setSelectedDate(destination)
        setNotice({ message })
        onChange(next, nextMarks)
      }} />
  }

  if (from > to) return <p className="text-sm">This plan has ended. Your outline and saved sessions will stay in your history.</p>
  return <div className="space-y-4">
    {choosing && <ChooseWorkout onDirtyChange={onTemplateDirty} onClose={closeChooser} onChoose={template => {
      update(chooseWorkout(choosing, template, editedNames.has(choosing.id), attached(choosing)?.name))
      closeChooser()
    }} />}
    <h3 className="font-semibold">How far ahead do you want to program?</h3>
    <div className="flex flex-wrap gap-2">
      {choices.map(([interval, label]) => <Button key={interval} type="button" variant={cadence.interval === interval ? "default" : "outline"}
        size="sm" aria-pressed={cadence.interval === interval} onClick={() => onCadence({ ...cadence, interval })}>{label}</Button>)}
    </div>
    {cadence.interval === "weeks" && <div className="flex flex-wrap gap-1.5" aria-label="Weeks ahead" role="group">
      {[1, 2, 3, 4].map(weeks => <Button key={weeks} type="button" size="sm" variant="outline" aria-pressed={cadence.weeks === weeks}
        className={cn("text-xs", weeks === cadence.weeks && "border-primary bg-primary/10 text-action-selected")}
        onClick={() => onCadence({ ...cadence, weeks })}>{weeks} {weeks === 1 ? "week" : "weeks"}</Button>)}
    </div>}
    <p className="text-sm text-muted-foreground" aria-live="polite">{hasLaterWorkouts
      ? `Workouts after ${shortDay(to)} are already in your plan. You can change them once they're within your window.`
      : "Your window moves forward each day. Reopen the plan anytime to program more sessions."}</p>
    <div className="rounded-xl border bg-background/40 p-3">
      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold" aria-live="polite">
        <CalendarDays className="size-4 text-muted-foreground" />
        {shortDay(from)}{to !== from && " – " + shortDay(to)} · {sessionCount(visible.length)}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">Select a day to view or schedule training.</p>
      {eventsError && <p role="status" className="mt-1 text-xs text-muted-foreground">Couldn't load your events.</p>}
      <div role="group" aria-label="Select a training day" className="mt-3 grid grid-cols-7 gap-1 sm:gap-1.5 lg:grid-cols-[repeat(7,minmax(0,1fr))_6rem]">
        {weekHeaders(firstWeek).map(label => <span key={label} aria-hidden className="pb-1 text-center text-[11px] font-medium text-muted-foreground">{label}</span>)}
        <span className="hidden text-right text-xs text-muted-foreground lg:block">{sportNames[primary]}</span>
        {Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) => {
          const weekStart = addDays(firstWeek, i * 7)
          return <Fragment key={weekStart}>
            {Array.from({ length: 7 }, (_, index) => {
              const date = cells[i * 7 + index]
              if (!date) return <span key={index} aria-hidden />
              const count = counts.get(date) ?? 0
              const rest = restDays.includes(date)
              const races = eventsByDay.get(date)
              const selected = date === day && !readOnlyDay
              return <button key={date} type="button" id={"plan-day-" + date} data-testid={"plan-day-" + date}
                aria-label={[dayHeading(date), rest ? "rest day" : sessionCount(count), ...(races ?? []).map(r => r.name)].join(", ")}
                aria-pressed={selected}
                aria-current={date === today ? "date" : undefined} aria-controls="selected-day-sessions" tabIndex={date === day ? 0 : -1}
                onClick={() => selectDay(date)} onKeyDown={event => navigateDay(event, date)}
                className={cn("flex h-11 min-w-0 flex-col items-center justify-center rounded-lg border text-sm tabular-nums hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  count > 0 && "border-primary/50 bg-primary/5 text-action-selected",
                  selected && "border-primary bg-primary-button font-bold text-primary-foreground")}>
                {Number(date.slice(-2))}
                <span aria-hidden className="flex h-3 items-center gap-0.5 text-[10px] font-semibold leading-none">
                  {races && <Flag className={cn("size-3.5 shrink-0", selected && "rounded-sm bg-background p-px")}
                    style={{ color: categoryColor("competition") }} fill="currentColor" />}
                  {rest && <Moon className="size-3" />}
                  {count > 0 && <span className="size-1 rounded-full bg-current" />}{count > 1 && count}
                </span>
              </button>
            })}
            <GridTotal plan={volumePlan} sessions={sessions} sport={primary} saved={saved} weekStart={weekStart} />
          </Fragment>
        })}
      </div>
    </div>
    {outside.length > 0 && <details className="rounded-xl border px-3 text-sm">
      <summary className="cursor-pointer py-3 font-medium">Copy from outside this window ({outside.length})</summary>
      {hasPreviousWeek && <div className="mb-3">{copyWeekButton(previousWeek)}</div>}
      <p className="text-xs text-muted-foreground">Copies go to {dayHeading(day)}. The original stays on the calendar.</p>
      <ul className="mt-2 max-h-64 divide-y overflow-auto">
        {outside.map((session, index) => <li key={session.id} className="flex items-center justify-between gap-2 py-1">
          <div className="min-w-0">
            <p className="break-words font-medium">{session.title}</p>
            <p className="text-xs text-muted-foreground">{shortDay(session.date)} · {activityLabel(session.sport, session)} · {saved.get(session.id)?.status}</p>
          </div>
          <DuplicateButton number={onDay.length + index + 1} onClick={() => copySession(session)} />
        </li>)}
      </ul>
    </details>}
    <PlanWeekTotals plan={volumePlan} sessions={sessions} weekStart={selectedWeek} saved={saved} onInspect={inspectDay} />
    <section id="selected-day-sessions" aria-labelledby="selected-day-heading" className="min-w-0 space-y-3 rounded-xl border bg-background/40 p-3 sm:p-4">
      {readOnlyDay ? <>
        <h3 id="selected-day-heading" tabIndex={-1} className="scroll-mt-20 font-semibold">{dayHeading(readOnlyDay)}</h3>
        <p className="text-sm text-muted-foreground">This day is outside your programming window.</p>
        {savedPlan && sessionsForDay(outside, readOnlyDay).map(s => {
          const record = saved.get(s.id)
          return record && <ScheduledWorkoutCard key={s.id} planId={savedPlan.id} session={record} readOnly />
        })}
        <Button type="button" variant="outline" onClick={() => selectDay(day)}>Return to {shortDay(day)}</Button>
      </> : <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="selected-day-heading" tabIndex={-1} aria-live="polite" className="scroll-mt-20 font-semibold outline-none">{dayHeading(day)}</h3>
          {copyWeekButton(selectedWeek)}
        </div>
        {notice && !notice.sessionId && <p role="status" className="text-sm text-muted-foreground">{notice.message}</p>}
        {dayEvents.map(event => {
          const race = eventSession(event, forGroup, savedPlan?.followerCount)
          const canAdd = canAddEvent(event, dayEvents, onDay)
          return <article key={event.id} className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
              <span className="flex items-center gap-2">
                <Flag aria-hidden className="size-4" style={{ color: categoryColor("competition") }} fill="currentColor" />
                {event.sport ? sportNames[event.sport] : "Multi-sport or other"}
                {event.startTime && <time className="font-mono">{event.startTime}</time>}
              </span>
              <span className="tabular-nums">{countdown(event.date, today)}</span>
            </div>
            <h4 className="text-base font-semibold leading-tight">{event.name}</h4>
            <EventGoal event={event} />
            {canAdd && race.shared && <p className="text-xs text-muted-foreground">People following this plan will see this session.</p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link href={"/calendar?date=" + event.date}
                className="inline-flex min-h-11 items-center font-medium text-action-selected hover:underline">View event</Link>
              {canAdd && <Button type="button" variant="outline" className="h-11 gap-1.5 px-3" onClick={() => addRace(race)}>
                <Plus aria-hidden className="size-4" /> Add to plan
              </Button>}
            </div>
          </article>
        })}
        {!onDay.length && (!dayEvents.length || resting) && <p className="text-sm text-muted-foreground" aria-live="polite">
          {resting ? "Rest day" : "Nothing planned yet."}
        </p>}
        {actionHint && day <= today && onDay.some(s => !saved.has(s.id) || saved.get(s.id)?.status === "planned") &&
          <p role="status" className="text-xs text-muted-foreground">{actionHint}</p>}
        {onDay.map((session, index) => {
          const record = saved.get(session.id)
          if (savedPlan && record && record.status !== "planned") {
            return <div key={session.id} className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-foreground">Session {index + 1}</h4>
                <DuplicateButton number={index + 1} onClick={() => copySession(session)} />
              </div>
              <ScheduledWorkoutCard planId={savedPlan.id} session={record} readOnly />
            </div>
          }
          return <div key={session.id} className="space-y-3">
            <SessionEditor session={session} number={index + 1} from={from} to={to} onChange={update}
              onChoose={() => setChoosingId(session.id)} template={attached(session)} loaded={templates.isSuccess}
              nameEdited={editedNames.has(session.id)} onNameEdit={() => onNameEdit(session.id)}
              notice={notice?.sessionId === session.id ? notice.message : undefined} onDuplicate={() => copySession(session)}
              onRemove={() => {
                setNotice(null)
                onChange(sessions.filter(s => s.id !== session.id))
              }} />
            {savedPlan && record && !actionHint && record.date <= today &&
              <ScheduledWorkoutActions planId={savedPlan.id} session={record} />}
          </div>
        })}
        <Button type="button" variant="outline" data-testid="add-plan-session" aria-label={"Add session on " + shortDay(day)}
          className="h-11 w-full gap-1.5" onClick={addSession}>
          <Plus aria-hidden className="size-4" /> Add session
        </Button>
        {!onDay.length && (!dayEvents.length || resting) && <Button type="button" variant="outline" className="h-11 w-full gap-1.5"
          onClick={() => {
            setNotice(null)
            onChange(sessions, toggleRestDay(restDays, day, sessions))
          }}>
          <Moon aria-hidden className="size-4" /> {resting ? "Remove rest day" : "Mark as rest day"}
        </Button>}
        <Button type="button" className="h-11 w-full" disabled={saving || saveBlocked}
          aria-label={(saving ? "Saving… " : "Save day, ") + dayHeading(day)} onClick={saveDay}>
          {saving ? "Saving…" : "Save day"}
        </Button>
      </>}
    </section>
  </div>
}

function DuplicateButton({ number, onClick }: { number: number; onClick: () => void }) {
  return <Button type="button" size="icon" variant="ghost" className="shrink-0"
    aria-label={"Duplicate session " + number} title="Duplicate session" onClick={onClick}>
    <Copy aria-hidden className="size-4" />
  </Button>
}

function SessionEditor({ session, onChoose, template, loaded, number, from, to, onChange, onRemove, onDuplicate, nameEdited, onNameEdit, notice }: {
  onChoose: () => void; template?: WorkoutTemplate; loaded: boolean
  session: PlanSession; number: number; from: string; to: string
  onChange: (next: PlanSession) => void; onRemove: () => void
  onDuplicate: () => void; nameEdited: boolean; onNameEdit: () => void; notice?: string
}) {
  const [dateError, setDateError] = useState("")
  const errors = sessionErrors(session)
  const limits = sessionLimits(session.competition)
  const prefix = "session-" + session.id
  const { data: calendar } = useQuery(googleCalendarQuery)
  const showTimeHint = calendar?.configured && calendar.status === "active" && !session.time
  return <fieldset className="min-w-0 space-y-3 border-t pt-2">
    <legend className="pr-2 text-xs font-semibold text-foreground">Session {number}</legend>
    <div>
      <div className="flex gap-2">
        <Input id={prefix + "-title"} aria-label="Session name" placeholder="Session name" value={session.title} maxLength={150}
          className="min-w-0" aria-invalid={!!errors.title} aria-describedby={errors.title ? prefix + "-title-error" : undefined}
          onChange={e => {
            onNameEdit()
            onChange({ ...session, title: e.target.value })
          }} />
        <DuplicateButton number={number} onClick={onDuplicate} />
        <Button type="button" size="icon" variant="ghost" className="shrink-0" aria-label={"Remove session " + number} onClick={onRemove}>
          <Trash2 className="size-4" />
        </Button>
      </div>
      {errors.title && <p id={prefix + "-title-error"} role="alert" className="mt-1 text-xs text-destructive">{errors.title}</p>}
    </div>
    {notice && <p id={prefix + "-notice"} role="status" className="text-sm text-muted-foreground">{notice}</p>}
    {/* At md the expanded sidebar takes 16rem. Pair tracks until the full date fits. */}
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4 md:max-lg:[&>label]:col-span-2">
      <label className="min-w-0 space-y-1 text-xs">Date
        <Input id={prefix + "-date"} type="date" min={from} max={to} className="min-w-0 px-2 text-sm" value={session.date}
          aria-describedby={dateError ? prefix + "-date-error" : notice ? prefix + "-notice" : undefined}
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
        <select aria-label="Activity" className="block h-11 w-full rounded-md border border-input bg-background px-2 text-sm sm:h-10" value={session.sport}
          onChange={e => {
            const sport = e.target.value as Sport
            onChange(changeSessionSport(session, sport, nameEdited, template?.name))
            if (sport === "strength") onChoose()
          }}>
          {types.map(type => <option key={type} value={type}>{sportNames[type]}</option>)}
        </select>
      </label>
      {session.sport === "strength" && <div className="col-span-full min-w-0 space-y-1.5">
        <p className="text-xs font-medium">Workout</p>
        <Button id={prefix + "-workout"} type="button" variant="outline" className="h-auto min-h-11 w-full justify-start gap-2"
          onClick={onChoose} aria-haspopup="dialog">
          <Dumbbell aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{template?.name ?? "Choose a workout"}</span>
          <ChevronRight aria-hidden className="ml-auto size-4 shrink-0" />
        </Button>
        {template && <p className="break-words text-xs leading-relaxed text-muted-foreground">{templateSummary(template)}</p>}
        {loaded && session.templateId && !template && <p role="status" className="text-sm text-muted-foreground">
          {deletedTemplateMessage}
        </p>}
      </div>}
      <ActivityTypePicker sport={session.sport} value={session.activityDetail}
        onChange={detail => onChange(changeActivityDetail(session, detail, nameEdited))} />
      {session.sport === "sports" && <div className="col-span-full">
        <SportsFields optional value={session} onChange={details => onChange(changeSportsDetails(session, details, nameEdited))} />
      </div>}
      {session.sport === "run" && <label className="min-w-0 space-y-1 text-xs">Run type
        <select aria-label="Run type" className="block h-11 w-full rounded-md border border-input bg-background px-2 text-sm sm:h-10"
          value={session.runType ?? "Easy"} onChange={e => onChange(changeRunType(session,
            e.target.value as NonNullable<PlanSession["runType"]>, nameEdited))}>
          {plannedRunTypes.map(type => <option key={type}>{type}</option>)}
        </select>
      </label>}
      <div className="min-w-0 space-y-1 text-xs md:max-lg:col-span-2">
        <label htmlFor={prefix + "-time"}>Start time</label>
        <Input id={prefix + "-time"} type="time" className="h-11 min-w-0 px-2 text-sm"
          aria-describedby={showTimeHint ? prefix + "-time-hint" : undefined}
          value={session.time ?? ""} onChange={e => onChange({ ...session, time: e.target.value || undefined })} />
        {showTimeHint && <p id={prefix + "-time-hint"} className="leading-relaxed text-muted-foreground">
          Add a time to put this on Google Calendar.
        </p>}
      </div>
      <label className="min-w-0 space-y-1 text-xs">Minutes
        <Input id={prefix + "-durationMinutes"} type="number" min={1} max={limits.minutes} placeholder="Optional" value={session.durationMinutes ?? ""}
          aria-invalid={!!errors.durationMinutes} aria-describedby={errors.durationMinutes ? prefix + "-minutes-error" : undefined}
          onChange={e => onChange({ ...session, durationMinutes: e.target.value ? Number(e.target.value) : undefined })} />
      </label>
      {allowsDistance(session.sport, session.activityDetail) && <label className="min-w-0 space-y-1 text-xs">Distance (mi)
        <Input id={prefix + "-distanceMiles"} type="number" inputMode="decimal" min="0.01" max={limits.miles} step="0.01"
          placeholder="Optional" value={session.distanceMiles ?? ""} aria-invalid={!!errors.distanceMiles}
          aria-describedby={errors.distanceMiles ? prefix + "-distance-error" : undefined}
          onChange={e => onChange({ ...session, distanceMiles: e.target.value ? Number(e.target.value) : undefined })} />
      </label>}
      {session.sport === "run" && <>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 self-end text-sm font-medium">
          <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={!!session.treadmill}
            onChange={e => onChange({ ...session, treadmill: e.target.checked, inclinePercent: undefined })} />
          Treadmill
        </label>
        {session.treadmill && <label className="min-w-0 space-y-1 text-xs">Incline %
          <Input id={prefix + "-inclinePercent"} type="number" inputMode="decimal" min="0" max="30" step="0.1"
            placeholder="Optional" value={session.inclinePercent ?? ""} aria-invalid={!!errors.inclinePercent}
            aria-describedby={errors.inclinePercent ? prefix + "-incline-error" : undefined}
            onChange={e => onChange({ ...session, inclinePercent: e.target.value ? Number(e.target.value) : undefined })} />
        </label>}
      </>}
    </div>
    {dateError && <p id={prefix + "-date-error"} role="alert" className="text-xs text-destructive">{dateError}</p>}
    {errors.durationMinutes && <p id={prefix + "-minutes-error"} role="alert" className="text-xs text-destructive">{errors.durationMinutes}</p>}
    {errors.distanceMiles && <p id={prefix + "-distance-error"} role="alert" className="text-xs text-destructive">{errors.distanceMiles}</p>}
    {errors.inclinePercent && <p id={prefix + "-incline-error"} role="alert" className="text-xs text-destructive">{errors.inclinePercent}</p>}
    <CompetitionField checked={session.competition ?? false}
      onChange={e => onChange({ ...session, competition: e.target.checked })} />
    <Textarea aria-label="Session details" rows={2} placeholder="Sets, reps, pace, intervals or instructions…" maxLength={2000}
      value={session.notes ?? ""} onChange={e => onChange({ ...session, notes: e.target.value || undefined })} />
  </fieldset>
}
