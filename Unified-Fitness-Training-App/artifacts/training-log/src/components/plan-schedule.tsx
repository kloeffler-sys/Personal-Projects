import { CalendarDays, Plus, Trash2 } from "lucide-react"
import { addDays, programmingWindow, type Cadence, type PlanSession } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { sportNames, types, type Sport } from "@/workout/model"
import { trainingDate } from "@/lib/training"
import { cn } from "@/lib/utils"

const choices = [["day", "Day by day"], ["weeks", "Weeks"], ["month", "One month"]] as const
const shortDay = (date: string) => trainingDate(date).toLocaleDateString(undefined, { month: "short", day: "numeric" })

export function PlanSchedule({ start, target, today, cadence, sessions, defaultSport, onCadence, onChange }: {
  start: string; target: string; today: string; cadence: Cadence; sessions: PlanSession[]; defaultSport: Sport
  onCadence: (next: Cadence) => void; onChange: (sessions: PlanSession[]) => void
}) {
  const { from, to, contains } = programmingWindow(start, target, today, cadence)
  const visible = sessions.filter(s => contains(s.date) || !s.date)
  const hidden = sessions.length - visible.length
  function addSession(date: string) {
    const id = crypto.randomUUID()
    onChange([...sessions, { id, date, sport: defaultSport, title: "" }])
    requestAnimationFrame(() => {
      const input = document.getElementById("session-" + id)
      input?.scrollIntoView({ block: "center" })
      input?.focus({ preventScroll: true })
    })
  }
  function update(id: string, next: Partial<PlanSession>) {
    onChange(sessions.map(s => s.id === id ? { ...s, ...next } : s))
  }
  if (from > to) return <p className="text-sm">This plan has ended. Your outline and saved sessions will stay in your history.</p>
  return <div className="space-y-4">
    <div>
      <h3 className="font-semibold">How far ahead do you want to program?</h3>
      <p className="text-sm text-muted-foreground">Your window moves forward each day. Reopen the plan anytime to program more sessions.</p>
    </div>
    <div className="flex flex-wrap gap-2">
      {choices.map(([interval, label]) => <Button key={interval} variant={cadence.interval === interval ? "default" : "outline"}
        size="sm" aria-pressed={cadence.interval === interval} onClick={() => onCadence({ ...cadence, interval })}>{label}</Button>)}
    </div>
    {cadence.interval === "weeks" && <div className="flex flex-wrap gap-1.5" aria-label="Weeks ahead" role="group">
      {[1, 2, 3, 4].map(weeks => <Button key={weeks} size="sm" variant="outline" aria-pressed={cadence.weeks === weeks}
        className={cn("text-xs", weeks === cadence.weeks && "border-primary bg-primary/10 text-primary")}
        onClick={() => onCadence({ ...cadence, weeks })}>{weeks} {weeks === 1 ? "week" : "weeks"}</Button>)}
    </div>}
    <div className="rounded-xl border bg-background/40 p-3">
      <p className="flex items-center gap-2 text-sm font-semibold" aria-live="polite"><CalendarDays className="size-4 text-primary" />
        {shortDay(from)}{to !== from && " – " + shortDay(to)} · {visible.length} {visible.length === 1 ? "session" : "sessions"}</p>
      <p className="mt-1 text-xs text-muted-foreground">Pick a date to add a session. Leave rest days open.</p>
      <div className="mt-3 grid grid-cols-7 gap-1.5">
        {Array.from({ length: Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1 }, (_, index) => {
          const date = addDays(from, index)
          const booked = visible.some(s => s.date === date)
          return <button key={date} type="button" aria-label={"Add session on " + date} onClick={() => addSession(date)}
            className={cn("rounded-md border py-1 text-sm hover:border-primary", booked && "border-primary/60 bg-primary/10 text-primary")}>
            <span className="block text-[10px]">{trainingDate(date).toLocaleDateString(undefined, { weekday: "short" })}</span>
            {Number(date.slice(-2))}{booked && <span aria-hidden> •</span>}
          </button>
        })}
      </div>
    </div>
    {hidden > 0 && <p className="text-xs text-muted-foreground">{hidden} saved {hidden === 1 ? "session stays" : "sessions stay"} on the calendar outside this window.</p>}
    {visible.map((session, index) => (
      <fieldset key={session.id} className="min-w-0 space-y-3 rounded-xl border bg-background/40 p-3">
        <legend className="px-1 text-xs font-semibold text-primary">Session {index + 1}</legend>
        <div className="flex gap-2">
          <Input id={"session-" + session.id} aria-label="Session name" placeholder="Session name" value={session.title} maxLength={150}
            onChange={e => update(session.id, { title: e.target.value })} />
          <Button size="icon" variant="ghost" aria-label={"Remove session " + (index + 1)}
            onClick={() => onChange(sessions.filter(s => s.id !== session.id))}><Trash2 className="size-4" /></Button>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="min-w-0 space-y-1 text-xs">Date
            <Input type="date" min={from} max={to} className="min-w-0 px-2 text-sm" value={session.date}
              onChange={e => {
                const date = e.target.value
                if (!date || contains(date)) update(session.id, { date })
              }} />
          </label>
          <label className="min-w-0 space-y-1 text-xs">Activity
            <select aria-label="Activity" className="block h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={session.sport}
              onChange={e => update(session.id, { sport: e.target.value as Sport })}>
              {types.map(type => <option key={type} value={type}>{sportNames[type]}</option>)}
            </select>
          </label>
          <label className="min-w-0 space-y-1 text-xs">Start time
            <Input type="time" className="px-2 text-sm" value={session.time ?? ""} onChange={e => update(session.id, { time: e.target.value || undefined })} />
          </label>
          <label className="min-w-0 space-y-1 text-xs">Minutes
            <Input type="number" min={1} max={1440} placeholder="Optional" value={session.durationMinutes ?? ""}
              onChange={e => update(session.id, { durationMinutes: e.target.value ? Number(e.target.value) : undefined })} />
          </label>
        </div>
        <Textarea aria-label="Session details" rows={2} placeholder="Sets, reps, pace, intervals or instructions…" maxLength={2000}
          value={session.notes ?? ""} onChange={e => update(session.id, { notes: e.target.value || undefined })} />
      </fieldset>
    ))}
    <Button variant="outline" size="sm" className="gap-1.5" onClick={() => addSession(from)}><Plus className="size-4" /> Add session</Button>
  </div>
}
