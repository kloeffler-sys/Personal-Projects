import { Clock, MapPin, Pencil } from "lucide-react"
import { Link } from "wouter"
import type { RaceEvent } from "@workspace/api-client-react"
import { sportNames } from "@workspace/planning"
import { EventGoal } from "@/components/event-goal"
import { RaceComparison } from "@/components/race-result"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { EventFlag, UpcomingRaceList } from "@/components/upcoming-races"
import { matchesScheduledRace, type UpcomingRace } from "@/lib/upcoming-races"
import { eventDate, eventDayLabel, eventPlanUrl, planEndLabel } from "@/lib/events"
import type { TodaySession } from "@/lib/today"
import { activityHref } from "@/workout/history"
import type { TrainingPlan } from "@/lib/plans"

export function UpcomingEvents({ events, today, open }: {
  events: UpcomingRace[]; today: string; open: (date: string) => void
}) {
  if (!events.length) return <p className="text-sm text-muted-foreground">Racing something? Add it here and count down to it.</p>
  return <Card className="px-3 sm:px-4">
    <div className="flex min-h-11 items-center justify-between">
      <h2 className="text-sm font-semibold">Upcoming events</h2>
    </div>
    <UpcomingRaceList events={events} today={today} open={open} />
  </Card>
}

type Candidate = { kind: string; id: number; title: string }

function RaceActions({ event, planned, workouts }: { event: RaceEvent; planned: TodaySession[]; workouts: Candidate[] }) {
  const matches = planned.filter(s => matchesScheduledRace(event, s) && !s.ended && s.status === "planned")
  const matchingTimes = matches.filter(s => s.time === event.startTime)
  const session = matches.length === 1 ? matches[0] : matchingTimes.length === 1 ? matchingTimes[0] : undefined
  const query = new URLSearchParams({ type: session?.sport ?? event.sport ?? "sports", eventId: String(event.id) })
  if (session) {
    query.set("planId", String(session.planId))
    query.set("sessionId", session.id)
  }
  return <div className="space-y-1 border-t pt-2">
    <Button asChild variant="outline" className="h-11 w-full">
      <Link href={"/activities/new?" + query}>{session ? "Log planned race" : "Log race"}</Link>
    </Button>
    {workouts.length > 0 && <details>
      <summary className="cursor-pointer py-3 text-center font-medium text-action-selected">Link existing workout</summary>
      <p className="text-xs text-muted-foreground">Choose a workout from this day to review and save as a race.</p>
      {workouts.map(w => <Link key={w.kind + w.id}
        href={"/activities/" + w.kind + "/" + w.id + "/edit?from=calendar&eventId=" + event.id}
        className="flex min-h-11 items-center border-b font-medium text-action-selected last:border-0 hover:underline">{w.title}</Link>)}
    </details>}
  </div>
}

export function CalendarEventDetails({ event, today, plan, planned, workouts, edit }: {
  event: RaceEvent; today: string; plan?: TrainingPlan; edit: () => void
  planned: TodaySession[]; workouts: Candidate[]
}) {
  const { result } = event
  const remaining = !result && eventDayLabel(event.date, today)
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
    {result ? <RaceComparison event={event} result={result} /> : <EventGoal event={event} showPace />}
    {!result && event.date >= today && !event.distanceMeters && !event.goalTimeSeconds && !event.goal &&
      <button type="button" className="min-h-11 text-sm font-medium text-action-selected hover:underline" onClick={edit}>Add a goal</button>}
    {(event.startTime || event.location) && <div className="space-y-1 text-muted-foreground">
      {event.startTime && <p className="flex items-center gap-1.5">
        <Clock className="size-3.5 shrink-0" aria-hidden /><time className="font-mono">{event.startTime}</time>
      </p>}
      {event.location && <p className="flex items-start gap-1.5">
        <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />{event.location}
      </p>}
    </div>}
    {event.notes && <p className="whitespace-pre-wrap">{event.notes}</p>}
    {result ? <div className="border-t pt-1">
      {result.date !== event.date && <p className="text-xs text-muted-foreground">Logged {eventDate(result.date)}</p>}
      <div className="flex flex-wrap items-center justify-between gap-x-2 font-medium text-action-selected">
        <Link className="inline-flex min-h-11 items-center hover:underline" href={activityHref(result.kind, result.id)}>View workout</Link>
        <Link className="inline-flex min-h-11 items-center hover:underline"
          href={"/activities/" + result.kind + "/" + result.id + "/edit?from=calendar"}>Edit result</Link>
      </div>
    </div> : event.date <= today ? <RaceActions event={event} planned={planned} workouts={workouts} /> : <div className="border-t pt-2">
      {plan ? <Link className="inline-flex min-h-11 items-center font-medium text-action-selected hover:underline"
        href={"/progress?tab=plans&plan=" + plan.id}>{planEndLabel(plan, event.date)}</Link> :
        <Button asChild variant="outline" className="h-11 w-full px-1">
          <Link href={eventPlanUrl(event)}>Create a plan</Link>
        </Button>}
    </div>}
  </article>
}
