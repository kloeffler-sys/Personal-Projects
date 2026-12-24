import type { RaceEvent } from "@workspace/api-client-react"
import { planSessionCounts, type PlanSession } from "@workspace/planning"
import { planView } from "./plan-views.ts"
import type { TrainingPlan } from "./plans.ts"

export type UpcomingRace = {
  key: string
  name: string
  date: string
  startTime: string | null
  event?: RaceEvent
  planName?: string
}

const raceName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase()

// Adding a private event to a plan copies its name, day and sport, never its ID.
export function matchesScheduledRace(event: RaceEvent, session: PlanSession) {
  return !!session.competition && event.date === session.date &&
    (!event.sport || event.sport === session.sport) && raceName(event.name) === raceName(session.title)
}

export function upcomingRaces(events: readonly RaceEvent[], plans: readonly TrainingPlan[], from: string) {
  const calendar: (UpcomingRace & { event: RaceEvent })[] = events.filter(event => event.date >= from).map(event => ({
    key: "event-" + event.id, name: event.name, date: event.date, startTime: event.startTime, event,
  }))
  const scheduled: UpcomingRace[] = []
  for (const plan of plans) {
    if (planView(plan, from) === "past") continue
    for (const session of plan.programming.sessions) {
      if (!session.competition || session.date < from || session.status !== "planned" || !planSessionCounts(plan, session)) continue
      const matches = calendar.filter(row => matchesScheduledRace(row.event, session))
      const copy = matches.find(row => row.startTime === (session.time ?? null)) ?? matches[0]
      if (copy) {
        copy.planName = plan.name
        copy.startTime ??= session.time ?? null
      } else {
        scheduled.push({
          key: "session-" + plan.id + "-" + session.id, name: session.title, date: session.date,
          startTime: session.time ?? null, planName: plan.name,
        })
      }
    }
  }

  // Filter after matching so a logged race cannot resurface via its schedule.
  return [...calendar.filter(row => !row.event.result), ...scheduled].sort((a, b) =>
    a.date.localeCompare(b.date) || (a.startTime ?? "24:00").localeCompare(b.startTime ?? "24:00"))
}
