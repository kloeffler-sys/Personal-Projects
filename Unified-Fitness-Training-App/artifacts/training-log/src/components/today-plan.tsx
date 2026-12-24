import { useState } from "react"
import { ArrowRight, CalendarPlus, ChevronRight, Flag, Moon, X } from "lucide-react"
import { Link } from "wouter"
import type { RaceEvent } from "@workspace/api-client-react"
import { EventGoal } from "@/components/event-goal"
import { RaceComparison } from "@/components/race-result"
import { categoryStyle } from "@/lib/calendar-categories"
import { startOfPlan } from "@workspace/planning"
import { ScheduledWorkoutCard } from "@/components/scheduled-workout"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import type { TodaysPlan } from "@/lib/today"
import type { TrainingPlan } from "@/lib/plans"
import { planDay } from "@/lib/plan-views"
import { trainingDate } from "@/lib/training"

const hideNoPlan = "uft.dashboard.hideNoPlan"
const linkStyle = "inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline"

type Props = {
  day: string
  events: RaceEvent[]
  plan: TodaysPlan
  upcoming?: TrainingPlan
  loading: boolean
  failed: boolean
  retry: () => void
  showPlanNames: boolean
}

export function TodayPlan({ day, events, plan, upcoming, loading, failed, retry, showPlanNames }: Props) {
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(hideNoPlan) === "true" } catch { return false }
  })
  function dismiss() {
    setHidden(true)
    try { localStorage.setItem(hideNoPlan, "true") } catch { /* Keep it hidden for this visit. */ }
  }

  if (!events.length && !loading && !failed && plan.kind === "none" && hidden && !upcoming) return null
  const sessions = plan.kind === "sessions" ? plan.sessions : []
  const date = trainingDate(day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
  return <section aria-labelledby="today-heading" className="space-y-2.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="today-heading" className="text-lg font-semibold tracking-tight">
        Today <span className="text-sm font-medium text-muted-foreground">· <time dateTime={day}>{date}</time></span>
      </h2>
      {!failed && sessions.length > 1 && <span className="text-xs font-medium tabular-nums text-muted-foreground">
        {sessions.filter(session => session.status === "completed").length} of {sessions.length} done
      </span>}
    </div>
    {events.map(event => <Link key={event.id} href={"/calendar?date=" + day}
      className="flex min-h-11 items-center gap-3 rounded-xl border bg-card p-4 text-sm hover:bg-muted/30">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg" style={categoryStyle("competition")}>
        <Flag aria-hidden className="size-4" fill="currentColor" />
      </span>
      <span className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
        <span className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-base font-semibold">{event.name}</span>
          {event.startTime && <time className="font-mono font-medium">{event.startTime}</time>}
        </span>
        {event.result ? <RaceComparison event={event} result={event.result} /> : <EventGoal event={event} />}
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Link>)}
    {loading ? <Skeleton className="h-52 sm:h-36" /> : failed ? (
      <Card className="flex items-center justify-between gap-2 px-4 py-3 text-sm" role="alert">
        Couldn't load today's plan
        <Button variant="outline" onClick={retry}>Retry</Button>
      </Card>
    ) : plan.kind === "sessions" ? (
      sessions.map(session => <ScheduledWorkoutCard key={session.planId + "-" + session.id}
        planId={session.planId} session={session} creatorName={session.creatorName} ended={session.ended}
        planName={showPlanNames || session.creatorName || session.ended ? session.planName : undefined} today />)
    ) : events.length ? null : plan.kind === "waiting" ? (
      <Card className="px-4 py-3 font-medium [overflow-wrap:anywhere]">
        Nothing from {plan.creators.join(", ")} yet for today
      </Card>
    ) : plan.kind === "rest" ? (
      <Card className="flex flex-wrap items-center justify-between gap-x-4 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Moon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="font-semibold">Rest day</p>
            <p className="break-words text-sm text-muted-foreground">Nothing scheduled in {plan.plans.map(p => p.name).join(", ")} today.</p>
          </div>
        </div>
        <Link className={linkStyle} href="/activities/new">Log something anyway <ArrowRight className="size-3.5" /></Link>
      </Card>
    ) : plan.kind === "unscheduled" ? (
      <Card className="flex flex-wrap items-center justify-between gap-x-4 px-4 py-3">
        <p className="font-semibold">Today isn't scheduled yet</p>
        {plan.plans.map(p => <Link key={p.id} className={linkStyle} href={"/progress?tab=plans&edit=" + p.id}>
          <CalendarPlus className="size-4 shrink-0" /><span className="min-w-0 break-words">Schedule {p.name}</span>
        </Link>)}
      </Card>
    ) : !upcoming && (
      <Card className="flex items-center gap-2 py-1 pl-4 pr-1 text-sm">
        <p className="mr-auto text-muted-foreground">No active plan</p>
        <Link className={linkStyle} href="/progress?tab=plans">View plans <ArrowRight className="size-3.5" /></Link>
        <Button variant="ghost" size="icon" aria-label="Dismiss no active plan" onClick={dismiss}><X className="size-4" /></Button>
      </Card>
    )}
    {!loading && !failed && upcoming && (
      <Card className="px-4 py-1">
        <Link className={linkStyle + " w-full justify-between"} href={"/progress?tab=plans&view=upcoming&plan=" + upcoming.id}>
          <span className="min-w-0 break-words">{upcoming.name} starts {planDay(startOfPlan(upcoming), true)}</span>
          <ArrowRight className="size-4 shrink-0" aria-hidden />
        </Link>
      </Card>
    )}
  </section>
}
