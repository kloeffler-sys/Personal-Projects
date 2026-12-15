import { useMemo, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "wouter"
import {
  getGetRunStatsQueryKey, getListTrainingActivitiesQueryKey, useGetLiftStats, useGetRunStats, useListTrainingActivities,
} from "@workspace/api-client-react"
import { ArrowRight } from "lucide-react"
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { chartLabels, type DashboardModality } from "@/lib/dashboard-settings"
import { activityProgress, activityRange, dashboardWeeks } from "@/lib/dashboard-activities"
import { trainingDate } from "@/lib/training"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { sports } from "@/workout/shared"

const API = import.meta.env.BASE_URL.replace(/\/$/, "")

interface PlanPhase {
  weekStart: number
  weekEnd: number
  weeklyMileageTarget: number | null
  weeklyStrengthSessions: number | null
}

interface TrainingPlan {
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

function phaseForWeek(week: string, plan?: TrainingPlan) {
  if (!plan?.startDate) return undefined
  // Date-only ISO strings use the same offset on both sides of a clock change.
  const weekNumber = Math.floor((Date.parse(week) - Date.parse(plan.startDate)) / (7 * 86_400_000)) + 1
  return plan.phases.find(phase => weekNumber >= phase.weekStart && weekNumber <= phase.weekEnd)
}

function formatWeek(value: string) {
  return trainingDate(value).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

const colors: Record<DashboardModality, string> = {
  running: "hsl(var(--primary))", strength: "var(--plot-lift)",
  cycling: "light-dark(#487020, #a3e635)", swimming: "light-dark(#0e7490, #22d3ee)",
  elliptical: "light-dark(#6d28d9, #a78bfa)", stairmaster: "light-dark(#92400e, #fbbf24)",
  sauna: "light-dark(#be123c, #fb7185)",
}

type Unit = "mi" | "lbs" | "min"
type Week = { week: string; value: number; projected?: number | null }
type QueryState = { isLoading: boolean; isError: boolean }

function formatValue(value: number, unit: Unit) {
  if (unit === "min") return formatWorkoutDuration(Math.round(value * 60))
  return `${value.toLocaleString(undefined, { maximumFractionDigits: unit === "mi" ? 2 : 0 })} ${unit}`
}

function formatAxis(value: number, unit: Unit) {
  if (unit === "min" && value > 0 && value < 1) return `${Number((value * 60).toFixed(1))}s`
  if (unit === "lbs") return value >= 1000 ? `${Number((value / 1000).toFixed(1))}k` : String(value)
  return `${Number(value.toFixed(2))} ${unit}`
}

function DashboardTooltip({ active, payload, label, unit }: {
  active?: boolean
  payload?: Array<{ name?: string; value?: number | null; color?: string }>
  label?: string
  unit: Unit
}) {
  if (!active || !payload?.length || !label) return null
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold">Week of {formatWeek(label)}</p>
      {payload.map(entry => (
        <p key={entry.name} style={{ color: entry.color }} className="flex justify-between gap-4">
          <span>{unit === "min" ? "Duration" : entry.name}</span>
          <span className="font-mono">{entry.value == null ? "—" : formatValue(entry.value, unit)}</span>
        </p>
      ))}
    </div>
  )
}

function ProgressCard({ modality, weeks, query, hasLogs, hint }: {
  modality: DashboardModality
  weeks: Week[]
  query: QueryState
  hasLogs: boolean
  hint?: string
}) {
  const color = colors[modality]
  const Icon = sports[modality === "running" ? "run" : modality].icon
  const label = chartLabels[modality]
  const unit = modality === "running" ? "mi" : modality === "strength" ? "lbs" : "min"
  const title = `${label} ${unit === "min" ? "time" : "volume"}`
  const projected = weeks.some(week => week.projected != null)
  const planColor = modality === "running" ? "var(--plot-run-plan)" : "var(--plot-lift-plan)"
  const testId = `chart-dashboard-${modality === "strength" ? "lifting" : modality}-volume`
  const message = query.isError ? `${label} trends are unavailable right now.`
    : !hasLogs && !projected ? `No ${label.toLowerCase()} sessions logged in the last ${dashboardWeeks} weeks.` : null

  return (
    <Card className="min-w-0 border-border/70" data-testid={`progress-card-${modality}`}>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 px-4 pb-1 pt-4">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="size-4" style={{ color }} aria-hidden />{title}
        </CardTitle>
        {!query.isLoading && !message && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ backgroundColor: color }} />Logged
            </span>
            {projected && <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-dashed" style={{ borderColor: planColor }} />Projected plan
            </span>}
          </div>
        )}
      </CardHeader>
      <CardContent className="px-2 pb-3 pt-1">
        {query.isLoading ? <Skeleton className="h-48 w-full" /> : message ? (
          <p className="grid min-h-32 place-items-center px-4 text-center text-sm text-muted-foreground">{message}</p>
        ) : (
          <>
            <div className="h-48 w-full" data-testid={testId} aria-label={`${title} by week for the last ${dashboardWeeks} weeks`}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={weeks} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="week" tickFormatter={formatWeek} tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} minTickGap={22} />
                  <YAxis tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} tickFormatter={value => formatAxis(value, unit)} width={unit === "min" ? 54 : 44} />
                  <Tooltip content={<DashboardTooltip unit={unit} />} />
                  {modality === "running"
                    ? <Line isAnimationActive={false} type="monotone" dataKey="value" name="Logged" stroke={color} strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
                    : <Bar isAnimationActive={false} dataKey="value" name="Logged" fill={color} radius={[3, 3, 0, 0]} maxBarSize={24} />}
                  {projected && <Line isAnimationActive={false} type="stepAfter" dataKey="projected" name="Projected plan" stroke={planColor} strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls />}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            {!projected && hint && <p className="px-3 text-[11px] text-muted-foreground">{hint}</p>}
          </>
        )}
      </CardContent>
    </Card>
  )
}

function RunningChart({ plan }: { plan?: TrainingPlan }) {
  const params = { weeks: dashboardWeeks }
  const query = useGetRunStats(params, { query: { queryKey: getGetRunStatsQueryKey(params), staleTime: 60_000 } })
  const weeks = query.data?.weeklyMileage.map(({ week, mileage }) => ({
    week, value: mileage, projected: phaseForWeek(week, plan)?.weeklyMileageTarget,
  })) ?? []
  return <ProgressCard modality="running" weeks={weeks} query={query} hasLogs={weeks.some(week => week.value > 0)}
    hint="Create an endurance plan to add a projected line." />
}

function LiftingChart({ plan }: { plan?: TrainingPlan }) {
  const query = useGetLiftStats({ weeks: dashboardWeeks })
  const logged = query.data?.weeklyTonnage ?? []
  const sessions = logged.reduce((sum, week) => sum + week.sessionCount, 0)
  const average = sessions ? logged.reduce((sum, week) => sum + week.tonnage, 0) / sessions : 0
  const weeks = logged.map(({ week, tonnage }) => {
    const target = phaseForWeek(week, plan)?.weeklyStrengthSessions
    return { week, value: tonnage, projected: target != null && average > 0 ? Math.round(average * target) : null }
  })
  return <ProgressCard modality="strength" weeks={weeks} query={query} hasLogs={sessions > 0}
    hint="A strength plan and logged lifts add a projected line." />
}

// The summary and every selected activity chart share one bounded request.
export function useActivityProgress(enabled: boolean) {
  const range = activityRange()
  const query = useListTrainingActivities(range, {
    query: { queryKey: getListTrainingActivitiesQueryKey(range), enabled, staleTime: 60_000, select: activityProgress },
  })
  return { data: query.data, isLoading: query.isLoading, isError: query.isError }
}

export function DashboardProgress({ modalities, settings }: { modalities: DashboardModality[]; settings: ReactNode }) {
  const activities = useActivityProgress(modalities.some(m => m !== "running" && m !== "strength"))
  const plans = useQuery({
    queryKey: ["plans"],
    queryFn: fetchPlans,
    enabled: modalities.includes("running") || modalities.includes("strength"),
    staleTime: 60_000,
  })
  const activePlans = useMemo(() => plans.data
    ?.filter(plan => plan.currentWeek <= plan.totalWeeks && plan.startDate)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)) ?? [],
  [plans.data])

  return (
    <section className="space-y-3" aria-labelledby="dashboard-progress-title">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary">At a glance</p>
          <h2 id="dashboard-progress-title" className="text-xl font-bold tracking-tight">Progress</h2>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {settings}
          <Link href="/progress" data-testid="link-dashboard-progress" className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-primary hover:underline">
            Full progress <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2 xl:[&>:last-child:nth-child(odd)]:col-span-2">
        {modalities.map(modality => {
          if (modality === "running") {
            return <RunningChart key={modality} plan={activePlans.find(p => p.focusAreas.includes("Endurance"))} />
          }
          if (modality === "strength") {
            return <LiftingChart key={modality} plan={activePlans.find(p => p.focusAreas.includes("Strength") || p.focusAreas.includes("Hypertrophy"))} />
          }
          const weeks = activities.data?.[modality].weeks.map(({ week, minutes }) => ({ week, value: minutes })) ?? []
          return <ProgressCard key={modality} modality={modality} weeks={weeks} query={activities}
            hasLogs={weeks.some(w => w.value > 0)} hint="Minutes logged per week" />
        })}
      </div>
    </section>
  )
}
