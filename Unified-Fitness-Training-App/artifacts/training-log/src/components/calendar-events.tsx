import { useState } from "react"
import { ChevronRight, Clock, Flag, MapPin, Pencil } from "lucide-react"
import { Link } from "wouter"
import type { RaceEvent } from "@workspace/api-client-react"
import { countdown, sportNames } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { categoryColor } from "@/lib/calendar-categories"
import { eventDate, eventDayLabel, eventPlanUrl, planEndLabel } from "@/lib/events"
import type { TrainingPlan } from "@/lib/plans"

function EventFlag() {
  return <Flag className="size-4 shrink-0" style={{ color: categoryColor("competition") }} fill="currentColor" aria-hidden />
}

export function UpcomingEvents({ events, today, open }: {
  events: RaceEvent[]; today: string; open: (date: string) => void
}) {
  const [all, setAll] = useState(false)
  const upcoming = events.filter(event => event.date >= today)
  if (!upcoming.length) return <p className="text-sm text-muted-foreground">Racing something? Add it here and count down to it.</p>
  return <Card className="px-3 sm:px-4">
    <div className="flex min-h-11 items-center justify-between">
      <h2 className="text-sm font-semibold">Upcoming events</h2>
      {upcoming.length > 3 && <button type="button" className="min-h-11 text-sm font-medium text-action-selected hover:underline"
        aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show less" : "Show all"}</button>}
    </div>
    <ul className="divide-y border-t">
      {(all ? upcoming : upcoming.slice(0, 3)).map(event => (
        <li key={event.id}>
          <button type="button" onClick={() => open(event.date)}
            className="flex min-h-11 w-full items-center gap-2 rounded-md py-2 text-left hover:bg-muted/50 sm:gap-3">
            <EventFlag />
            <span className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
              <span className="block min-w-0 flex-1 truncate text-sm font-semibold" title={event.name}>{event.name}</span>
              <time className="block text-xs text-muted-foreground sm:text-sm" dateTime={event.date}>{eventDate(event.date)}</time>
            </span>
            <span className="shrink-0 font-mono text-xs font-medium tabular-nums sm:w-32 sm:text-right sm:text-sm">{countdown(event.date, today)}</span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  </Card>
}

export function CalendarEventDetails({ event, today, plan, edit }: {
  event: RaceEvent; today: string; plan?: TrainingPlan; edit: () => void
}) {
  const remaining = eventDayLabel(event.date, today)
  return <article className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm [overflow-wrap:anywhere]">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <EventFlag />{event.sport ? sportNames[event.sport] : "Multi-sport or other"}
        </div>
        <h4 className="mt-1.5 text-base font-semibold leading-tight">{event.name}</h4>
      </div>
      <Button variant="ghost" className="-mr-2 -mt-2 h-11 shrink-0 gap-1 px-2 text-action-selected" onClick={edit}>
        <Pencil className="size-3.5" aria-hidden />Edit
      </Button>
    </div>
    {remaining && <p className="font-mono text-sm font-medium tabular-nums">{remaining}</p>}
    {(event.startTime || event.location) && <div className="space-y-1 text-muted-foreground">
      {event.startTime && <p className="flex items-center gap-1.5">
        <Clock className="size-3.5 shrink-0" aria-hidden /><time className="font-mono">{event.startTime}</time>
      </p>}
      {event.location && <p className="flex items-start gap-1.5">
        <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />{event.location}
      </p>}
    </div>}
    {event.notes && <p className="whitespace-pre-wrap">{event.notes}</p>}
    {event.date > today && <div className="border-t pt-2">
      {plan ? <Link className="inline-flex min-h-11 items-center font-medium text-action-selected hover:underline"
        href={"/progress?tab=plans&plan=" + plan.id}>{planEndLabel(plan, event.date)}</Link> :
        <Button asChild variant="outline" className="h-11 w-full px-1">
          <Link href={eventPlanUrl(event)}>Create a plan</Link>
        </Button>}
    </div>}
  </article>
}
