import { useState, type ReactNode } from "react"
import { countdown } from "@workspace/planning"
import { ChevronDown, ChevronRight, Flag } from "lucide-react"
import { Link } from "wouter"
import { EventGoal } from "@/components/event-goal"
import { categoryColor } from "@/lib/calendar-categories"
import { eventDate } from "@/lib/events"
import type { UpcomingRace } from "@/lib/upcoming-races"

export function EventFlag() {
  return <Flag className="size-4 shrink-0" style={{ color: categoryColor("competition") }} fill="currentColor" aria-hidden />
}

export function RaceSummary({ race }: { race: UpcomingRace }) {
  return <>
    <time className="block text-xs text-muted-foreground sm:text-sm" dateTime={race.date + (race.startTime ? "T" + race.startTime : "")}>
      {eventDate(race.date)}{race.startTime && <span className="font-mono"> · {race.startTime}</span>}
    </time>
    {race.planName && <span className="block text-xs font-medium text-muted-foreground">Scheduled · {race.planName}</span>}
    {race.event && <EventGoal event={race.event} />}
  </>
}

function RaceRow({ race, today, open }: { race: UpcomingRace; today: string; open?: (date: string) => void }) {
  const className = "flex min-h-11 w-full items-center gap-2 rounded-md py-2 text-left hover:bg-muted/50 sm:gap-3"
  const content = <>
    <EventFlag />
    <span className="min-w-0 flex-1 space-y-1 text-sm [overflow-wrap:anywhere]">
      <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <span className="font-semibold">{race.name}</span>
        <span className="font-mono text-xs font-medium tabular-nums sm:text-sm">{countdown(race.date, today)}</span>
      </span>
      <RaceSummary race={race} />
    </span>
    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
  </>
  return open
    ? <button type="button" onClick={() => open(race.date)} className={className}>{content}</button>
    : <Link href={"/calendar?date=" + race.date} className={className + " px-4 sm:px-5"}>{content}</Link>
}

export function UpcomingRaceList({ events, today, open, featured }: {
  events: UpcomingRace[]; today: string; open?: (date: string) => void; featured?: ReactNode
}) {
  const [all, setAll] = useState(false)
  const more = events.length - 1
  return <>
    <ul id="upcoming-events" className={featured ? "divide-y" : "divide-y border-t"}>
      {(all ? events : events.slice(0, 1)).map((race, index) => (
        <li key={race.key}>
          {featured && index === 0 ? featured : <RaceRow race={race} today={today} open={open} />}
        </li>
      ))}
    </ul>
    {more > 0 && <button type="button"
      className="flex min-h-11 w-full items-center justify-center gap-1.5 border-t text-sm font-medium text-action-selected hover:underline"
      aria-controls="upcoming-events" aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? "Show less" : more + (more === 1 ? " more event" : " more events")}
      <ChevronDown aria-hidden className={all ? "size-4 rotate-180" : "size-4"} />
    </button>}
  </>
}
