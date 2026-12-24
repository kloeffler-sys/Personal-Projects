import type { RaceEvent } from "@workspace/api-client-react"
import { ChevronRight, Flag } from "lucide-react"
import { Link } from "wouter"
import { useToday } from "@/hooks/use-today"
import { eventDate, useEvents } from "@/lib/events"
import { raceComparison, type RaceTime } from "@/lib/race-result"
import { EventGoal } from "./event-goal"

export function RaceComparison({ event, result, preview = false }: {
  event: RaceEvent; result: RaceTime; preview?: boolean
}) {
  const { finish, difference, distance, pace } = raceComparison(event, result)
  return <span className="block min-w-0 space-y-1.5 text-sm [overflow-wrap:anywhere]">
    <EventGoal event={event} showPace />
    {(!preview || finish) && <span className="block space-y-1 border-t pt-2">
      <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="font-semibold tabular-nums">{finish ? "Finish " + finish : "Workout linked"}</span>
        {difference && <span className="rounded-md bg-primary/10 px-2 py-1 text-xs font-semibold tabular-nums text-action-selected">{difference}</span>}
      </span>
      {distance && <span className="block text-xs tabular-nums text-muted-foreground">
        Logged {[distance, pace].filter(Boolean).join(" · ")}
      </span>}
    </span>}
  </span>
}

export function LinkedRace({ eventId }: { eventId: number }) {
  const events = useEvents(useToday())
  const event = events.data?.find(e => e.id === eventId)
  if (events.isError) return <button type="button" className="text-sm text-action-selected hover:underline"
    onClick={() => events.refetch()}>Couldn't load the race result. Try again.</button>
  if (!event?.result) return null
  return <Link href={"/calendar?date=" + event.date}
    className="block min-w-0 space-y-2 rounded-xl border bg-card p-3 text-sm hover:border-primary/60 sm:p-4">
    <span className="flex items-center gap-2">
      <Flag className="size-4 shrink-0 text-action-selected" aria-hidden />
      <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{event.name}</span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </span>
    {event.date !== event.result.date && <span className="block text-xs text-muted-foreground">{eventDate(event.date)}</span>}
    <RaceComparison event={event} result={event.result} />
  </Link>
}
