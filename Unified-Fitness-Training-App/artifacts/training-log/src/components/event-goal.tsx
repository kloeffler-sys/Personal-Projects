import type { RaceEvent } from "@workspace/api-client-react"
import { eventGoal } from "@/lib/event-goal"

export function EventGoal({ event, showPace }: { event: RaceEvent; showPace?: boolean }) {
  const { summary, goal, pace } = eventGoal(event)
  if (!summary && !goal) return null
  return <span className="block min-w-0 whitespace-normal text-sm [overflow-wrap:anywhere]">
    {summary && <span className="block font-medium tabular-nums">{summary}</span>}
    {goal && <span className="block font-normal">{goal}</span>}
    {showPace && pace && <span className="block text-xs font-medium tabular-nums text-action-selected">Target pace {pace}</span>}
  </span>
}
