import type { QueryClient } from "@tanstack/react-query"
import { getListEventsQueryKey, listPerformances, type RaceEvent } from "@workspace/api-client-react"
import type { GoalMatch, Performance, TrackResult } from "@workspace/planning"
import { Link } from "wouter"
import { toast } from "@/hooks/use-toast"
import { goalsQuery, goalTitle } from "./goals"
import { improvedEvents } from "./pr-display"
import { localDateInput } from "./training"

export type SavedEntry = Pick<GoalMatch,"source" | "sourceId">
type Confirmation = { title: string; description?: string; variant?: "notice" | "default"; duration: number }

async function reachedTitle(client: QueryClient, saved: SavedEntry[]) {
  const goals = await client.fetchQuery({ ...goalsQuery(), staleTime: 0, retry: false })
  const hits = goals.filter(({reached}) => reached &&
    saved.some(row => row.source === reached.source && row.sourceId === reached.sourceId))
  if (hits.length) return hits.length === 1 ? "Goal reached: " + goalTitle(hits[0]) : hits.length + " goals reached"
  return undefined
}

const view = <Link className="underline" href="/prs">View PRs &amp; Goals</Link>

// A failed check must never turn a committed save into a failed workout.
export function checkReached(client: QueryClient, ...saved: SavedEntry[]) {
  if (!saved.length) return
  void reachedTitle(client,saved).then(title => {
    if (title) toast({ title, description: view, duration: 6000 })
  }).catch(() => {})
}

export function confirmWorkout(client: QueryClient, entry: SavedEntry, saved: { date?: string; results?: TrackResult[]; eventId?: number | null },
  fallback: Confirmation) {
  const today = localDateInput()
  const results = saved.results
  if (!results?.length || (saved.date && saved.date > today)) {
    const race = saved.eventId && client.getQueryData<RaceEvent[]>(getListEventsQueryKey({ today }))?.find(e => e.id === saved.eventId)
    if (race && fallback.variant !== "notice") {
      toast({ ...fallback, duration: 4500, description:
        <Link className="underline" href={"/calendar?date=" + race.date}>View race result on calendar</Link> })
    } else toast(fallback)
    checkReached(client,entry)
    return
  }
  // The results editor has already loaded this snapshot. If saved very early,
  // exclude this session explicitly when loading a comparison after the fact.
  const cached = client.getQueryData<Performance[]>(["performances",today])
  const before = cached ? Promise.resolve(cached) : listPerformances({today}).then(rows =>
    rows.filter(row => row.source !== entry.source || row.sourceId !== entry.sourceId))
  void Promise.all([reachedTitle(client,[entry]).catch(() => undefined), before.catch(() => [])]).then(([goal,history]) => {
    const improved = improvedEvents(results,history,today)
    if (!goal && !improved.length) { toast(fallback); return }
    const best = improved.length ? "New best: " + improved.join(" · ") : undefined
    toast({ title: goal ?? best, variant: fallback.variant, duration: Math.max(fallback.duration,6500),
      description: <span className="grid gap-1">
        {goal && best && <span>{best}</span>}
        {fallback.variant === "notice" && <span>{fallback.description}</span>}
        {view}
      </span> })
  }).catch(() => toast(fallback))
}
