import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "wouter"
import { exerciseTargets, templateExercises, templateQuery } from "@/lib/workout-templates"
import { ChevronDown, Dumbbell, CalendarClock, CheckCircle2, ExternalLink, Link2, Play, SkipForward, Trophy, Undo2 } from "lucide-react"
import { listLiftSessions, listRuns, listTrainingActivities } from "@workspace/api-client-react"
import { activityLabel, type ScheduledWorkout } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import { canLink, matchingDates, planComparison, plannedTargets, sessionStatus } from "@/lib/plan-links"
import { plannedDetails } from "@/lib/plan-days"
import { categoryColor, categoryStyle } from "@/lib/calendar-categories"
import { changePlanLink, type PlanAction, type TrainingPlan } from "@/lib/plans"
import { localDateInput } from "@/lib/training"
import { cn } from "@/lib/utils"
import { activityHref, historyItems, shortDate } from "@/workout/history"
import { useWorkout } from "@/workout/context"
import { sportNames } from "@/workout/model"
import { dialogStyle } from "@/workout/shared"

async function nearbyWorkouts(session: ScheduledWorkout) {
  const range = matchingDates(session.date)
  const rows = session.sport === "run" ? historyItems([], await listRuns(range), [])
    : session.sport === "strength" ? historyItems(await listLiftSessions(range), [], [])
    : historyItems([], [], await listTrainingActivities(range))
  return rows.filter(row => canLink(session, row))
}

function MatchList({ session, pending, submit }: {
  session: ScheduledWorkout; pending: boolean; submit: (action: PlanAction) => void
}) {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ["nearby-workouts", session.sport, session.date],
    queryFn: () => nearbyWorkouts(session), retry: 1, gcTime: 0,
  })
  if (query.isLoading) return <p role="status">Checking your history…</p>
  if (query.isError) return <p role="alert">Couldn’t load your history. <Button variant="outline" onClick={() => query.refetch()}>Retry</Button></p>
  if (!query.data?.length) return <p className="text-sm">No matching workouts. Use Log as done to add one.</p>
  const taken = new Set(client.getQueryData<TrainingPlan[]>(["plans"])?.flatMap(plan =>
    plan.programming.sessions.flatMap(s => s.workout ? [s.workout.kind + ":" + s.workout.workoutId] : [])))
  return <div className="space-y-2">
    {query.data.map(row => {
      const linked = taken.has(row.kind + ":" + row.id)
      return <button key={row.id} disabled={pending || linked}
        className="block w-full rounded-xl border p-3 text-left text-sm enabled:hover:border-primary enabled:hover:bg-primary/5 disabled:opacity-50"
        onClick={() => submit({ type: "link", kind: row.kind, workoutId: row.id })}>
        <span className="block font-semibold"><span className="font-mono tabular-nums">{shortDate(row.date)}</span> · {row.name}</span>
        <span className="block font-mono tabular-nums text-muted-foreground">{row.summary}</span>
        {linked && <span className="text-xs">Already linked</span>}
      </button>
    })}
  </div>
}

function PlannedExercises({ id, title }: { id: number; title: string }) {
  const query = useQuery(templateQuery)
  const template = query.data?.find(t => t.id === id)
  if (query.isError && !template) return <button type="button" className="min-h-11 text-xs text-action-selected"
    onClick={() => query.refetch()}>Couldn’t load exercises · Retry</button>
  if (!template) return <p className="text-xs text-muted-foreground">{query.isSuccess ? "Template deleted" : "Loading exercises…"}</p>
  const exercises = templateExercises(template)
  return <details className="group min-w-0 rounded-lg border bg-background/60">
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
      <Dumbbell className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 break-words">{template.name !== title && template.name + " · "}
        {exercises.length} {exercises.length === 1 ? "exercise" : "exercises"}</span>
      <ChevronDown className="ml-auto size-4 shrink-0 group-open:rotate-180" aria-hidden />
    </summary>
    <ul className="mx-3 divide-y border-t text-xs">
      {exercises.map(ex => <li key={ex.id} className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 py-2.5">
        <span className="min-w-0 break-words font-medium">{ex.exerciseName}</span>
        <span className="font-mono tabular-nums text-muted-foreground">{exerciseTargets(ex)}</span>
      </li>)}
    </ul>
  </details>
}

type Props = { planId: number; session: ScheduledWorkout; planName?: string; creatorName?: string; readOnly?: boolean; today?: boolean; ended?: boolean }

export function ScheduledWorkoutCard({ planId, session, planName, creatorName, readOnly = false, today = false, ended }: Props) {
  const status = sessionStatus(session)
  const completed = status === "completed"
  const skipped = status === "skipped"
  const workout = session.workout
  const details = (session.sport === "sports" || session.activityDetail) && session.title === activityLabel(session.sport, session)
    ? !completed && plannedTargets(session) : plannedDetails(session, !completed)
  const competition = status === "planned" && session.competition
  const race = categoryStyle("competition")
  const Icon = completed ? CheckCircle2 : skipped ? SkipForward : competition ? Trophy : CalendarClock
  return <article className={cn("space-y-2 rounded-xl border p-3 text-sm", today && "p-4",
    completed ? "border-success bg-success/5" : skipped ? "bg-muted/30"
      : competition ? "border-dashed" : "border-dashed border-primary bg-primary/5")}
    style={competition ? { borderColor: categoryColor("competition"), backgroundColor: race.backgroundColor } : undefined}>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span className={cn("inline-flex items-center gap-1 font-semibold", completed ? "text-success-foreground"
        : !skipped && !competition && "text-foreground")} style={competition ? { color: race.color } : undefined}>
        <Icon className="size-3.5" aria-hidden />{completed ? "Completed" : skipped ? "Skipped" : "Planned"}
        {competition && <span className="sr-only"> Race/Competition</span>}
      </span>
      {!today && !planName && <span className="font-mono tabular-nums">{shortDate(session.date)}</span>}
      {session.time && <time className="font-mono tabular-nums" dateTime={session.date + "T" + session.time}>{session.time}</time>}
      {details && <span className="min-w-0 break-words font-mono tabular-nums">{details}</span>}
    </div>
    <p className={cn("break-words font-semibold", today && "text-lg tracking-tight", skipped && "text-muted-foreground line-through")}>{session.title}</p>
    {session.notes && <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{session.notes}</p>}
    {status === "planned" && session.sport === "strength" && session.templateId != null &&
      <PlannedExercises id={session.templateId} title={session.title} />}
    {skipped && session.skipReason && <p className="break-words text-xs">{session.skipReason}</p>}
    {workout && <p className="font-mono font-medium tabular-nums">{planComparison(session.durationMinutes, workout, session.distanceMiles)}</p>}
    {readOnly && workout && workout.date !== session.date && <p className="text-xs text-muted-foreground">Logged <span className="font-mono tabular-nums">{shortDate(workout.date)}</span></p>}
    {!readOnly && <div className={cn(workout && "flex flex-wrap items-center gap-x-4 gap-y-1")}>
      {workout && <Link className="inline-flex items-center gap-1 py-1 text-xs font-medium text-action-selected hover:underline"
        href={activityHref(workout.kind, workout.workoutId)}>
        View workout{workout.date !== session.date && <span className="font-mono tabular-nums"> · {shortDate(workout.date)}</span>}<ExternalLink className="size-3" />
      </Link>}
      <ScheduledWorkoutActions planId={planId} session={session} />
    </div>}
    {planName && <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2 text-xs">
      <span className="min-w-0 truncate text-muted-foreground">{planName}</span>
      {creatorName ? <span className="max-w-[65%] text-right font-medium [overflow-wrap:anywhere]">From {creatorName}</span>
        : <Link href={"/progress?tab=plans&" + (ended ? "plan=" : "edit=") + planId} className="shrink-0 font-medium text-action-selected hover:underline">
          {ended ? "View plan" : "Edit plan"}
        </Link>}
    </div>}
  </article>
}

export function ScheduledWorkoutActions({ planId, session }: Pick<Props, "planId" | "session">) {
  const { workout } = useWorkout()
  const [dialog, setDialog] = useState<"skip" | "link" | null>(null)
  const [reason, setReason] = useState("")
  const client = useQueryClient()
  const { toast } = useToast()
  const status = sessionStatus(session)
  const completed = status === "completed"
  const query = new URLSearchParams({ type: session.sport, planId: String(planId), sessionId: session.id })
  const change = useMutation({
    mutationKey: ["plan-result", planId],
    mutationFn: (action: PlanAction) => changePlanLink({ planId, sessionId: session.id }, action),
    onSuccess: async (_, action) => {
      await client.invalidateQueries({ queryKey: ["plans"] })
      setDialog(null)
      setReason("")
      toast({ title: action.type === "link" ? "Workout linked" : action.type === "skip" ? "Session skipped" : "Returned to planned" })
    },
    onError: () => { void client.invalidateQueries({ queryKey: ["plans"] }) },
  })
  const failure = change.isError && <p role="alert" className="text-sm text-destructive">{change.error.message}</p>
  return <>
    {status !== "planned" ?
      <Button size="sm" variant="outline" disabled={change.isPending} className="gap-1.5 text-xs" onClick={() => change.mutate({ type: "unlink" })}>
        <Undo2 className="size-3.5" />{completed ? "Unlink workout" : "Undo skip"}
      </Button> : session.date <= localDateInput() && (
      <div className="grid grid-cols-2 gap-2 pt-1 sm:flex sm:flex-wrap">
        <Button size="sm" className="gap-1.5 px-1 text-xs sm:px-3" asChild>
          <Link href={workout ? "/workout" : "/workout?" + query}>
            <Play className="size-3.5" />{workout ? "Resume workout" : "Start workout"}
          </Link>
        </Button>
        <Button size="sm" variant="outline" className="text-xs" asChild><Link href={"/activities/new?" + query}>Log as done</Link></Button>
        <Button size="sm" variant="outline" className="gap-1.5 text-xs" onClick={() => setDialog("link")}><Link2 className="size-3.5" />Link existing</Button>
        <Button size="sm" variant="ghost" className="text-xs" onClick={() => setDialog("skip")}>Skip</Button>
      </div>
    )}
    {!dialog && failure}
    <Dialog open={dialog !== null} onOpenChange={open => {
      if (!open && !change.isPending) { setDialog(null); setReason(""); change.reset() }
    }}>
      <DialogContent className={dialogStyle}>
        <DialogTitle className="mr-6 break-words">{dialog === "skip" ? "Skip " + session.title + "?" : "Link a saved workout"}</DialogTitle>
        {dialog === "skip" ? <>
          <DialogDescription>This keeps your plan intact. You can undo the skip at any time.</DialogDescription>
          <Textarea aria-label="Skip reason" maxLength={500} placeholder="Reason (optional)" value={reason} onChange={e => setReason(e.target.value)} />
          <Button disabled={change.isPending} onClick={() => change.mutate({ type: "skip", reason })}>Skip session</Button>
        </> : <>
          <DialogDescription>Choose a {sportNames[session.sport].toLowerCase()} workout within two days of {shortDate(session.date)}.</DialogDescription>
          {dialog === "link" && <MatchList session={session} pending={change.isPending} submit={action => change.mutate(action)} />}
        </>}
        {failure}
      </DialogContent>
    </Dialog>
  </>
}
