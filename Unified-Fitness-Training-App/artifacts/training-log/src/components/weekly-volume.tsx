import { useWeekStartsOn } from "@/hooks/use-week-starts-on"
import { useId, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "wouter"
import { Bar, CartesianGrid, ComposedChart, Dot, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type DotProps } from "recharts"
import {
  getListLiftSessionsQueryKey, getListRunsQueryKey, useListLiftSessions, useListRuns,
} from "@workspace/api-client-react"
import { startOfPlan, type VolumeMetric } from "@workspace/planning"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { useToday } from "@/hooks/use-today"
import { weekOf } from "@workspace/planning"
import { scheduledDrawing } from "@/lib/plan-curve"
import { fetchPlans } from "@/lib/plans"
import { activePlanForSport, localWeeklyActuals, loggedWeeks, volumeSeries, volumeTimeline, type WeeklyActual } from "@/lib/plan-volume"
import { planDay } from "@/lib/plan-views"
import { axisDate, shortDate } from "@/lib/progress-plot"
import { WeeklyDot } from "@/components/weekly-dot"
import { sportNames, type Sport } from "@/workout/model"
import { SportIcon } from "@/workout/shared"

type Metric = VolumeMetric | "tonnage"
type VolumePoint = ReturnType<typeof volumeSeries>[number]
// Tonnage supplies only the actual series.
type Point = Pick<VolumePoint, "week" | "actual" | "target"> & Partial<VolumePoint>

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

type Breakdown = { point: Point; metric: Metric; showTarget: boolean; long?: boolean }

function WeekBreakdown({ point, metric, showTarget, long, inline = false }: Breakdown & { inline?: boolean }) {
  const { actual, scheduled, projected, target, missing } = point
  const rows: [string, number | null][] = []
  if (scheduled == null) {
    if (actual != null) rows.push(["Actual", actual])
  }
  else if (actual == null) rows.push(["Scheduled", scheduled])
  else rows.push(["Completed", actual], ["Remaining", scheduled], ["Projected", projected ?? null])
  if (showTarget) rows.push(["Target", target])
  const amount = projected ?? actual
  const percent = amount != null && target != null && target > 0
    ? <span className="font-medium"><span className="font-mono tabular-nums">{Math.round(amount / target * 100)}%</span> of target</span> : null
  return <>
    {inline && <div className="flex justify-between gap-2 text-sm font-semibold">This week {percent}</div>}
    <dl className={inline ? "flex flex-wrap gap-x-3 gap-y-2" : "space-y-1"}>
      {rows.map(([name, value]) => <div key={name} className={inline ? "min-w-fit flex-1" : "flex justify-between gap-3"}>
        <dt className={inline ? "text-xs text-muted-foreground" : undefined}>{name}</dt>
        <dd className={inline ? "font-mono font-semibold tabular-nums" : "text-right font-mono tabular-nums"}>
          {value == null ? "—" : inline && metric === "sessions" ? value : quantity(value, metric)}
        </dd>
      </div>)}
    </dl>
    {!inline && actual == null && scheduled == null && <p className="text-xs text-muted-foreground">Not scheduled yet</p>}
    {!inline && point.scheduledThrough && <p className="text-xs text-muted-foreground">
      Scheduled through {planDay(point.scheduledThrough, true)}{long && " '" + point.scheduledThrough.slice(2, 4)}
    </p>}
    {!inline && percent}
    {!!missing && <p className="text-xs text-muted-foreground">
      <span className="font-mono tabular-nums">{missing}</span> {missing === 1 ? "session has" : "sessions have"} no {metric === "miles" ? "distance" : "duration"} set
    </p>}
  </>
}

function WeekTooltip(props: Breakdown) {
  const date = shortDate(props.point.week, props.long)
  return <div className="max-w-52 space-y-1 whitespace-normal rounded-lg border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-lg">
    <p className="font-semibold">Week of <span className="font-mono tabular-nums">{date}</span></p>
    <WeekBreakdown {...props} />
  </div>
}

function ActiveScheduledDot({ payload, ...dot }: DotProps & { payload?: Point }) {
  return payload?.projected == null ? null : <Dot {...dot} />
}

function WeeklyPlot({ sport, metric, points, today, showTarget = false }: {
  sport: Sport; metric: Metric; points: Point[]; today?: string; showTarget?: boolean
}) {
  const long = points.length > 52
  const actual = "var(--plot-actual)"
  const target = "var(--plot-target)"
  const scheduled = "var(--plot-scheduled)"
  const hatch = useId()
  const showScheduled = points.some(p => p.scheduled != null)
  // On touch screens Recharts' hover handler can focus the first week on tap.
  const tap = window.matchMedia("(hover: none)").matches
  const [tappedWeek, setTappedWeek] = useState<string | null>(null)
  const firstDay = useWeekStartsOn()
  const currentWeek = today && weekOf(today, firstDay)
  const current = showScheduled && currentWeek && points.find(p => p.week === currentWeek)
  const drawing = showScheduled && sport === "run" ? scheduledDrawing(points, currentWeek) : null
  const title = label(metric, sport)
  return <section className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-lg font-bold">
        <SportIcon sport={sport} className="size-8" />{title}
      </h3>
      {today && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className={sport === "run" ? "h-0.5 w-6" : "h-3 w-4 rounded-sm"} style={{ background: actual }} />Actual
        </span>
        {showScheduled && <span className="flex items-center gap-1.5">
          {sport === "run"
            ? <span className="relative w-6 border-t-2 border-dotted border-[var(--plot-scheduled)]">
                <span className="absolute -top-[5px] left-2 size-2 rounded-full border-2 border-[var(--plot-scheduled)] bg-card" />
              </span>
            : <svg className="h-3 w-4 rounded-sm" viewBox="0 0 16 12" aria-hidden>
                <path d="M0 5L5 0M0 12L12 0M7 12L16 3M14 12L16 10" stroke={scheduled} strokeWidth="2" />
              </svg>}
          Scheduled
        </span>}
        {showTarget && <span className="flex items-center gap-1.5">
          <span className="w-6 border-t-2 border-dashed" style={{ borderColor: target }} />Plan target
        </span>}
      </div>}
    </div>
    <div className="h-64 w-full min-w-0 sm:h-[280px]" aria-label={sportNames[sport] + " " + title.toLowerCase()}
      onBlur={() => setTappedWeek(null)}
      onKeyDown={event => { if (event.key === "Escape") setTappedWeek(null) }}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <ComposedChart className="font-mono tabular-nums" data={drawing?.data ?? points} margin={{ top: today ? 24 : 6, right: 20, bottom: 6, left: 0 }} accessibilityLayer
          onClick={tap ? ({ activeLabel }) => setTappedWeek(last => last === activeLabel ? null : activeLabel ?? null) : undefined}>
          {showScheduled && sport !== "run" && <defs>
            <pattern id={hatch} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="5" height="5" fill={scheduled} fillOpacity={0.2} />
              <rect width="2" height="5" fill={scheduled} />
            </pattern>
          </defs>}
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="week" stroke="hsl(var(--muted-foreground))" fontSize={11} minTickGap={18} tickMargin={8}
            interval="preserveStartEnd" tickFormatter={date => axisDate(date, long)} />
          <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} width={metric === "sessions" ? 28 : 60}
            allowDecimals={metric !== "sessions" || points.some(p => p.target != null && !Number.isInteger(p.target))}
            tickFormatter={value => tick(value, metric)} />
          <Tooltip trigger={tap ? "click" : "hover"} active={tap ? !!tappedWeek : undefined} filterNull={false}
            cursor={sport === "run" ? { stroke: "hsl(var(--border))" } : { fill: "hsl(var(--muted) / 0.3)" }}
            content={({ active, payload }) => {
              const point: Point | undefined = payload?.[0]?.payload
              return active && point ? <WeekTooltip point={point} metric={metric} showTarget={showTarget} long={long} /> : null
            }} />
          {today && <ReferenceLine x={currentWeek} stroke="hsl(var(--muted-foreground))" strokeDasharray="3 3"
            label={{ value: "Today", position: "top", fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />}
          {sport === "run" ? <Line type="monotone" dataKey="actual" name="Actual" stroke={actual} strokeWidth={2.5}
            dot={<WeeklyDot series={points.map(p => p.actual)} />} isAnimationActive={false} /> :
            <Bar dataKey="actual" name="Actual" fill={actual} stackId={showScheduled ? "volume" : undefined}
              maxBarSize={52} radius={[4, 4, 0, 0]} isAnimationActive={false} />}
          {showScheduled && sport !== "run" && <Bar dataKey="scheduled" name="Scheduled" stackId="volume"
            fill={"url(#" + hatch + ")"} maxBarSize={52} radius={[4, 4, 0, 0]} isAnimationActive={false} />}
          {showTarget && <Line type="monotone" dataKey="target" name="Plan target" stroke={target} strokeWidth={2.5}
            strokeDasharray="6 4" dot={<WeeklyDot series={points.map(p => p.target)} radius={2.5} />} isAnimationActive={false} />}
          {drawing && <Line type={drawing.curve} dataKey="scheduledPlot" name="Scheduled"
            stroke={scheduled} strokeDasharray="1 5" strokeLinecap="round" strokeWidth={2.5}
            dot={<WeeklyDot series={points.map(p => p.projected)} scheduled radius={3.5} />} activeDot={<ActiveScheduledDot />} isAnimationActive={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    {current && <div className="space-y-2 border-t border-border pt-3">
      <WeekBreakdown point={current} metric={metric} showTarget={showTarget} inline />
    </div>}
  </section>
}

export function WeeklyTonnage({ weeks }: { weeks: { week: string; tonnage: number }[] }) {
  const points = weeks.map(w => ({ week: w.week, actual: w.tonnage, target: null }))
  return <Card className="min-w-0"><CardContent className="p-4 sm:p-6">
    <WeeklyPlot sport="strength" metric="tonnage" points={points} />
  </CardContent></Card>
}

export function WeeklyVolume({ sport, actuals, embedded = false }: { sport: Sport; actuals: WeeklyActual[]; embedded?: boolean }) {
  const [ahead, setAhead] = useState(true)
  const today = useToday()
  const firstDay = useWeekStartsOn()
  const plans = useQuery({ queryKey: ["plans"], queryFn: fetchPlans, staleTime: 60_000 })
  const localWeeks = (sport === "run" || sport === "strength") && actuals.length > 0 && actuals.at(-1)?.week !== weekOf(today, firstDay)
  const range = { dateFrom: localWeeks ? weekOf(today, firstDay, actuals.length - 1) : actuals[0]?.week ?? weekOf(today, firstDay), dateTo: today }
  const timeline = volumeTimeline(plans.data ?? [], sport, today, range.dateFrom, ahead, firstDay)
  const { metrics, active, previous, upcoming, hasTarget: showTarget } = timeline
  const plan = active ?? previous
  const canPreview = active || upcoming || (!ahead && volumeTimeline(plans.data ?? [], sport, today, range.dateFrom, true, firstDay).upcoming)
  const current = activePlanForSport((plans.data ?? []).filter(p => !p.following), null, today)
  // The stats endpoints already supply mileage and strength session counts.
  // Request dated workout logs only for measures missing from those summaries.
  const needRuns = sport === "run" && (localWeeks || metrics.some(m => m !== "miles"))
  const needLifts = sport === "strength" && (localWeeks || metrics.includes("minutes"))
  const runs = useListRuns(range, { query: { queryKey: getListRunsQueryKey(range), enabled: needRuns, retry: false } })
  const lifts = useListLiftSessions(range, { query: { queryKey: getListLiftSessionsQueryKey(range), enabled: needLifts } })
  const extra = needRuns ? runs : needLifts ? lifts : null
  if (plans.isPending || (extra?.isPending && (localWeeks || !metrics.includes("miles")))) return <Skeleton className="h-80 w-full" />
  const error = extra?.isError && <p role="alert" className="text-sm text-muted-foreground">
    Couldn’t load weekly training. <button className="underline" onClick={() => extra.refetch()}>Try again</button>
  </p>
  if (error && (localWeeks || !needRuns)) return error
  // Mileage is already available from stats while the dated runs load or if they fail.
  const visibleMetrics: VolumeMetric[] = needRuns && !runs.isSuccess ? ["miles"] : metrics
  const totals = loggedWeeks(extra?.data ?? [], today, firstDay)
  const weeks = localWeeks ? localWeeklyActuals(actuals.length, today, extra?.data ?? [], firstDay) : extra ? actuals.map(w => {
    const log = totals.get(w.week)
    return { sessions: log?.sessions ?? 0, minutes: (log?.seconds ?? 0) / 60, ...w }
  }) : actuals

  const content = (
    <CardContent className="space-y-5 p-4 sm:p-6">
      {(plan || canPreview) && <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border pb-3">
        <p className="min-w-0 break-words text-sm font-semibold">
          {plan?.name}
          {upcoming && <span className={plan ? "font-normal text-muted-foreground" : undefined}>
            {plan && ", then "}{upcoming.name} from {planDay(startOfPlan(upcoming))}
          </span>}
        </p>
        {canPreview && <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          Show plan ahead <Switch checked={ahead} onCheckedChange={setAhead} />
        </label>}
      </div>}
      {visibleMetrics.map(metric => <WeeklyPlot key={metric} sport={sport} metric={metric} today={plan || upcoming ? today : undefined} showTarget={showTarget}
        points={volumeSeries(weeks, timeline, sport, metric, today, ahead, firstDay)} />)}
      {error}
      {plans.isError ? <p role="alert" className="text-sm text-muted-foreground">
        Couldn’t load plan targets. <button className="underline" onClick={() => plans.refetch()}>Try again</button>
      </p> : !showTarget && <p className="text-sm text-muted-foreground">
        <Link className="font-medium text-primary underline underline-offset-4"
          href={current ? "/progress?tab=plans&edit=" + current.id + "&step=volume" : "/progress?tab=plans&new=1"}>
          {current ? "Add weekly targets" : "Create a plan"}
        </Link> to compare your {sportNames[sport].toLowerCase()} training with a goal.
      </p>}
    </CardContent>
  )
  return embedded ? content : <Card className="min-w-0">{content}</Card>
}
