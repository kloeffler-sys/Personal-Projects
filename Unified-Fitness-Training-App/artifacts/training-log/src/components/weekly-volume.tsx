import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "wouter"
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import {
  getListLiftSessionsQueryKey, getListRunsQueryKey, useListLiftSessions, useListRuns,
} from "@workspace/api-client-react"
import type { VolumeMetric } from "@workspace/planning"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { mondayOf } from "@/lib/dashboard-activities"
import { fetchPlans } from "@/lib/plans"
import { activePlanForSport, chartMetrics, loggedWeeks, volumeSeries, type WeeklyActual } from "@/lib/plan-volume"
import { localDateInput, trainingDate } from "@/lib/training"
import { sportNames, type Sport } from "@/workout/model"
import { SportIcon } from "@/workout/shared"

type Metric = VolumeMetric | "tonnage"
type Point = { week: string; actual: number | null; target: number | null }

function label(metric: Metric, sport: Sport) {
  if (metric === "miles") return sport === "run" ? "Weekly Mileage" : "Weekly distance"
  if (metric === "minutes") return "Weekly duration"
  return metric === "sessions" ? "Weekly sessions" : "Weekly Tonnage"
}

function quantity(value: number, metric: Metric) {
  const unit = { miles: "mi", minutes: "min", sessions: value === 1 ? "session" : "sessions", tonnage: "lb" }
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + " " + unit[metric]
}

function tick(value: number, metric: Metric) {
  if (metric === "minutes" && value > 0 && value < 1) return Math.round(value * 60) + "s"
  const number = value >= 1000 ? Number((value / 1000).toFixed(1)) + "k" : Number(value.toFixed(2))
  return number + { miles: " mi", minutes: " min", sessions: "", tonnage: " lb" }[metric]
}

function WeekTooltip({ point, metric, planned }: { point: Point; metric: Metric; planned: boolean }) {
  const { week, actual, target } = point
  return <div className="space-y-1 rounded-lg border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-lg">
    <p className="font-semibold">Week of {trainingDate(week).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</p>
    <p className="flex justify-between gap-4">Actual <span className="tabular-nums">{actual == null ? "—" : quantity(actual, metric)}</span></p>
    {planned && <p className="flex justify-between gap-4">Target <span className="tabular-nums">{target == null ? "—" : quantity(target, metric)}</span></p>}
    {actual != null && target != null && target > 0 &&
      <p className="font-medium text-primary">{Math.round(actual / target * 100)}% of target</p>}
  </div>
}

function WeeklyPlot({ sport, metric, points, today }: {
  sport: Sport; metric: Metric; points: Point[]; today?: string
}) {
  const actual = sport === "strength" ? "var(--plot-lift)" : "hsl(var(--primary))"
  const target = sport === "strength" ? "var(--plot-lift-plan)" : "var(--plot-run-plan)"
  const title = label(metric, sport)
  return <section className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-lg font-bold">
        <SportIcon sport={sport} className="size-8" />{title}
      </h3>
      {today && <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className={sport === "run" ? "h-0.5 w-6" : "h-3 w-4 rounded-sm"} style={{ background: actual }} />Actual
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-6 border-t-2 border-dashed" style={{ borderColor: target }} />Plan target
        </span>
      </div>}
    </div>
    <div className="h-64 w-full min-w-0 sm:h-[280px]" aria-label={sportNames[sport] + " " + title.toLowerCase()}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <ComposedChart data={points} margin={{ top: today ? 24 : 6, right: 20, bottom: 6, left: 0 }} accessibilityLayer>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="week" stroke="hsl(var(--muted-foreground))" fontSize={11} minTickGap={18} tickMargin={8}
            tickFormatter={date => trainingDate(date).toLocaleDateString(undefined, { month: "short", day: "numeric" })} />
          <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} width={metric === "sessions" ? 28 : 60}
            allowDecimals={metric !== "sessions" || points.some(p => p.target != null && !Number.isInteger(p.target))}
            tickFormatter={value => tick(value, metric)} />
          <Tooltip filterNull={false} cursor={sport === "run" ? { stroke: "hsl(var(--border))" } : { fill: "hsl(var(--muted) / 0.3)" }}
            content={({ active, payload }) => {
              const point: Point | undefined = payload?.[0]?.payload
              return active && point ? <WeekTooltip point={point} metric={metric} planned={!!today} /> : null
            }} />
          {today && <ReferenceLine x={mondayOf(today)} stroke="hsl(var(--muted-foreground))" strokeDasharray="3 3"
            label={{ value: "Today", position: "top", fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />}
          {sport === "run" ? <Line type="monotone" dataKey="actual" name="Actual" stroke={actual} strokeWidth={2.5}
            dot={{ r: 3, fill: actual, strokeWidth: 0 }} isAnimationActive={false} /> :
            <Bar dataKey="actual" name="Actual" fill={actual} maxBarSize={52} radius={[4, 4, 0, 0]} isAnimationActive={false} />}
          {today && <Line type="stepAfter" dataKey="target" name="Plan target" stroke={target} strokeWidth={2.5}
            strokeDasharray="6 4" dot={{ r: 2.5, fill: target, strokeWidth: 0 }} isAnimationActive={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  </section>
}

export function WeeklyTonnage({ weeks }: { weeks: { week: string; tonnage: number }[] }) {
  const points = weeks.map(w => ({ week: w.week, actual: w.tonnage, target: null }))
  return <Card className="min-w-0"><CardContent className="p-4 sm:p-6">
    <WeeklyPlot sport="strength" metric="tonnage" points={points} />
  </CardContent></Card>
}

export function WeeklyVolume({ sport, actuals }: { sport: Sport; actuals: WeeklyActual[] }) {
  const [ahead, setAhead] = useState(true)
  const today = localDateInput()
  const plans = useQuery({ queryKey: ["plans"], queryFn: fetchPlans, staleTime: 60_000 })
  const plan = activePlanForSport(plans.data ?? [], sport, today)
  const current = plan ?? activePlanForSport(plans.data ?? [], null, today)
  const metrics = chartMetrics(plan, sport, today)
  // The stats endpoints already supply mileage and strength session counts.
  // Request dated workout logs only for measures missing from those summaries.
  const range = { dateFrom: actuals[0]?.week ?? mondayOf(today), dateTo: today }
  const needRuns = sport === "run" && metrics.some(m => m !== "miles")
  const needLifts = sport === "strength" && metrics.includes("minutes")
  const runs = useListRuns(range, { query: { queryKey: getListRunsQueryKey(range), enabled: needRuns } })
  const lifts = useListLiftSessions(range, { query: { queryKey: getListLiftSessionsQueryKey(range), enabled: needLifts } })
  const extra = needRuns ? runs : needLifts ? lifts : null
  if (plans.isPending || extra?.isPending) return <Skeleton className="h-80 w-full" />
  if (extra?.isError) return <p role="alert" className="text-sm text-muted-foreground">
    Couldn’t load weekly training. <button className="underline" onClick={() => extra.refetch()}>Try again</button>
  </p>
  const totals = loggedWeeks(extra?.data ?? [], today)
  const weeks = extra ? actuals.map(w => {
    const log = totals.get(w.week)
    return { sessions: log?.sessions ?? 0, minutes: (log?.seconds ?? 0) / 60, ...w }
  }) : actuals

  return <Card className="min-w-0">
    <CardContent className="space-y-5 p-4 sm:p-6">
      {plan && <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border pb-3">
        <p className="min-w-0 break-words text-sm font-semibold">{plan.name}</p>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          Show plan ahead <Switch checked={ahead} onCheckedChange={setAhead} />
        </label>
      </div>}
      {metrics.map(metric => <WeeklyPlot key={metric} sport={sport} metric={metric} today={plan ? today : undefined}
        points={volumeSeries(weeks, plan, sport, metric, today, ahead)} />)}
      {plans.isError ? <p role="alert" className="text-sm text-muted-foreground">
        Couldn’t load plan targets. <button className="underline" onClick={() => plans.refetch()}>Try again</button>
      </p> : !plan && <p className="text-sm text-muted-foreground">
        <Link className="font-medium text-primary underline underline-offset-4"
          href={current ? "/progress?tab=plans&edit=" + current.id + "&step=volume" : "/progress?tab=plans&new=1"}>
          {current ? "Add weekly targets" : "Create a plan"}
        </Link> to compare your {sportNames[sport].toLowerCase()} training with a goal.
      </p>}
    </CardContent>
  </Card>
}
