import type { TrainingActivity } from "@workspace/api-client-react"
import { bestTrack, trackChartValue, trackEvents, type TrackKey, type TrackResult } from "@workspace/planning"

type Session = Pick<TrainingActivity, "id" | "date" | "activityType" | "results">
type Range = { dateFrom: string; dateTo: string }

export function trackProgress(sessions: Session[], range: Range, selection?: TrackKey) {
  const days = new Map<string, TrackResult[]>()
  let latest: Session | undefined
  for (const session of sessions) {
    const { date, results } = session
    if (session.activityType !== "track" || date < range.dateFrom || date > range.dateTo || !results?.length) continue
    if (!latest || date > latest.date || (date === latest.date && session.id > latest.id)) latest = session
    if (!days.has(date)) days.set(date, [])
    days.get(date)!.push(...results)
  }
  if (!latest) return null

  // A second session on the same day can improve on the first.
  const byEvent = new Map<TrackKey, (TrackResult & { date: string; amount: number })[]>()
  for (const date of [...days.keys()].sort()) {
    for (const best of bestTrack(days.get(date)!)) {
      if (!byEvent.has(best.event)) byEvent.set(best.event, [])
      byEvent.get(best.event)!.push({ ...best, date, amount: trackChartValue(best.event, best.value) })
    }
  }
  const events = trackEvents.filter(event => byEvent.has(event.key))
  const key = selection && byEvent.has(selection) ? selection : latest.results.at(-1)!.event
  return { events, event: events.find(event => event.key === key)!, points: byEvent.get(key)! }
}
