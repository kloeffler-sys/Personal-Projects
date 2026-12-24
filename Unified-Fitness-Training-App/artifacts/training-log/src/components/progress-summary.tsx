import type { ReactNode } from "react"
import { Dumbbell, Trophy } from "lucide-react"
import { Link } from "wouter"
import type { ExerciseBest, LiftStats, RunStats } from "@workspace/api-client-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { timeframe } from "@/lib/timeframe"
import { cn, formatDistance, formatPace, formatTonnage } from "@/lib/utils"

type ProgressPeriod = ReturnType<typeof timeframe>

function Stat({ title, value, note, wide }: {
  title: string; value?: ReactNode; note?: ReactNode; wide?: boolean
}) {
  return <Card className={cn("min-w-0 p-3 sm:p-4", wide && "col-span-2 sm:col-span-1")}>
    <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
    <div className="mt-1.5 flex min-h-7 items-center font-mono text-xl font-bold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:min-h-8 sm:text-2xl">
      {value ?? <Skeleton className="h-6 w-24 max-w-full" />}
    </div>
    {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
  </Card>
}

function EmptyPeriod({ suffix, activity, onAll }: { suffix: string; activity: string; onAll: () => void }) {
  return <div className="flex flex-wrap items-center justify-between gap-x-2 rounded-lg border px-3 py-1 text-sm">
    <p>No {activity} {suffix}.</p>
    <Button variant="ghost" className="h-11 px-1 text-action-selected" onClick={onAll}>Show all time</Button>
  </div>
}

export function ProgressSummary({ stats, span, strength, onAll }: {
  stats?: RunStats | LiftStats; span: ProgressPeriod; strength?: boolean; onAll: () => void
}) {
  const run = stats && "totalRuns" in stats ? stats : undefined
  const lift = stats && "totalSessions" in stats ? stats : undefined
  const most = run && [...run.typeBreakdown].sort((a, b) => b.count - a.count)[0]
  const empty = stats?.firstWorkoutDate && !span.allTime && (run?.totalRuns ?? lift?.totalSessions) === 0
  return <section aria-label={strength ? "Strength summary" : "Run summary"} aria-busy={!stats} className="space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {span.allTime && !stats ? <Skeleton className="h-4 w-28" /> : <p className="font-medium">{span.note}</p>}
      {strength && <p>The exercise filter applies only to weekly tonnage.</p>}
      {span.truncated && <p>Graph shows the last 5 years.</p>}
    </div>
    {strength ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Stat title="Total Volume" value={lift && formatTonnage(lift.totalTonnage)} note="pounds moved" wide />
      <Stat title="Total Sessions" value={lift?.totalSessions} note="workouts logged" />
      <Stat title="Exercises Tracked" value={lift?.exerciseBests.length} note="unique movements" />
    </div> : <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Stat title="Total Miles" value={run && formatDistance(run.totalMiles)}
        note={run ? "across " + run.totalRuns + (run.totalRuns === 1 ? " run" : " runs") : <span className="block h-4 w-20 animate-pulse rounded bg-muted" />} />
      <Stat title="Longest Run" value={run && (!run.totalRuns || run.longestRun == null ? "--" :
        <span>{formatDistance(run.longestRun)} <span className="font-sans text-sm font-normal text-muted-foreground">mi</span></span>)}
        note="max distance" />
      <Stat title="Avg Pace" value={run && (run.avgPace ? formatPace(run.avgPace) : "--")} note={span.label.toLowerCase()} />
      <Stat title="Most Frequent" value={run && (most ?
        <Badge variant="outline" className="max-w-full whitespace-normal font-sans text-sm font-bold uppercase">{most.type}</Badge> : "--")} />
    </div>}
    {empty && <EmptyPeriod activity={strength ? "strength sessions" : "runs"} suffix={span.emptySuffix} onAll={onAll} />}
  </section>
}

export function LiftBests({ rows, allTime }: { rows: ExerciseBest[]; allTime: boolean }) {
  if (!rows.length) return null
  return <Card>
    <CardHeader className="flex-row flex-wrap items-center justify-between gap-x-3 space-y-0 p-4">
      <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
        {allTime ? <Trophy className="size-5 text-earned-gold" /> : <Dumbbell className="size-5" />}
        {allTime ? "Personal Records (e1RM)" : "Best lifts (e1RM)"}
      </CardTitle>
      {!allTime && <Link className="inline-flex min-h-11 items-center text-sm font-medium text-action-selected hover:underline"
        href="/prs">View all-time PRs</Link>}
    </CardHeader>
    <Table className="max-sm:[&_td]:px-2.5 max-sm:[&_th]:px-2.5">
      <TableHeader>
        <TableRow>
          <TableHead>Exercise</TableHead>
          <TableHead className="text-right">Best Set</TableHead>
          <TableHead className="whitespace-nowrap text-right">Est. 1RM</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Total Vol</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {[...rows].sort((a, b) => b.estimatedOneRepMax - a.estimatedOneRepMax).map(best => (
          <TableRow key={best.exerciseName}>
            <TableCell className="font-bold [overflow-wrap:anywhere]">
              {best.exerciseName}
              <span className="mt-1 block text-xs font-normal text-muted-foreground sm:hidden">
                {formatTonnage(best.totalVolume)} total
              </span>
            </TableCell>
            <TableCell className={cn("text-right font-mono tabular-nums", allTime && "text-earned-silver")}>
              {best.bestWeightLbs} lbs × {best.bestReps}
            </TableCell>
            <TableCell className={cn("text-right font-mono font-bold tabular-nums", allTime && "text-earned-gold")}>
              {Math.round(best.estimatedOneRepMax)} lbs
            </TableCell>
            <TableCell className="hidden text-right font-mono tabular-nums text-muted-foreground sm:table-cell">
              {formatTonnage(best.totalVolume)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </Card>
}
