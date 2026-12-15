import { trainingDate } from "@/lib/training"
import { useQuery } from "@tanstack/react-query"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Link } from "wouter"
import { Trophy, Activity, Dumbbell, Calendar, ArrowRight } from "lucide-react"

const API = import.meta.env.BASE_URL.replace(/\/$/, "")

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
  const r = await fetch(`${API}/api/prs/runs`)
  if (!r.ok) throw new Error("Failed to fetch run PRs")
  return r.json()
}

async function fetchLiftPRs(): Promise<LiftPR[]> {
  const r = await fetch(`${API}/api/prs/lifts`)
  if (!r.ok) throw new Error("Failed to fetch lift PRs")
  return r.json()
}

// ─── Formatters ───────────────────────────────────────────────────────────────

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const mm = String(m).padStart(2, "0")
  const ss = String(s).padStart(2, "0")
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`
}

function formatPace(seconds: number, miles: number): string {
  if (!miles) return "—"
  const paceSeconds = seconds / miles
  const pm = Math.floor(paceSeconds / 60)
  const ps = Math.round(paceSeconds % 60)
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

function RunPRsTab({ data }: { data: RunPRs }) {
  if (!data.longestRun && data.fastestDistances.every((d) => !d.run)) {
    return <EmptyState icon={Activity} message="Log some runs to see your personal records here." />
  }

  return (
    <div className="space-y-6">
      {/* Longest run hero */}
      {data.longestRun && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="size-12 rounded-full bg-primary/15 flex items-center justify-center">
                  <Trophy className="size-6 text-primary" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-primary mb-1">
                    Longest Run Ever
                  </p>
                  <p className="text-4xl font-bold font-mono text-primary">
                    {data.longestRun.distanceMiles.toFixed(2)}
                    <span className="text-lg font-sans font-normal text-muted-foreground ml-1">mi</span>
                  </p>
                  <p className="text-sm text-muted-foreground mt-1">
                    {formatDuration(data.longestRun.durationSeconds)} •{" "}
                    {formatPace(data.longestRun.durationSeconds, data.longestRun.distanceMiles)} •{" "}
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
              className={run ? "border-border/60" : "border-border/30 opacity-60"}
            >
              <CardContent className="p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                  {label}
                  <span className="ml-1 font-normal normal-case">({targetMiles.toFixed(2)} mi)</span>
                </p>
                {run ? (
                  <>
                    <p className="text-2xl font-bold font-mono">{formatDuration(run.durationSeconds)}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {formatPace(run.durationSeconds, run.distanceMiles)}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                      <Calendar className="size-3" />{formatDate(run.date)}
                    </p>
                  </>
                ) : (
                  <p className="text-2xl font-bold font-mono text-muted-foreground/40">—</p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  )
}

function LiftPRsTab({ data }: { data: LiftPR[] }) {
  if (!data.length) {
    return <EmptyState icon={Dumbbell} message="Log some lifts to see your personal records here." />
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        1RM estimated using Epley formula: weight × (1 + reps ÷ 30)
      </p>
      <div className="overflow-x-auto rounded-lg border border-border/60">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border/60 bg-muted/30">
              <th className="text-left px-4 py-3 font-semibold text-muted-foreground text-xs uppercase tracking-wider">Exercise</th>
              <th className="text-right px-4 py-3 font-semibold text-muted-foreground text-xs uppercase tracking-wider">Max Weight</th>
              <th className="text-right px-4 py-3 font-semibold text-muted-foreground text-xs uppercase tracking-wider">Est. 1RM</th>
              <th className="text-right px-4 py-3 font-semibold text-muted-foreground text-xs uppercase tracking-wider">Best Volume</th>
              <th className="text-right px-4 py-3 font-semibold text-muted-foreground text-xs uppercase tracking-wider">Date</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {data.map((pr, i) => (
              <tr
                key={pr.exerciseName}
                className={`border-b border-border/40 hover:bg-muted/20 transition-colors ${i % 2 === 0 ? "" : "bg-muted/10"}`}
              >
                <td className="px-4 py-3 font-semibold">{pr.exerciseName}</td>

                {/* Max weight */}
                <td className="px-4 py-3 text-right">
                  <span className="font-mono font-bold text-primary">{pr.maxWeight.weightLbs} lbs</span>
                  <span className="text-xs text-muted-foreground block">× {pr.maxWeight.reps} reps</span>
                </td>

                {/* Best 1RM */}
                <td className="px-4 py-3 text-right">
                  <span className="font-mono font-bold text-accent">{pr.best1RM.estimated} lbs</span>
                  <span className="text-xs text-muted-foreground block">
                    {pr.best1RM.weightLbs} × {pr.best1RM.reps}
                  </span>
                </td>

                {/* Best session volume */}
                <td className="px-4 py-3 text-right">
                  <span className="font-mono">{formatTonnage(pr.maxSessionTonnage.tonnage)}</span>
                </td>

                {/* Date (of best 1RM) */}
                <td className="px-4 py-3 text-right text-muted-foreground text-xs">
                  {formatDate(pr.best1RM.date)}
                </td>

                {/* Link to session */}
                <td className="px-4 py-3 text-right">
                  <Link
                    href={`/lifts/${pr.best1RM.sessionId}`}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
                  >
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
  const { data: runPRs, isLoading: runLoading } = useQuery({
    queryKey: ["prsRuns"],
    queryFn: fetchRunPRs,
    staleTime: 60_000,
  })

  const { data: liftPRs, isLoading: liftLoading } = useQuery({
    queryKey: ["prsLifts"],
    queryFn: fetchLiftPRs,
    staleTime: 60_000,
  })

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex items-center gap-4">
        <div className="size-10 rounded-full bg-primary/15 flex items-center justify-center">
          <Trophy className="size-5 text-primary" />
        </div>
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Personal Records</h1>
          <p className="text-muted-foreground mt-1">Your all-time bests across running and lifting.</p>
        </div>
      </div>

      <Tabs defaultValue="runs">
        <TabsList className="mb-4">
          <TabsTrigger value="runs" className="flex items-center gap-2">
            <Activity className="size-4" /> Running
          </TabsTrigger>
          <TabsTrigger value="lifts" className="flex items-center gap-2">
            <Dumbbell className="size-4" /> Lifting
          </TabsTrigger>
        </TabsList>

        <TabsContent value="runs">
          {runLoading ? (
            <div className="space-y-4">
              <Skeleton className="h-32" />
              <div className="grid grid-cols-3 gap-3">
                {[1,2,3,4,5,6].map(i => <Skeleton key={i} className="h-24" />)}
              </div>
            </div>
          ) : runPRs ? (
            <RunPRsTab data={runPRs} />
          ) : null}
        </TabsContent>

        <TabsContent value="lifts">
          {liftLoading ? (
            <Skeleton className="h-64" />
          ) : liftPRs ? (
            <LiftPRsTab data={liftPRs} />
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  )
}
