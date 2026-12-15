import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "wouter"
import { useGetLiftStats, useGetRunStats } from "@workspace/api-client-react"
import { Activity, ArrowRight, Dumbbell } from "lucide-react"
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

const API = import.meta.env.BASE_URL.replace(/\/$/, "")

interface PlanPhase {
  weekStart: number
  weekEnd: number
  weeklyMileageTarget: number | null
  weeklyStrengthSessions: number | null
}

interface TrainingPlan {
  name: string
  startDate: string | null
  totalWeeks: number
  currentWeek: number
  focusAreas: string[]
  createdAt: string
  phases: PlanPhase[]
}

async function fetchPlans(): Promise<TrainingPlan[]> {
  const response = await fetch(`${API}/api/plans`)
  if (!response.ok) throw new Error("Could not load plans")
  return response.json()
}

function phaseForWeek(week: string, plan: TrainingPlan): PlanPhase | undefined {
  if (!plan.startDate) return undefined
  const weekNumber = Math.floor(
    (new Date(`${week}T12:00:00`).getTime() - new Date(`${plan.startDate}T12:00:00`).getTime()) /
      (7 * 24 * 60 * 60 * 1000),
  ) + 1
  return plan.phases.find((phase) => weekNumber >= phase.weekStart && weekNumber <= phase.weekEnd)
}

function formatWeek(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

function DashboardTooltip({ active, payload, label, unit }: {
  active?: boolean
  payload?: Array<{ name?: string; value?: number | null; color?: string }>
  label?: string
  unit: string
}) {
  if (!active || !payload?.length || !label) return null
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold">{formatWeek(label)}</p>
      {payload.map((entry, index) => (
        <p key={`${entry.name}-${index}`} style={{ color: entry.color }} className="flex justify-between gap-4">
          <span>{entry.name}</span>
          <span className="font-mono">{entry.value == null ? "—" : `${Math.round(entry.value).toLocaleString()} ${unit}`}</span>
        </p>
      ))}
    </div>
  )
}

function ChartLegend({ actualColor, projected }: { actualColor: string; projected: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span className="size-2 rounded-full" style={{ backgroundColor: actualColor }} />
        Logged
      </span>
      {projected && (
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-sky-400" />
          Projected plan
        </span>
      )}
    </div>
  )
}

export function DashboardProgress() {
  const runQuery = useGetRunStats({ weeks: 26 })
  const liftQuery = useGetLiftStats({ weeks: 26 })
  const plansQuery = useQuery({
    queryKey: ["plans"],
    queryFn: fetchPlans,
    staleTime: 60_000,
  })

  const runPlan = useMemo(() => plansQuery.data
    ?.filter((plan) => plan.currentWeek <= plan.totalWeeks && plan.focusAreas.includes("Endurance") && plan.startDate)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null,
  [plansQuery.data])
  const liftPlan = useMemo(() => plansQuery.data
    ?.filter((plan) => plan.currentWeek <= plan.totalWeeks &&
      (plan.focusAreas.includes("Strength") || plan.focusAreas.includes("Hypertrophy")) && plan.startDate)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null,
  [plansQuery.data])

  const runData = useMemo(() => runQuery.data?.weeklyMileage.map((week) => ({
    ...week,
    projectedMileage: runPlan ? phaseForWeek(week.week, runPlan)?.weeklyMileageTarget ?? null : null,
  })) ?? [], [runQuery.data, runPlan])

  const averageTonnagePerSession = useMemo(() => {
    const weeks = liftQuery.data?.weeklyTonnage.filter((week) => week.sessionCount > 0) ?? []
    const sessions = weeks.reduce((sum, week) => sum + week.sessionCount, 0)
    return sessions > 0
      ? weeks.reduce((sum, week) => sum + week.tonnage, 0) / sessions
      : 0
  }, [liftQuery.data])

  const liftData = useMemo(() => liftQuery.data?.weeklyTonnage.map((week) => {
    const plannedSessions = liftPlan ? phaseForWeek(week.week, liftPlan)?.weeklyStrengthSessions : null
    return {
      ...week,
      projectedTonnage: plannedSessions != null && averageTonnagePerSession > 0
        ? Math.round(averageTonnagePerSession * plannedSessions)
        : null,
    }
  }) ?? [], [liftQuery.data, liftPlan, averageTonnagePerSession])

  const hasRunProjection = runData.some((week) => week.projectedMileage != null)
  const hasLiftProjection = liftData.some((week) => week.projectedTonnage != null)

  return (
    <section className="space-y-3" aria-labelledby="dashboard-progress-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary">At a glance</p>
          <h2 id="dashboard-progress-title" className="text-xl font-bold tracking-tight">Progress</h2>
        </div>
        <Link href="/progress" data-testid="link-dashboard-progress" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          Full progress <ArrowRight className="size-3.5" />
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card className="min-w-0 border-border/70">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-1 pt-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Activity className="size-4 text-primary" /> Running volume
            </CardTitle>
            <ChartLegend actualColor="hsl(var(--primary))" projected={hasRunProjection} />
          </CardHeader>
          <CardContent className="px-2 pb-3 pt-1">
            {runQuery.isLoading ? <Skeleton className="h-48 w-full" /> : runQuery.isError ? (
              <p className="grid h-48 place-items-center px-4 text-center text-sm text-muted-foreground">Running trends are unavailable right now.</p>
            ) : (
              <>
                <div className="h-48 w-full" data-testid="chart-dashboard-running-volume">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={runData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                      <XAxis dataKey="week" tickFormatter={formatWeek} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={22} />
                      <YAxis tick={{ fontSize: 10 }} tickLine={false} axisLine={false} tickFormatter={(value) => `${value} mi`} width={44} />
                      <Tooltip content={<DashboardTooltip unit="mi" />} />
                      <Line type="monotone" dataKey="mileage" name="Logged" stroke="hsl(var(--primary))" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
                      {hasRunProjection && (
                        <Line type="stepAfter" dataKey="projectedMileage" name="Projected plan" stroke="#38bdf8" strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                {!hasRunProjection && <p className="px-3 text-[11px] text-muted-foreground">Create an endurance plan to add a projected line.</p>}
              </>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 border-border/70">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-1 pt-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Dumbbell className="size-4 text-accent" /> Lifting volume
            </CardTitle>
            <ChartLegend actualColor="hsl(var(--accent))" projected={hasLiftProjection} />
          </CardHeader>
          <CardContent className="px-2 pb-3 pt-1">
            {liftQuery.isLoading ? <Skeleton className="h-48 w-full" /> : liftQuery.isError ? (
              <p className="grid h-48 place-items-center px-4 text-center text-sm text-muted-foreground">Lifting trends are unavailable right now.</p>
            ) : (
              <>
                <div className="h-48 w-full" data-testid="chart-dashboard-lifting-volume">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={liftData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                      <XAxis dataKey="week" tickFormatter={formatWeek} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} minTickGap={22} />
                      <YAxis tick={{ fontSize: 10 }} tickLine={false} axisLine={false} tickFormatter={(value) => `${(value / 1000).toFixed(0)}k`} width={44} />
                      <Tooltip content={<DashboardTooltip unit="lbs" />} />
                      <Bar dataKey="tonnage" name="Logged" fill="hsl(var(--accent))" radius={[3, 3, 0, 0]} />
                      {hasLiftProjection && (
                        <Line type="stepAfter" dataKey="projectedTonnage" name="Projected plan" stroke="#a78bfa" strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls />
                      )}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                {!hasLiftProjection && <p className="px-3 text-[11px] text-muted-foreground">A strength plan and logged lifts add a projected line.</p>}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  )
}
