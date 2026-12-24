import type { QueryClient } from "@tanstack/react-query"
import type { GoalMatch } from "@workspace/planning"
import { Link } from "wouter"
import { toast } from "@/hooks/use-toast"
import { goalsQuery, goalTitle } from "./goals"
export type SavedEntry = Pick<GoalMatch,"source" | "sourceId">

// A failed check must never turn a committed save into a failed workout.
export function checkReached(client: QueryClient, ...saved: SavedEntry[]) {
  if (!saved.length) return
  void client.fetchQuery({ ...goalsQuery(), staleTime: 0, retry: false }).then(goals => {
    const hits = goals.filter(({reached}) => reached &&
      saved.some(row => row.source === reached.source && row.sourceId === reached.sourceId))
    if (!hits.length) return
    toast({ title: hits.length === 1 ? "Goal reached: " + goalTitle(hits[0]) : hits.length + " goals reached",
      description: <Link className="underline" href="/prs">View PRs &amp; Goals</Link>, duration: 6000 })
  }).catch(() => {})
}
