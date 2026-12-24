import { useRef, useState, type FormEvent } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { createEvent, deleteEvent, getListEventsQueryKey, updateEvent } from "@workspace/api-client-react"
import { eventDistanceUnits, eventFields, eventInputSchema, sportNames, workoutTypes, type WorkoutType } from "@workspace/planning"
import { ChevronDown, Flag } from "lucide-react"
import { useLocation } from "wouter"
import { ClockFields, CustomDistance } from "@/components/goal-fields"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useToday } from "@/hooks/use-today"
import { categoryStyle } from "@/lib/calendar-categories"
import { invalidateTraining } from "@/lib/invalidate-training"
import { distanceDraft, eventDistances, eventGoal, eventGoalValues, type DistanceDraft } from "@/lib/event-goal"
import { clockInputs } from "@/lib/goal-format"
import type { EventDraft } from "@/lib/events"
import { dialogStyle, selectStyle } from "@/workout/shared"

const label = "grid min-w-0 gap-1.5 text-sm font-medium"
const field = "h-11 min-w-0 rounded-lg text-base font-normal"

export function EventDialog({ draft, close }: { draft: EventDraft; close: () => void }) {
  const { event } = draft
  const today = useToday()
  const [, navigate] = useLocation()
  const client = useQueryClient()
  const [name, setName] = useState(event?.name ?? draft.name ?? "")
  const [date, setDate] = useState(event?.date ?? draft.date ?? today)
  const [sport, setSport] = useState<WorkoutType | null>(event?.sport ?? null)
  // Keep the previous sport's distance in the draft until the dialog closes.
  const [distances, setDistances] = useState<Partial<Record<WorkoutType, DistanceDraft>>>({})
  const [clock, setClock] = useState(() => clockInputs(event?.goalTimeSeconds))
  const [goal, setGoal] = useState(event?.goal ?? "")
  const fields = eventFields(sport)
  const choices = eventDistances(sport)
  const distance = (sport && distances[sport]) || distanceDraft(sport, event)
  function updateDistance(change: Partial<DistanceDraft>) {
    if (sport) setDistances({ ...distances, [sport]: { ...distance, ...change } })
  }
  const race = eventGoalValues(sport, distance, clock, goal)
  const pace = race.error ? "" : eventGoal(race.values).pace
  const [time, setTime] = useState(event?.startTime ?? "")
  const [location, setLocation] = useState(event?.location ?? "")
  const [notes, setNotes] = useState(event?.notes ?? "")
  const [details, setDetails] = useState(!!(time || location || notes))
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState("")
  const saving = useRef(false)
  const change = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      if (deleting && event) {
        await deleteEvent(event.id)
        return
      }
      if (race.error) throw new RangeError(race.error)
      const input = eventInputSchema.safeParse({
        name, date, ...race.values, startTime: time || null,
        location: location.trim() || null, notes: notes.trim() || null,
      })
      if (!input.success) throw new RangeError(input.error.issues[0].message)
      if (date < today && date !== event?.date) throw new RangeError("Choose today or a future date.")
      return event ? updateEvent(event.id, input.data, { today }) : createEvent(input.data, { today })
    },
    onSuccess: async saved => {
      if (event?.result && !saved?.result) invalidateTraining(client)
      await client.invalidateQueries({ queryKey: getListEventsQueryKey() })
      close()
      if (saved) navigate("/calendar?date=" + saved.date)
    },
    onError: (reason: Error & { data?: { error?: string } }) => {
      setError(reason instanceof RangeError ? reason.message : reason.data?.error ||
        (deleting ? "Couldn’t delete the event. Try again." : "Couldn’t save the event. Check your connection and try again."))
    },
    onSettled: () => { saving.current = false },
  })
  function submit(e: FormEvent) {
    e.preventDefault()
    if (saving.current) return
    saving.current = true
    setError("")
    change.mutate()
  }
  function confirmDelete(show: boolean) {
    setError("")
    setDeleting(show)
  }
  return <Dialog open onOpenChange={open => { if (!open && !saving.current) close() }}>
    <DialogContent className={dialogStyle + " max-h-[90dvh] max-w-md grid-cols-1 overscroll-contain [overflow-wrap:anywhere]"}>
      <div className="space-y-2">
        <DialogTitle className="flex items-center gap-2.5 pr-8 text-xl">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl" style={categoryStyle("competition")}>
            <Flag aria-hidden className="size-5" />
          </span>
          {deleting ? "Delete " + event?.name + "?" : event ? "Edit event" : "Add event"}
        </DialogTitle>
        <DialogDescription>{deleting ? "Your plans and workouts won't change." :
          "Only you can see this event. It won’t count as a workout."}</DialogDescription>
      </div>
      <form className="min-w-0 space-y-3" onSubmit={submit} noValidate>
        {!deleting && <fieldset className="min-w-0 space-y-3" disabled={change.isPending}>
          <label className={label}>Event name
            <Input required className={field} maxLength={100} placeholder="Austin Marathon" value={name} onChange={e => setName(e.target.value)} />
          </label>
          <label className={label}>Date
            <Input type="date" required className={field} min={event && event.date < today ? undefined : today}
              value={date} onChange={e => setDate(e.target.value)} />
          </label>
          <label className={label}>Activity
            <select className={selectStyle + " w-full min-w-0 text-base font-normal"} value={sport ?? ""} onChange={e => setSport(e.target.value as WorkoutType || null)}>
              <option value="">Multi-sport or other</option>
              {workoutTypes.map(s => <option key={s} value={s}>{sportNames[s]}</option>)}
            </select>
          </label>
          {event?.result && sport && event.result.sport !== sport &&
            <p className="text-xs text-muted-foreground">Changing this activity will unlink the race result. Your workout will stay in history.</p>}
          {fields.distance && <>
            {choices.length > 0 && <label className={label}>Distance
              <select className={selectStyle + " w-full min-w-0 text-base font-normal"} value={distance.choice}
                onChange={e => updateDistance({ choice: e.target.value })}>
                <option value="">Not set</option>
                {choices.map(p => <option key={p.meters} value={p.meters}>{p.label}</option>)}
                <option value="custom">Custom</option>
              </select>
            </label>}
            {distance.choice === "custom" && <CustomDistance distance={distance.distance} unit={distance.unit} units={eventDistanceUnits}
              onChange={(value, unit) => updateDistance({ distance: value, unit })} />}
          </>}
          {fields.time && <ClockFields title="Goal time" clock={clock} onChange={setClock} pace={pace} />}
          <label className={label}>Goal
            <Input className={field} placeholder="Finish strong" maxLength={100} value={goal} onChange={e => setGoal(e.target.value)} />
          </label>
          <button type="button" aria-expanded={details} onClick={() => setDetails(!details)}
            className="flex min-h-11 w-full items-center justify-between border-t text-sm font-semibold">
            More details <ChevronDown className={details ? "size-4 rotate-180" : "size-4"} aria-hidden />
          </button>
          {details && <div className="grid min-w-0 gap-3 min-[370px]:grid-cols-[8.5rem_minmax(0,1fr)]">
            <label className={label}>Start time
              <Input type="time" className={field} value={time} onChange={e => setTime(e.target.value)} />
            </label>
            <label className={label}>Location
              <Input className={field} maxLength={150} value={location} onChange={e => setLocation(e.target.value)} />
            </label>
            <label className={label + " min-[370px]:col-span-2"}>Notes
              <Textarea className="min-h-20 text-base font-normal" maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} />
            </label>
          </div>}
        </fieldset>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {event && !deleting && <Button type="button" variant="ghost" className="mr-auto h-11 px-1 text-destructive" disabled={change.isPending}
            onClick={() => confirmDelete(true)}>Delete event</Button>}
          <Button type="button" variant="outline" className="h-11 px-3" disabled={change.isPending}
            onClick={deleting ? () => confirmDelete(false) : close}>Cancel</Button>
          <Button type="submit" variant={deleting ? "destructive" : "default"} className="h-11 px-3" disabled={change.isPending}>
            {deleting ? change.isPending ? "Deleting…" : "Delete event" : change.isPending ? "Saving…" : "Save event"}
          </Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
}
