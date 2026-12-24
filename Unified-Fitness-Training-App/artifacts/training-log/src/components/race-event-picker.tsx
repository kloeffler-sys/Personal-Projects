import { Flag } from "lucide-react"
import type { WorkoutType } from "@workspace/planning"
import { useToday } from "@/hooks/use-today"
import { eventDate, useEvents } from "@/lib/events"
import { raceChoices } from "@/lib/race-result"
import { selectStyle } from "@/workout/shared"
import { RaceComparison } from "./race-result"

export { raceEventError } from "@/lib/race-result"

type Props = {
  sport: WorkoutType
  date: string
  originalId?: number | null
  eventId: number | null
  onChange: (eventId: number | null) => void
  disabled?: boolean
  durationSeconds?: number | null
  distanceMiles?: number | null
}

export function RaceEventPicker({ sport, date, eventId, originalId, onChange, disabled, durationSeconds, distanceMiles }: Props) {
  const query = useEvents(useToday())
  const choices = raceChoices(query.data ?? [], sport, date, originalId)
  const selected = choices.find(e => e.id === eventId)
  const unavailable = !!eventId && !selected && query.isSuccess
  return <div className="min-w-0 space-y-2 rounded-xl border bg-muted/20 p-3 text-sm">
    <label className="grid min-w-0 gap-2">
      <span className="flex items-center gap-2 font-medium">
        <Flag className="size-4 text-action-selected" aria-hidden />Link calendar event
        <span className="text-xs font-normal text-muted-foreground">Optional</span>
      </span>
      <select aria-label="Link calendar event" value={eventId ?? ""} disabled={disabled || (!choices.length && !eventId)}
        className={selectStyle + " w-full min-w-0 truncate text-base disabled:text-muted-foreground"}
        onChange={e => onChange(Number(e.target.value) || null)}>
        <option value="">{query.isPending ? "Loading events…" : "No event linked"}</option>
        {eventId && !selected && <option value={eventId} disabled>{unavailable ? "Event unavailable" : "Selected event"}</option>}
        {choices.map(e => <option key={e.id} value={e.id}>
          {e.name}{e.date !== date && " · " + eventDate(e.date)}{e.startTime && " · " + e.startTime}
        </option>)}
      </select>
    </label>
    {query.isError && <p role="alert">Couldn't load calendar events. <button type="button"
      className="font-semibold text-action-selected underline" onClick={() => query.refetch()}>Try again</button></p>}
    {unavailable ? <p role="alert">Choose another event or select No event linked before saving.</p>
      : !choices.length && query.isSuccess && <p className="text-xs text-muted-foreground">No unlinked events for this activity. You can link a race later by editing this workout.</p>}
    {selected && <div className="space-y-1.5 [overflow-wrap:anywhere]">
      {selected.name.length > 20 && <p className="font-semibold">{selected.name}</p>}
      {date !== selected.date && <p className="text-xs text-muted-foreground">Event date differs from the workout · {eventDate(selected.date)}</p>}
      <RaceComparison event={selected} preview result={{ durationSeconds: durationSeconds ?? null, distanceMiles: distanceMiles ?? null }} />
    </div>}
    {originalId && !eventId && <p className="text-xs text-muted-foreground">Saving will unlink the previous result. The event stays on your calendar.</p>}
  </div>
}
