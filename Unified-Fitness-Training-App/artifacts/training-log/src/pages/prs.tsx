import { sessionFetch } from "@workspace/api-client-react"
import { useState } from "react"
import { trainingDate } from "@/lib/training"
import { useQuery } from "@tanstack/react-query"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { ActivitySelect } from "@/components/activity-select"
import { ActivityRecords, StatsError } from "@/components/activity-stats"
import { recordSports, tracksRecords } from "@/lib/activity-stats"
import type { Sport } from "@/workout/model"
import { formatWorkoutDuration as formatDuration } from "@/lib/workout-duration"
import { Link } from "wouter"
import { Trophy, Activity, Dumbbell, Calendar, ArrowRight } from "lucide-react"


// ─── Types ────────────────────────────────────────────────────────────────────

interface RunPR {
  id: number
  date: string
  distanceMiles: number
  durationSeconds: number
  type: string
}

interface RunPRs {
  longestRun: RunPR | null
  fastestDistances: { label: string; targetMiles: number; run: RunPR | null }[]
}

interface LiftPR {
  exerciseName: string
  maxWeight: { weightLbs: number; reps: number; date: string; sessionId: number }
  best1RM: { estimated: number; weightLbs: number; reps: number; date: string; sessionId: number }
  maxSessionTonnage: { tonnage: number; date: string; sessionId: number }
}

// ─── API fetchers ─────────────────────────────────────────────────────────────

async function fetchRunPRs(): Promise<RunPRs> {
  const r = await sessionFetch(`/api/prs/runs`)
  if (!r.ok) throw new Error("Failed to fetch run PRs")
  return r.json()
}

async function fetchLiftPRs(): Promise<LiftPR[]> {
  const r = await sessionFetch(`/api/prs/lifts`)
  if (!r.ok) throw new Error("Failed to fetch lift PRs")
  return r.json()
}

// ─── Formatters ───────────────────────────────────────────────────────────────

function formatPace(seconds: number, miles: number): string {
  if (!miles) return "—"
  const paceSeconds = Math.round(seconds / miles)
  const pm = Math.floor(paceSeconds / 60)
  const ps = paceSeconds % 60
  return `${pm}:${String(ps).padStart(2, "0")} /mi`
}

function formatDate(dateStr: string): string {
  return trainingDate(dateStr).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

function formatTonnage(lbs: number): string {
  return lbs >= 1000 ? `${(lbs / 1000).toFixed(1)}k lbs` : `${lbs} lbs`
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function EmptyState({ icon: Icon, message }: { icon: React.ElementType; message: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground">
      <Icon className="size-10 opacity-20" />
      <p className="text-sm">{message}</p>
    </div>
  )
}

function RunRecords({ data }: { data: RunPRs }) {
  if (!data.longestRun && data.fastestDistances.every((d) => !d.run)) {
    return <EmptyState icon={Activity} message="Log some runs to see your personal records here." />
  }

  return (
    <div className="space-y-6">
      {/* Longest run hero */}
      {data.longestRun && (
        <Card className="border-earned-gold/30">
          <CardContent className="p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="hidden size-12 shrink-0 items-center justify-center rounded-full bg-earned-gold/10 sm:flex">
                  <Trophy className="size-6 text-earned-gold" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-earned-gold mb-1">
                    Longest Run Ever
                  </p>
                  <p className="break-words text-3xl font-bold font-mono tabular-nums text-earned-gold sm:text-4xl">
                    {data.longestRun.distanceMiles.toFixed(2)}
                    <span className="text-lg font-sans font-normal text-muted-foreground ml-1">mi</span>
                  </p>
                  <p className="text-sm text-muted-foreground mt-1">
                    <span className="font-mono tabular-nums">{formatDuration(data.longestRun.durationSeconds)}</span> •{" "}
                    <span className="font-mono tabular-nums">{formatPace(data.longestRun.durationSeconds, data.longestRun.distanceMiles)}</span> •{" "}
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="size-3" />
                      {formatDate(data.longestRun.date)}
                    </span>
                  </p>
                </div>
              </div>
              <Badge variant="outline" className="shrink-0">{data.longestRun.type}</Badge>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Standard distance PRs */}
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">
          Fastest Times by Distance
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {data.fastestDistances.map(({ label, targetMiles, run }) => (
            <Card
              key={label}
              className={run ? "border-border/60" : "border-border/30"}
            >
              <CardContent className="p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                  {label}
                  <span className="ml-1 font-mono tabular-nums font-normal normal-case">({targetMiles.toFixed(2)} mi)</span>
                </p>
                {run ? (
                  <>
                    <p className="text-2xl font-bold font-mono tabular-nums text-earned-gold">{formatDuration(run.durationSeconds)}</p>
                    <p className="text-xs font-mono tabular-nums text-muted-foreground mt-1">
                      {formatPace(run.durationSeconds, run.distanceMiles)}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                      <Calendar className="size-3" />{formatDate(run.date)}
                    </p>
                  </>
                ) : (
                  <p className="text-2xl font-bold font-mono tabular-nums text-muted-foreground">—</p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  )
}

function LiftRecords({ data }: { data: LiftPR[] }) {
  if (!data.length) {
    return <EmptyState icon={Dumbbell} message="Log some lifts to see your personal records here." />
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Estimated one-rep max (1RM) uses the Epley formula of weight × (1 + reps ÷ 30).
      </p>
      <div className="overflow-hidden rounded-xl border border-border/70 bg-card">
        <table className="block w-full text-sm lg:table">
          <thead className="sr-only lg:not-sr-only">
            <tr className="border-b border-border/60 bg-muted/30 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <th className="px-4 py-3 text-left">Exercise</th>
              <th className="px-4 py-3">Max Weight</th>
              <th className="px-4 py-3">Est. 1RM</th>
              <th className="px-4 py-3">Best Volume</th>
              <th className="px-4 py-3">1RM date</th>
              <th className="px-4 py-3"><span className="sr-only">Session</span></th>
            </tr>
          </thead>
          <tbody className="block divide-y divide-border/60 lg:table-row-group">
            {data.map(pr => (
              <tr key={pr.exerciseName}
                className="grid grid-cols-3 items-start gap-x-2 gap-y-3 p-3 sm:p-4 lg:table-row lg:text-right lg:hover:bg-muted/20 lg:[&>td]:px-4 lg:[&>td]:py-3">
                <th scope="row" className="col-span-3 break-words text-left text-base font-semibold lg:max-w-52 lg:px-4 lg:py-3 lg:text-sm">{pr.exerciseName}</th>
                <td className="min-w-0">
                  <span aria-hidden className="mb-1 block text-xs text-muted-foreground lg:hidden">Max weight</span>
                  <span className="break-words font-mono tabular-nums font-bold text-earned-gold">{pr.maxWeight.weightLbs} lbs</span>
                  <span className="block font-mono tabular-nums text-xs text-muted-foreground">× {pr.maxWeight.reps} reps</span>
                </td>
                <td className="min-w-0">
                  <span aria-hidden className="mb-1 block text-xs text-muted-foreground lg:hidden">Est. 1RM</span>
                  <span className="break-words font-mono tabular-nums font-bold text-earned-gold">{pr.best1RM.estimated} lbs</span>
                  <span className="block font-mono tabular-nums text-xs text-muted-foreground">{pr.best1RM.weightLbs} × {pr.best1RM.reps}</span>
                </td>
                <td className="min-w-0">
                  <span aria-hidden className="mb-1 block text-xs text-muted-foreground lg:hidden">Best volume</span>
                  <span className="break-words font-mono tabular-nums text-earned-gold">{formatTonnage(pr.maxSessionTonnage.tonnage)}</span>
                </td>
                <td className="col-span-2 self-center text-xs text-muted-foreground">
                  <span aria-hidden className="lg:hidden">Best 1RM · </span>{formatDate(pr.best1RM.date)}
                </td>
                <td className="text-right">
                  <Link href={`/lifts/${pr.best1RM.sessionId}`} aria-label={`View ${pr.exerciseName} session`}
                    className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-primary hover:underline">
                    View <ArrowRight className="size-3" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function PRs() {
  const [sport, setSport] = useState<Sport>("run")
  const runs = useQuery({ queryKey: ["prsRuns"], queryFn: fetchRunPRs, staleTime: 60_000, enabled: sport === "run" })
  const lifts = useQuery({ queryKey: ["prsLifts"], queryFn: fetchLiftPRs, staleTime: 60_000, enabled: sport === "strength" })

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-full bg-earned-gold/10">
            <Trophy className="size-5 text-earned-gold" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Personal Records</h1>
            <p className="mt-1 text-muted-foreground">Your all-time stats by activity.</p>
          </div>
        </div>
        <ActivitySelect options={recordSports} value={sport} onValueChange={setSport} className="w-full sm:w-52" />
      </div>

      {sport === "run" && (runs.isError ? <StatsError retry={() => runs.refetch()} /> :
        runs.data ? <RunRecords data={runs.data} /> : <Skeleton className="h-64" />)}
      {sport === "strength" && (lifts.isError ? <StatsError retry={() => lifts.refetch()} /> :
        lifts.data ? <LiftRecords data={lifts.data} /> : <Skeleton className="h-64" />)}
      {sport !== "run" && sport !== "strength" && tracksRecords(sport) && <ActivityRecords sport={sport} />}
    </div>
  )
}
