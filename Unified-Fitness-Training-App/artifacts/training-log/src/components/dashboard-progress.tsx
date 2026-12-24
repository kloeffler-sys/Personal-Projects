import { useEffect, useMemo, useState, type ReactNode } from "react"
import { ChartCarousel } from "@/components/chart-carousel"
import { milesToMeters, usesMeters } from "@workspace/planning"
import { Link } from "wouter"
import {
  getListLiftSessionsQueryKey, getListRunsQueryKey, getListTrainingActivitiesQueryKey,
  useListLiftSessions, useListRuns, useListTrainingActivities,
} from "@workspace/api-client-react"
import { ArrowRight, Check } from "lucide-react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { sportColor } from "@/lib/calendar-categories"
import { chartLabels, glanceStats, statLabels, type DashboardModality, type GlanceStat } from "@/lib/dashboard-settings"
import { activityRange, dashboardProgress, type GlanceTotals } from "@/lib/dashboard-activities"
import { localDateInput, trainingDate } from "@/lib/training"
import { chartStats, coverageNote, hasReading, sessionCount, statValue } from "@/lib/glance-stats"
import { cn } from "@/lib/utils"
import { sports } from "@/workout/shared"

// Share the same three bounded queries between the charts and every summary
// card, including the all-activity count when only one sport is displayed.
export function useDashboardProgress() {
  const [today, setToday] = useState(() => localDateInput())
  useEffect(() => {
    const update = () => setToday(localDateInput())
    const tomorrow = trainingDate(today)
    tomorrow.setDate(tomorrow.getDate() + 1)
    tomorrow.setHours(0, 0, 0, 0)
    const timer = window.setTimeout(update, Math.max(0, tomorrow.getTime() - Date.now()) + 100)
    document.addEventListener("visibilitychange", update)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", update)
    }
  }, [today])

  const range = activityRange(today)
  const runs = useListRuns(range, { query: { queryKey: getListRunsQueryKey(range), staleTime: 60_000 } })
  const lifts = useListLiftSessions(range, { query: { queryKey: getListLiftSessionsQueryKey(range), staleTime: 60_000 } })
  const activities = useListTrainingActivities(range, { query: { queryKey: getListTrainingActivitiesQueryKey(range), staleTime: 60_000 } })
  const data = useMemo(() => dashboardProgress({
    runs: runs.data ?? [], lifts: lifts.data ?? [], activities: activities.data ?? [],
  }, today), [runs.data, lifts.data, activities.data, today])
  const queryFor = (modality: DashboardModality) =>
    modality === "running" ? runs : modality === "strength" ? lifts : activities
  const logs = runs.isSuccess && lifts.isSuccess && activities.isSuccess
    ? { runs: runs.data, lifts: lifts.data, activities: activities.data }
    : null
  return { ...data, today, queryFor, logs, allLoaded: logs !== null }
}

export type Progress = ReturnType<typeof useDashboardProgress>

function formatAxis(value: number, stat: GlanceStat, minutes: boolean, meters: boolean) {
  const amount = (n: number) => Number(n.toFixed(2))
  if (stat === "seconds") return amount(value) + (minutes ? " min" : "s")
  if (stat === "miles") return meters ? value.toLocaleString("en-US") + " m" : amount(value) + " mi"
  const compact = value >= 1000 ? amount(value / 1000) + "k" : amount(value)
  return compact + " " + (stat === "volume" ? "lbs" : stat)
}

const weekday = (day: string) => trainingDate(day).toLocaleDateString(undefined, { weekday: "short" })
const fullDay = (day: string) => trainingDate(day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })

function StatRow({ modality, stats, selected, total, onSelect }: {
  modality: DashboardModality; stats: GlanceStat[]; selected: GlanceStat; total: GlanceTotals; onSelect: (stat: GlanceStat) => void
}) {
  const notes = stats.map(stat => coverageNote(stat, total)).filter(Boolean)
  return <div className="space-y-2 px-2 pb-1">
    <div className="flex gap-2">
      {stats.map(stat => {
        const active = stat === selected
        const content = <>
          <span className="flex items-center justify-between gap-1 text-xs font-medium text-muted-foreground">
            {statLabels[stat]}
            {active && stats.length > 1 && <Check aria-hidden className="size-3.5 shrink-0 text-action-selected" strokeWidth={3} />}
          </span>
          <span className={cn("block font-mono font-semibold tabular-nums sm:text-lg", stats.length > 2 ? "text-sm" : "text-base")}>{statValue(stat, total, modality, true)}</span>
        </>
        if (stats.length === 1) return <div key={stat}>{content}</div>
        return <button key={stat} type="button" aria-pressed={active} disabled={!hasReading(stat, total)}
          onClick={() => onSelect(stat)}
          className={cn("min-h-11 min-w-0 flex-1 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-primary sm:px-3",
            active ? "border-primary bg-primary/10" : "border-border enabled:hover:bg-muted disabled:text-muted-foreground")}>
          {content}
        </button>
      })}
    </div>
    {!!notes.length && <p className="text-xs leading-relaxed text-muted-foreground">{notes.join(" · ")}</p>}
  </div>
}

function ProgressCard({ modality, progress }: { modality: DashboardModality; progress: Progress }) {
  const sport = modality === "running" ? "run" : modality
  const color = sportColor(sport)
  const Icon = sports[sport].icon
  const label = chartLabels[modality]
  const testId = `chart-dashboard-${modality === "strength" ? "lifting" : modality}-volume`
  const { days, total } = progress.byType[modality]
  const query = progress.queryFor(modality)
  const stats = chartStats(modality, total)
  const [choice, setChoice] = useState(glanceStats[modality].bars)
  const selected = stats.includes(choice) && hasReading(choice, total) ? choice : stats.includes("seconds") ? "seconds" : stats[0]
  const title = label + " " + statLabels[selected].toLowerCase()
  // Scale only the chart coordinates. Totals and tooltips keep exact seconds.
  const minutes = selected === "seconds" && days.some(day => day.seconds >= 60)
  const meters = selected === "miles" && usesMeters(modality)
  const points = days.map(day => ({
    date: day.date,
    value: !hasReading(selected, day) || (modality === "track" && selected === "seconds" && !day.seconds)
      ? null : meters ? milesToMeters(day.miles) : day[selected] / (minutes ? 60 : 1),
    detail: [...stats.filter(stat => modality !== "track" || stat !== "seconds" || day.seconds > 0)
      .map(stat => hasReading(stat, day) ? statValue(stat, day, modality) : coverageNote(stat, day)), sessionCount(day.sessions)].join(" · "),
  }))
  const description = points.map(point => fullDay(point.date) + " · " + point.detail).join(". ")

  return (
    <div data-testid={`progress-card-${modality}`}>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 px-4 pb-2 pt-4">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="size-4" style={{ color }} aria-hidden />{title}
        </CardTitle>
        {query.isSuccess && <p className="text-xs tabular-nums text-muted-foreground">{sessionCount(total.sessions)}</p>}
      </CardHeader>
      <CardContent className="px-2 pb-3 pt-1">
        {query.isLoading ? <Skeleton className="h-48 w-full" /> : query.isError ? (
          <p className="grid min-h-48 place-items-center px-4 text-center text-sm text-muted-foreground">{label} activity is unavailable right now.</p>
        ) : <>
          <StatRow modality={modality} stats={stats} selected={selected} total={total} onSelect={setChoice} />
          <div className="relative h-48 w-full" data-testid={testId} role="img"
            aria-label={`${title} by day for the last 7 days. ${description}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart aria-hidden className="font-mono tabular-nums" data={points} margin={{ top: 12, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="date" tickFormatter={weekday} interval={0} tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false}
                  allowDecimals={minutes || (selected === "miles" && !meters) || selected === "volume"}
                  tickFormatter={value => formatAxis(value, selected, minutes, meters)} width={["floors", "steps", "results"].includes(selected) ? 78 : 64} />
                <Tooltip filterNull={false} cursor={{ fill: "hsl(var(--muted))" }} content={({ active, label }) => {
                  const day = points.find(point => point.date === label)
                  if (!active || !day) return null
                  return <div className="max-w-52 whitespace-normal rounded-lg border border-border bg-popover px-3 py-2 text-xs tabular-nums shadow-lg">
                    <p className="mb-1 font-semibold">{fullDay(day.date)}</p>
                    <p>{day.detail}</p>
                  </div>
                }} />
                <Bar isAnimationActive={false} dataKey="value" name={title} fill={color} radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
            {!total.sessions && <p className="pointer-events-none absolute inset-x-4 top-1/2 -translate-y-1/2 text-center text-sm text-muted-foreground">
              No {label.toLowerCase()} sessions in the last 7 days.
            </p>}
          </div>
        </>}
      </CardContent>
    </div>
  )
}

export function DashboardProgress({ modalities, settings, progress }: {
  modalities: DashboardModality[]
  settings: ReactNode
  progress: Progress
}) {
  return (
    <section className="space-y-3" aria-labelledby="dashboard-progress-title">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div>
          <h2 id="dashboard-progress-title" className="text-xl font-bold tracking-tight">At a glance</h2>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {settings}
          <Link href="/progress" data-testid="link-dashboard-progress" className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-primary hover:underline">
            Full progress <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>
      <ChartCarousel key={modalities.join()} label="At a glance charts" testId="dashboard-chart-carousel"
        slides={modalities.map(modality => ({
          label: chartLabels[modality], content: <ProgressCard modality={modality} progress={progress} />,
        }))} />
    </section>
  )
}
