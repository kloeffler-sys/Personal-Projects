import { useEffect, useState } from "react"
import { Link } from "wouter"
import { Activity, Bike, CalendarDays, Dumbbell, Flame, Play, Plus, Repeat2, Trash2, Waves } from "lucide-react"
import { useDeleteTrainingActivity, useListRuns, useListTrainingActivities, getListTrainingActivitiesQueryKey } from "@workspace/api-client-react"
import { useQueryClient } from "@tanstack/react-query"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { trainingDate } from "@/lib/training"
import { formatDistance, formatPace, getRunTypeColor, cn } from "@/lib/utils"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useToast } from "@/hooks/use-toast"

const titleFor = (type: string) => ({ swimming: "Swimming", cycling: "Cycling", elliptical: "Elliptical", stairmaster: "StairMaster", sauna: "Sauna / heat" }[type] ?? type)
function sessionDate(day: string) {
  return trainingDate(day).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

function RepeatLink({ kind, id, label }: { kind: "run" | "activity"; id: number; label: string }) {
  return (
    <Button asChild variant="ghost" size="icon" className="shrink-0 text-muted-foreground hover:bg-primary/10 hover:text-primary">
      <Link href={`/workout?${kind}=${id}`} aria-label={`Repeat ${label}`} title={`Repeat ${label}`} data-testid={`repeat-${kind}-${id}`}>
        <Repeat2 className="size-4" />
      </Link>
    </Button>
  )
}

function ModalityIcon({ type }: { type: string }) {
  if (type === "swimming") return <Waves className="size-4" />
  if (type === "cycling") return <Bike className="size-4" />
  if (type === "sauna") return <Flame className="size-4" />
  return <Activity className="size-4" />
}

export default function RunsList() {
  const runsQuery = useListRuns()
  const activityQuery = useListTrainingActivities()
  const removeActivity = useDeleteTrainingActivity()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const loading = runsQuery.isLoading || activityQuery.isLoading
  const activities = [...(activityQuery.data ?? [])].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)

  useEffect(() => {
    if (!loading && window.location.hash === "#activities") {
      document.getElementById("activities")?.scrollIntoView({ block: "start" })
    }
  }, [loading])

  function deleteActivity(id: number) {
    removeActivity.mutate({ id }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTrainingActivitiesQueryKey() })
        queryClient.invalidateQueries({ queryKey: ["dashboard"] })
        queryClient.invalidateQueries({ queryKey: ["calendar"] })
        setConfirmId(null)
        toast({ title: "Session removed" })
      },
      onError: () => toast({ title: "Could not remove session", variant: "destructive" }),
    })
  }

  return <div className="space-y-9 animate-in fade-in duration-300">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs uppercase tracking-[0.22em] text-primary font-bold">Training archive</p>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">Sessions</h1>
        <p className="text-muted-foreground mt-1">Runs, cross-training, and recovery.</p>
      </div>
      <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex">
        <Button asChild className="col-span-2 gap-2 font-semibold text-slate-950">
          <Link href="/workout?type=run" data-testid="link-start-run"><Play className="size-4 fill-current" />Start run</Link>
        </Button>
        <Button asChild variant="outline" className="gap-2">
          <Link href="/runs/new" data-testid="link-log-run"><Plus className="size-4" />Log run</Link>
        </Button>
        <Button asChild variant="outline" className="gap-2">
          <Link href="/activities/new" data-testid="link-log-activity"><Plus className="size-4" />Log activity</Link>
        </Button>
      </div>
    </div>

    <section className="space-y-4 scroll-mt-6">
      <div className="flex items-center justify-between"><div><h2 className="text-xl font-bold">Run history</h2><p className="text-sm text-muted-foreground">Your mileage, pace, and effort over time.</p></div><Activity className="size-5 text-primary" /></div>
      <Card className="overflow-hidden border-border/70">
        {loading ? <div className="p-5 space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div> : runsQuery.isError ? <CardContent className="p-8 text-center"><p className="font-semibold">Run history is unavailable.</p><Button variant="outline" className="mt-3" onClick={() => runsQuery.refetch()}>Try again</Button></CardContent> : !runsQuery.data?.length ? <CardContent className="p-10 text-center space-y-3"><div className="mx-auto grid size-12 place-items-center rounded-full bg-primary/10 text-primary"><Activity className="size-5" /></div><p className="font-semibold">No runs logged yet</p><p className="text-sm text-muted-foreground">A first run is a good place to start.</p><Link href="/runs/new" data-testid="link-first-run" className="inline-flex rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Log your first run</Link></CardContent> :
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="hidden lg:table-cell">Date</TableHead>
              <TableHead>Session</TableHead>
              <TableHead className="text-right px-2">Distance</TableHead>
              <TableHead className="text-right hidden sm:table-cell px-2">Duration</TableHead>
              <TableHead className="text-right hidden sm:table-cell px-2">Pace</TableHead>
              <TableHead className="text-right hidden xl:table-cell">Effort</TableHead>
              <TableHead className="w-12 px-1"><span className="sr-only">Repeat run</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runsQuery.data.map((run) => (
              <TableRow key={run.id} data-testid={`row-run-${run.id}`}>
                <TableCell className="whitespace-nowrap hidden lg:table-cell">{sessionDate(run.date)}</TableCell>
                <TableCell className="pr-1 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className={cn("text-[10px] uppercase font-bold", getRunTypeColor(run.type))}>{run.type}</Badge>
                    {run.treadmill && <Badge variant="secondary">Treadmill{run.inclinePercent != null ? ` · ${run.inclinePercent}%` : ""}</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground lg:hidden">{sessionDate(run.date)}</p>
                  <p className="mt-1 text-xs tabular-nums text-muted-foreground sm:hidden">
                    <span className="sr-only">Duration </span>{formatWorkoutDuration(run.durationSeconds)}
                  </p>
                </TableCell>
                <TableCell className="px-2 text-right font-mono font-bold whitespace-nowrap">
                  {formatDistance(run.distanceMiles)} mi
                  <p className="mt-1 text-xs font-normal text-muted-foreground sm:hidden">{formatPace(run.paceMinsPerMile)}</p>
                </TableCell>
                <TableCell className="px-2 text-right font-mono text-muted-foreground hidden sm:table-cell">{formatWorkoutDuration(run.durationSeconds)}</TableCell>
                <TableCell className="px-2 text-right font-mono whitespace-nowrap hidden sm:table-cell">{formatPace(run.paceMinsPerMile)}</TableCell>
                <TableCell className="text-right hidden xl:table-cell">{run.rpe ? `${run.rpe}/10` : "—"}</TableCell>
                <TableCell className="px-1 py-2">
                  <RepeatLink kind="run" id={run.id} label={`${run.type} run from ${sessionDate(run.date)}`} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>}
      </Card>
    </section>

    <section id="activities" className="space-y-4 scroll-mt-6">
      <div className="flex items-center justify-between"><div><h2 className="text-xl font-bold">Cross-training & recovery</h2><p className="text-sm text-muted-foreground">The sessions that round out your week.</p></div><div className="flex -space-x-2 text-primary"><Waves className="size-5" /><Bike className="size-5" /><Flame className="size-5" /></div></div>
      {activityQuery.isLoading ? <div className="space-y-3">{[1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div> : activityQuery.isError ? <Card><CardContent className="p-8 text-center"><p className="font-semibold">Activity history is unavailable.</p><Button variant="outline" className="mt-3" onClick={() => activityQuery.refetch()}>Try again</Button></CardContent></Card> : activities.length === 0 ? <Card className="border-dashed border-border/70"><CardContent className="p-9 flex flex-col items-center text-center gap-3"><div className="grid size-12 place-items-center rounded-full bg-accent/10 text-accent"><Dumbbell className="size-5" /></div><p className="font-semibold">No cross-training logged yet</p><p className="max-w-sm text-sm text-muted-foreground">Swimming, cycling, stairs, and recovery all belong in the same training story.</p><Link href="/activities/new" data-testid="link-first-activity" className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"><Plus className="size-4" />Log an activity</Link></CardContent></Card> :
      <div className="space-y-3">
        {activities.map((item) => (
          <Card key={item.id} data-testid={`card-training-activity-${item.id}`} className="border-border/70">
            <CardContent className="flex flex-wrap items-center gap-2 p-4 sm:gap-4 sm:p-5">
              <div className="hidden sm:grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <ModalityIcon type={item.activityType} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold">{titleFor(item.activityType)}</h3>
                  {item.rpe != null && <Badge variant="outline" className="text-[10px]">RPE {item.rpe}</Badge>}
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" />{sessionDate(item.date)}</span>
                  <span className="tabular-nums">{item.durationSeconds != null ? formatWorkoutDuration(item.durationSeconds) : `${item.durationMinutes} min`}</span>
                  {item.distanceMiles != null && <span>{item.distanceMiles.toFixed(2)} mi</span>}
                </p>
                {item.notes && <p className="mt-2 break-words text-sm text-muted-foreground">{item.notes}</p>}
              </div>
              {confirmId === item.id ? (
                <div className="flex w-full sm:w-auto items-center justify-end gap-2">
                  <span className="text-sm">Remove?</span>
                  <Button size="sm" variant="destructive" data-testid={`confirm-delete-activity-${item.id}`} disabled={removeActivity.isPending} onClick={() => deleteActivity(item.id)}>Delete</Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>Cancel</Button>
                </div>
              ) : (
                <div className="flex">
                  <RepeatLink kind="activity" id={item.id} label={`${titleFor(item.activityType)} from ${sessionDate(item.date)}`} />
                  <Button variant="ghost" size="icon" aria-label={`Delete ${titleFor(item.activityType)}`} data-testid={`delete-activity-${item.id}`} onClick={() => setConfirmId(item.id)} className="text-muted-foreground hover:bg-destructive/15 hover:text-red-400">
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>}
    </section>
  </div>
}
