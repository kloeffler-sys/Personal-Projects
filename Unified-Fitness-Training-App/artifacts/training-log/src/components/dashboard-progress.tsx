import { useEffect, useMemo, useState, type ReactNode } from "react"
import useEmblaCarousel from "embla-carousel-react"
import { Link } from "wouter"
import {
  getListLiftSessionsQueryKey, getListRunsQueryKey, getListTrainingActivitiesQueryKey,
  useListLiftSessions, useListRuns, useListTrainingActivities,
} from "@workspace/api-client-react"
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { chartLabels, type DashboardModality } from "@/lib/dashboard-settings"
import { activityRange, dashboardProgress } from "@/lib/dashboard-activities"
import { localDateInput, trainingDate } from "@/lib/training"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { sports } from "@/workout/shared"

const colors: Record<DashboardModality, string> = {
  running: "hsl(var(--primary))", strength: "var(--plot-lift)",
  cycling: "light-dark(#487020, #a3e635)", swimming: "light-dark(#0e7490, #22d3ee)",
  elliptical: "light-dark(#6d28d9, #a78bfa)", stairmaster: "light-dark(#92400e, #fbbf24)",
  sauna: "light-dark(#be123c, #fb7185)",
}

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
type Unit = "mi" | "lbs" | "min"

function formatValue(value: number, unit: Unit) {
  if (unit === "min") return formatWorkoutDuration(Math.round(value * 60))
  return `${value.toLocaleString(undefined, { maximumFractionDigits: unit === "mi" ? 2 : 1 })} ${unit}`
}

function formatAxis(value: number, unit: Unit) {
  if (unit === "min" && value > 0 && value < 1) return `${Number((value * 60).toFixed(1))}s`
  if (unit === "lbs") return value >= 1000 ? `${Number((value / 1000).toFixed(1))}k` : String(value)
  return `${Number(value.toFixed(2))} ${unit}`
}

const weekday = (day: string) => trainingDate(day).toLocaleDateString(undefined, { weekday: "short" })
const fullDay = (day: string) => trainingDate(day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
const sessionCount = (count: number) => count + (count === 1 ? " session" : " sessions")

function ProgressCard({ modality, progress }: { modality: DashboardModality; progress: Progress }) {
  const color = colors[modality]
  const Icon = sports[modality === "running" ? "run" : modality].icon
  const label = chartLabels[modality]
  const unit = modality === "running" ? "mi" : modality === "strength" ? "lbs" : "min"
  const title = `${label} ${unit === "min" ? "time" : "volume"}`
  const testId = `chart-dashboard-${modality === "strength" ? "lifting" : modality}-volume`
  const summary = progress.byType[modality]
  const query = progress.queryFor(modality)
  const scale = unit === "min" ? 60 : 1
  const days = summary.days.map(day => ({ ...day, value: day.value / scale }))
  const description = days.map(day => fullDay(day.date) + " " + formatValue(day.value, unit)).join(", ")

  return (
    <div data-testid={`progress-card-${modality}`}>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 px-4 pb-1 pt-4">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="size-4" style={{ color }} aria-hidden />{title}
        </CardTitle>
        {query.isSuccess && <p className="text-xs text-muted-foreground">
          <span className="font-semibold tabular-nums text-foreground">{formatValue(summary.total / scale, unit)}</span>
          {" · "}{sessionCount(summary.sessions)}
        </p>}
      </CardHeader>
      <CardContent className="px-2 pb-3 pt-1">
        {query.isLoading ? <Skeleton className="h-48 w-full" /> : query.isError ? (
          <p className="grid min-h-48 place-items-center px-4 text-center text-sm text-muted-foreground">{label} activity is unavailable right now.</p>
        ) : (
          <div className="relative h-48 w-full" data-testid={testId} role="img"
            aria-label={`${title} by day for the last 7 days. ${description}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={days} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="date" tickFormatter={weekday} interval={0} tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false}
                  tickFormatter={value => formatAxis(value, unit)} width={unit === "min" ? 54 : 44} />
                <Tooltip cursor={{ fill: "hsl(var(--muted))" }} content={({ active, payload }) => {
                  const day = payload?.[0]?.payload
                  if (!active || !day) return null
                  return <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
                    <p className="mb-1 font-semibold">{fullDay(day.date)}</p>
                    <p>{formatValue(day.value, unit)} · {sessionCount(day.sessions)}</p>
                  </div>
                }} />
                <Bar isAnimationActive={false} dataKey="value" name={title} fill={color} radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
            {!summary.sessions && <p className="pointer-events-none absolute inset-x-4 top-1/2 -translate-y-1/2 text-center text-sm text-muted-foreground">
              No {label.toLowerCase()} sessions in the last 7 days.
            </p>}
          </div>
        )}
      </CardContent>
    </div>
  )
}

function ChartCarousel({ modalities, children }: { modalities: DashboardModality[]; children: ReactNode[] }) {
  const multiple = modalities.length > 1
  const [viewport, carousel] = useEmblaCarousel({
    active: multiple, loop: true, align: "start",
    breakpoints: { "(prefers-reduced-motion: reduce)": { duration: 0 } },
  })
  const [index, setIndex] = useState(0)
  useEffect(() => {
    if (!carousel) return
    const sync = () => setIndex(carousel.selectedScrollSnap())
    sync()
    carousel.on("select", sync).on("reInit", sync)
    return () => { carousel.off("select", sync).off("reInit", sync) }
  }, [carousel])

  if (!multiple) return <Card className="border-border/70">{children}</Card>

  const arrowStyle = "inline-flex h-10 min-w-10 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
  return (
    <Card role="region" aria-label="At a glance charts" aria-roledescription="carousel" tabIndex={0}
      className="overflow-hidden border-border/70 focus-visible:ring-2 focus-visible:ring-primary"
      data-testid="dashboard-chart-carousel"
      onKeyDown={event => {
        // Recharts uses arrows to explore the data points within a focused graph.
        if (event.target !== event.currentTarget && !(event.target as Element).closest("button")) return
        if (event.key === "ArrowLeft") carousel?.scrollPrev()
        else if (event.key === "ArrowRight") carousel?.scrollNext()
        else return
        event.preventDefault()
      }}>
      <div ref={viewport} className="cursor-grab select-none overflow-hidden active:cursor-grabbing">
        <div className="flex touch-pan-y touch-pinch-zoom">
          {modalities.map((modality, i) => (
            <div key={modality} className="min-w-0 shrink-0 grow-0 basis-full" role="group"
              aria-roledescription="slide" aria-label={`${chartLabels[modality]}, ${i + 1} of ${modalities.length}`}
              inert={i !== index}>
              {children[i]}
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between gap-1 border-t border-border/60 px-2 py-1">
        <button type="button" aria-label="Previous chart" className={arrowStyle} onClick={() => carousel?.scrollPrev()}>
          <ChevronLeft aria-hidden className="size-4" /><span className="hidden sm:inline">Previous</span>
        </button>
        <div className="flex items-center">
          {modalities.map((modality, i) => (
            <button key={modality} type="button" aria-label={`Show ${chartLabels[modality]} chart`}
              title={chartLabels[modality]} aria-current={i === index ? "true" : undefined}
              className="group grid h-10 w-6 place-items-center rounded-md focus-visible:ring-2 focus-visible:ring-primary sm:w-8"
              onClick={() => carousel?.scrollTo(i)}>
              <span className={i === index ? "h-2 w-5 rounded-full bg-primary" : "size-2 rounded-full bg-muted-foreground/50 group-hover:bg-muted-foreground"} />
            </button>
          ))}
        </div>
        <button type="button" aria-label="Next chart" className={arrowStyle} onClick={() => carousel?.scrollNext()}>
          <span className="hidden sm:inline">Next</span><ChevronRight aria-hidden className="size-4" />
        </button>
      </div>
      <span role="status" className="sr-only">{chartLabels[modalities[index]]}, {index + 1} of {modalities.length}</span>
    </Card>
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
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary">At a glance</p>
          <h2 id="dashboard-progress-title" className="text-xl font-bold tracking-tight">Last 7 days</h2>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {settings}
          <Link href="/progress" data-testid="link-dashboard-progress" className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-primary hover:underline">
            Full progress <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>
      <ChartCarousel key={modalities.join()} modalities={modalities}>
        {modalities.map(modality => <ProgressCard key={modality} modality={modality} progress={progress} />)}
      </ChartCarousel>
    </section>
  )
}
