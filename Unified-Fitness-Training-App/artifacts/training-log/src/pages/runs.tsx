import { useState } from "react"
import { Link } from "wouter"
import { Activity, Bike, CalendarDays, Dumbbell, Flame, Plus, Trash2, Waves } from "lucide-react"
import { useDeleteTrainingActivity, useListRuns, useListTrainingActivities, getListTrainingActivitiesQueryKey } from "@workspace/api-client-react"
import { useQueryClient } from "@tanstack/react-query"
import { formatDistance, formatDuration, formatPace, getRunTypeColor, cn } from "@/lib/utils"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useToast } from "@/hooks/use-toast"

const titleFor = (type: string) => ({ swimming: "Swimming", cycling: "Cycling", elliptical: "Elliptical", stairmaster: "StairMaster", sauna: "Sauna / heat" }[type] ?? type)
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
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
      <div><p className="text-xs uppercase tracking-[0.22em] text-primary font-bold">Training archive</p><h1 className="text-3xl sm:text-4xl font-bold tracking-tight">Sessions</h1><p className="text-muted-foreground mt-1">Runs, cross-training, and the work that keeps you ready.</p></div>
      <div className="flex flex-wrap gap-2">
        <Link href="/runs/new" data-testid="link-log-run" className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground hover:bg-primary/90"><Plus className="size-4" />Log run</Link>
        <Link href="/activities/new" data-testid="link-log-activity" className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 font-semibold hover:border-primary/50"><Plus className="size-4 text-primary" />Log activity</Link>
      </div>
    </div>

    <section id="activities" className="space-y-4 scroll-mt-6">
      <div className="flex items-center justify-between"><div><h2 className="text-xl font-bold">Run history</h2><p className="text-sm text-muted-foreground">Your mileage, pace, and effort over time.</p></div><Activity className="size-5 text-primary" /></div>
      <Card className="overflow-hidden border-border/70">
        {loading ? <div className="p-5 space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div> : runsQuery.isError ? <CardContent className="p-8 text-center"><p className="font-semibold">Run history is unavailable.</p><Button variant="outline" className="mt-3" onClick={() => runsQuery.refetch()}>Try again</Button></CardContent> : !runsQuery.data?.length ? <CardContent className="p-10 text-center space-y-3"><div className="mx-auto grid size-12 place-items-center rounded-full bg-primary/10 text-primary"><Activity className="size-5" /></div><p className="font-semibold">No runs logged yet</p><p className="text-sm text-muted-foreground">A first run is a good place to start.</p><Link href="/runs/new" data-testid="link-first-run" className="inline-flex rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Log your first run</Link></CardContent> :
        <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Session</TableHead><TableHead className="text-right">Distance</TableHead><TableHead className="text-right hidden sm:table-cell">Duration</TableHead><TableHead className="text-right">Pace</TableHead><TableHead className="text-right hidden md:table-cell">Effort</TableHead></TableRow></TableHeader><TableBody>
          {runsQuery.data.map((run) => <TableRow key={run.id} data-testid={`row-run-${run.id}`}><TableCell className="whitespace-nowrap">{new Date(`${run.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</TableCell><TableCell><div className="flex flex-wrap items-center gap-2"><Badge variant="outline" className={cn("text-[10px] uppercase font-bold", getRunTypeColor(run.type))}>{run.type}</Badge>{run.treadmill && <Badge variant="secondary">Treadmill{run.inclinePercent != null ? ` · ${run.inclinePercent}%` : ""}</Badge>}</div></TableCell><TableCell className="text-right font-mono font-bold">{formatDistance(run.distanceMiles)} mi</TableCell><TableCell className="text-right font-mono text-muted-foreground hidden sm:table-cell">{formatDuration(run.durationSeconds)}</TableCell><TableCell className="text-right font-mono">{formatPace(run.paceMinsPerMile)}</TableCell><TableCell className="text-right hidden md:table-cell">{run.rpe ? `${run.rpe}/10` : "—"}</TableCell></TableRow>)}
        </TableBody></Table></div>}
      </Card>
    </section>

    <section className="space-y-4">
      <div className="flex items-center justify-between"><div><h2 className="text-xl font-bold">Cross-training & recovery</h2><p className="text-sm text-muted-foreground">The sessions that round out your week.</p></div><div className="flex -space-x-2 text-primary"><Waves className="size-5" /><Bike className="size-5" /><Flame className="size-5" /></div></div>
      {activityQuery.isLoading ? <div className="space-y-3">{[1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div> : activityQuery.isError ? <Card><CardContent className="p-8 text-center"><p className="font-semibold">Activity history is unavailable.</p><Button variant="outline" className="mt-3" onClick={() => activityQuery.refetch()}>Try again</Button></CardContent></Card> : activities.length === 0 ? <Card className="border-dashed border-border/70"><CardContent className="p-9 flex flex-col items-center text-center gap-3"><div className="grid size-12 place-items-center rounded-full bg-accent/10 text-accent"><Dumbbell className="size-5" /></div><p className="font-semibold">No cross-training logged yet</p><p className="max-w-sm text-sm text-muted-foreground">Swimming, cycling, stairs, and recovery all belong in the same training story.</p><Link href="/activities/new" data-testid="link-first-activity" className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"><Plus className="size-4" />Log an activity</Link></CardContent></Card> :
      <div className="space-y-3">{activities.map((item) => <Card key={item.id} data-testid={`card-training-activity-${item.id}`} className="border-border/70"><CardContent className="flex items-center gap-4 p-4 sm:p-5">
        <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><ModalityIcon type={item.activityType} /></div>
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold">{titleFor(item.activityType)}</h3>{item.rpe != null && <Badge variant="outline" className="text-[10px]">RPE {item.rpe}</Badge>}</div><p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground"><span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" />{new Date(`${item.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span><span>{item.durationMinutes} min</span>{item.distanceMiles != null && <span>{item.distanceMiles.toFixed(2)} mi</span>}</p>{item.notes && <p className="mt-2 text-sm text-muted-foreground">{item.notes}</p>}</div>
        {confirmId === item.id ? <div className="flex items-center gap-2"><span className="hidden sm:inline text-xs text-destructive">Remove?</span><Button size="sm" variant="destructive" data-testid={`confirm-delete-activity-${item.id}`} disabled={removeActivity.isPending} onClick={() => deleteActivity(item.id)}>Yes</Button><Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>Cancel</Button></div> : <Button variant="ghost" size="icon" aria-label={`Delete ${titleFor(item.activityType)}`} data-testid={`delete-activity-${item.id}`} onClick={() => setConfirmId(item.id)} className="text-muted-foreground hover:text-destructive"><Trash2 className="size-4" /></Button>}
      </CardContent></Card>)}</div>}
    </section>
  </div>
}
