import { useState } from "react"
import { CalendarDays, ChevronDown, Gauge, Pencil, Trophy } from "lucide-react"
import type { LiftPR } from "@workspace/api-client-react"
import { benchmarkLabel, exerciseKey, metricInfo, sportNames } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { formatValue, goalTitle, measureTitle, paceLabel, type Editor, type Goal } from "@/lib/goals"
import { goalDeadline, goalNumbers, sortedGoals } from "@/lib/pr-display"
import { shortDate } from "@/workout/history"
import { sports } from "@/workout/shared"

type Edit = (editor: Editor) => void

function bestLine(goal: Goal, gap: number | null) {
  if (!goal.best || gap == null) {
    const label = goal.sport === "track" || goal.metric === "time" ? benchmarkLabel(goal) : goal.metric === "weight" ? measureTitle(goal) + " set"
      : goal.activityDetail === "ruck" ? "ruck" : goal.activityDetail === "ski-erg" ? "SkiErg session"
      : goal.sport === "run" ? "run" : sportNames[goal.sport] + " session"
    return <span className="text-muted-foreground">No {label} logged yet</span>
  }
  const remaining = goal.sport !== "track" && metricInfo[goal.metric].unit === "sec" && gap < 60
    ? Number(gap.toFixed(2)) + (gap === 1 ? " second" : " seconds")
    : formatValue(goal, gap, goal.targetValue)
  return <>
    Best <span className="font-medium">{formatValue(goal, goal.best.value, goal.targetValue)}</span>
    {goal.best.timing && <span> · {goal.best.timing === "hand" ? "Hand timed" : "Gates"}</span> }
    <span className="text-muted-foreground"> · </span>
    <span className="font-semibold text-action-selected">{remaining} to go</span>
  </>
}

function OpenGoal({ goal, today, estimates, edit }: {
  goal: Goal; today: string; estimates: Map<string, number>; edit: Edit
}) {
  const Icon = sports[goal.sport].icon
  const title = goalTitle(goal)
  const { gap, percent } = goalNumbers(goal)
  const pace = paceLabel(goal, goal.targetValue)
  const estimate = goal.metric === "weight" && goal.reps === 1 && goal.targetValue > 0
    ? estimates.get(exerciseKey(goal.exerciseName ?? "")) : null

  return <button type="button" data-testid={"goal-" + goal.id} aria-label={"Edit goal: " + title}
    onClick={() => edit({ kind: "goal", id: goal.id, measure: goal })}
    className="group min-w-0 rounded-2xl border bg-card p-3.5 text-left transition-colors hover:border-primary/60 focus-visible:ring-2 focus-visible:ring-primary sm:p-4">
    <span className="flex items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-action-selected">
        <Icon aria-hidden className="size-5" />
      </span>
      <span className="min-w-0 flex-1 space-y-0.5 [overflow-wrap:anywhere]">
        <span className="block text-base font-semibold leading-snug tracking-tight">{title}</span>
        <span className="block text-sm tabular-nums">{bestLine(goal, gap)}</span>
      </span>
      <Pencil aria-hidden className="mt-1 size-3.5 shrink-0 text-muted-foreground group-hover:text-action-selected" />
    </span>
    {percent != null && <span role="progressbar" aria-label={title} aria-valuenow={Math.round(percent)}
      className="mt-3 block h-1.5 overflow-hidden rounded-full bg-muted">
      <span className="block h-full rounded-full bg-primary" style={{ width: percent + "%" }} />
    </span>}
    {(pace || estimate || goal.targetDate) && <span className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums text-muted-foreground">
      {pace && <span className="inline-flex items-center gap-1.5">
        <Gauge aria-hidden className="size-3.5" /><span className="sr-only">Target pace </span>{pace}
      </span>}
      {!!estimate && <span>Est. 1RM {estimate} lb</span>}
      {goal.targetDate && <span className="inline-flex items-center gap-1.5">
        <CalendarDays aria-hidden className="size-3.5" />{goalDeadline(goal.targetDate, today)}
      </span>}
    </span>}
  </button>
}

export function GoalList({ goals, lifts, today, edit }: {
  goals: Goal[]; lifts: LiftPR[]; today: string; edit: Edit
}) {
  const [expanded, setExpanded] = useState(false)
  const { open, reached } = sortedGoals(goals)
  const estimates = new Map(lifts.map(row => [exerciseKey(row.exerciseName), row.best1RM.estimated]))
  if (!goals.length) return <p className="text-sm text-muted-foreground">Pick a time, a distance or a lift to work toward.</p>

  return <section className="space-y-3" aria-label="Goals">
    {open.length > 0 && <>
      <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        Open goals <span className="rounded-md bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">{open.length}</span>
      </h2>
      <div id="open-goals" className="grid gap-3 md:grid-cols-2">
        {(expanded ? open : open.slice(0, 4)).map(goal =>
          <OpenGoal key={goal.id} goal={goal} today={today} estimates={estimates} edit={edit} />)}
      </div>
      {open.length > 4 && <Button variant="ghost" className="h-11 w-full gap-1.5 text-action-selected"
        aria-expanded={expanded} aria-controls="open-goals" onClick={() => setExpanded(value => !value)}>
        {expanded ? "Show less" : "Show all"}
        <ChevronDown aria-hidden className={"size-4 " + (expanded ? "rotate-180" : "")} />
      </Button>}
    </>}
    {reached.length > 0 && <details className="group rounded-2xl border bg-card">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-semibold [&::-webkit-details-marker]:hidden">
        <Trophy aria-hidden className="size-4 text-earned-gold" />Reached
        <span className="text-sm tabular-nums text-muted-foreground">{reached.length}</span>
        <ChevronDown aria-hidden className="ml-auto size-4 text-muted-foreground group-open:rotate-180" />
      </summary>
      {reached.map(goal => <div key={goal.id} data-testid={"reached-" + goal.id}
        className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t p-4">
        <button type="button" className="flex min-h-11 min-w-0 flex-1 basis-60 items-center gap-3 text-left"
          aria-label={"Edit goal: " + goalTitle(goal)} onClick={() => edit({ kind: "goal", id: goal.id, measure: goal })}>
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-earned-gold/10 text-earned-gold">
            <Trophy aria-hidden className="size-5" />
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <span className="block font-semibold text-earned-gold">{goalTitle(goal)}</span>
            <span className="block text-sm tabular-nums">
              {formatValue(goal, goal.reached!.value, goal.targetValue)} <span className="text-muted-foreground">· {shortDate(goal.reached!.date)}</span>
              {goal.reached!.timing && <span className="inline-block text-muted-foreground">
                {goal.reached!.timing === "hand" ? " · Hand timed" : " · Gates"}
              </span>}
            </span>
          </span>
        </button>
        <Button variant="outline" className="h-11 w-full sm:w-auto"
          onClick={() => edit({ kind: "goal", measure: goal, next: true })}>Set next goal</Button>
      </div>)}
    </details>}
  </section>
}
