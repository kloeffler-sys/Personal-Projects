import { useMutation, useQueryClient } from "@tanstack/react-query"
import { getListEventsQueryKey, updateEvent, type RaceEvent } from "@workspace/api-client-react"
import { countdown } from "@workspace/planning"
import { ChevronRight, Flag } from "lucide-react"
import { Link } from "wouter"
import { EventGoal } from "@/components/event-goal"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { categoryStyle } from "@/lib/calendar-categories"
import { eventDate, eventPlanUrl } from "@/lib/events"

export function NextEvent({ events, today, offer }: {
  events: RaceEvent[]; today: string; offer?: RaceEvent
}) {
  const client = useQueryClient()
  const dismiss = useMutation({
    networkMode: "always",
    mutationFn: (id: number) => updateEvent(id, { planPromptHidden: true }, { today }),
    onSuccess: async saved => {
      await client.cancelQueries({ queryKey: getListEventsQueryKey() })
      client.setQueryData<RaceEvent[]>(getListEventsQueryKey({ today }), rows =>
        rows?.map(row => row.id === saved.id ? saved : row))
      void client.invalidateQueries({ queryKey: getListEventsQueryKey() })
    },
  })
  const [next, ...others] = events
  if (!next) return null
  return <Card aria-label="Next event" className="min-w-0 overflow-hidden [overflow-wrap:anywhere]">
    <Link href={"/calendar?date=" + next.date}
      className="group block space-y-3 p-4 hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-inset sm:px-5">
      <span className="flex items-center gap-2 text-sm font-semibold">
        <span className="grid size-8 place-items-center rounded-lg" style={categoryStyle("competition")}>
          <Flag className="size-4" aria-hidden fill="currentColor" />
        </span>
        Next event
        <ChevronRight className="ml-auto size-4 text-muted-foreground group-hover:text-foreground" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <span className="min-w-0 basis-full sm:flex-1">
          <span className="block text-lg font-bold leading-tight tracking-tight">{next.name}</span>
          <time dateTime={next.date} className="mt-1 block text-sm text-muted-foreground">{eventDate(next.date)}</time>
          <EventGoal event={next} />
        </span>
        <span className="font-mono text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{countdown(next.date, today)}</span>
      </span>
    </Link>
    {others.length > 0 && <Link href="/calendar"
      className="mx-4 -mt-3 mb-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-action-selected hover:underline sm:mx-5">
      {others.length} more {others.length === 1 ? "event" : "events"} <ChevronRight aria-hidden className="size-4" />
    </Link>}
    {offer && !dismiss.isPending && <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm sm:px-5">
      <p>You don't have a plan for {offer.id === next.id ? "this" : offer.name} yet.</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild className="h-11 rounded-lg"><Link href={eventPlanUrl(offer)}>Create a plan</Link></Button>
        <Button className="h-11" variant="ghost" onClick={() => dismiss.mutate(offer.id)}>Not now</Button>
      </div>
      {dismiss.isError && dismiss.variables === offer.id &&
        <p role="alert" className="w-full text-destructive">Couldn’t save that choice. Try again.</p>}
    </div>}
  </Card>
}
