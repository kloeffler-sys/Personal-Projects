import { useWeekStartsOn } from "@/hooks/use-week-starts-on"
import { useState, type ReactNode } from "react"
import { ChartCarousel } from "@/components/chart-carousel"
import { EnduranceSlide } from "@/components/endurance-trend"
import { getListTrainingActivitiesQueryKey, useListTrainingActivities } from "@workspace/api-client-react"
import { formatActivityDistance } from "@workspace/planning"
import { WeeklyVolume } from "@/components/weekly-volume"
import { TrackProgress } from "@/components/track-progress"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import type { ActivityType } from "@/lib/dashboard-activities"
import { timeframe, type Timeframe } from "@/lib/timeframe"
import { activityPeriod, weeklyStats } from "@/lib/activity-stats"
import { hasActivityDistance } from "@/lib/edit-session"
import { useToday } from "@/hooks/use-today"
import { formatWorkoutDuration } from "@/lib/workout-duration"

export function StatsError({ retry }: { retry: () => void }) {
  return <div role="alert" className="space-y-3 rounded-xl border border-border p-6 text-center">
    <p className="text-sm text-muted-foreground">Couldn’t load your stats. Check your connection and try again.</p>
    <Button type="button" variant="outline" onClick={retry}>Retry</Button>
  </div>
}

function Metric({ label, value, note }: { label: string; value?: string | number; note?: string }) {
  return <Card className="min-w-0">
    <CardContent className="p-4">
      <h3 className="text-sm font-medium text-muted-foreground">{label}</h3>
      {value === undefined ? <Skeleton className="mt-2 h-8 w-28 max-w-full" /> :
        <p className="mt-2 break-words font-mono text-2xl font-bold tracking-tight">{value}</p>}
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </CardContent>
  </Card>
}

export function ActivityTrends({ sport, period }: { sport: ActivityType; period: Timeframe }) {
  const [unit, setUnit] = useState<"yd" | "m">()
  const endurance = sport === "cycling" || sport === "swimming"
  const today = useToday()
  const firstDay = useWeekStartsOn()
  const { request, label } = timeframe(period, today, undefined, undefined, firstDay)
  const query = useListTrainingActivities(request, {
    query: { queryKey: getListTrainingActivitiesQueryKey(request), staleTime: 60_000, ...(endurance && { retry: false }) },
  })
  function charts(volume: ReactNode, rate?: ReactNode) {
    if (!endurance) return volume
    const bike = sport === "cycling"
    return <ChartCarousel key={sport} label={bike ? "Cycling charts" : "Swimming charts"} testId={sport + "-chart-carousel"} showLabels
      slides={[{ label: "Weekly volume", content: volume }, { label: bike ? "Speed" : "Pace", content: rate }]} />
  }
  // Keep the carousel mounted through range changes, even on a slow connection.
  if (query.isError || !query.data) {
    const state = query.isError ? <StatsError retry={() => query.refetch()} /> : <Skeleton className="h-72" />
    return <>
      {!query.isError && <div aria-busy="true" className="grid gap-3 sm:grid-cols-3">
        <Metric label="Sessions" note={label} />
        <Metric label="Total time" note="min : sec" />
        {hasActivityDistance(sport) ? <Metric label="Total distance" note="Distance" /> : <Metric label="Weeks logged" />}
      </div>}
      {charts(state, state)}
    </>
  }
  const frame = activityPeriod(query.data, sport, period, today, firstDay)
  const stats = weeklyStats(query.data, sport, frame.weeks, today, frame.allTime, firstDay)
  const coverage = (count: number) => `in ${count} of ${stats.sessionCount} ${stats.sessionCount === 1 ? "session" : "sessions"}`
  return <>
    <div className="grid gap-3 sm:grid-cols-3">
      <Metric label="Sessions" value={stats.sessionCount} note={label} />
      {(sport !== "track" || stats.totalSeconds > 0) &&
        <Metric label="Total time" value={formatWorkoutDuration(stats.totalSeconds)} note={stats.totalSeconds >= 3600 ? "hr : min : sec" : "min : sec"} />}
      {!hasActivityDistance(sport)
        ? <Metric label="Weeks logged" value={stats.weeksLogged} />
        : <Metric label="Total distance" value={stats.distanceCount
            ? formatActivityDistance(stats.distanceMiles, sport, null, stats.distanceMiles.toFixed(2)) : "—"}
            note={stats.distanceCount ? "Distance " + coverage(stats.distanceCount) : "No distances logged"} />}
      {stats.floorCount > 0 && <Metric label="Total floors" value={stats.floors.toLocaleString("en-US")}
        note={"Floors " + coverage(stats.floorCount)} />}
      {stats.stepCount > 0 && <Metric label="Total steps" value={stats.steps.toLocaleString("en-US")}
        note={"Steps " + coverage(stats.stepCount)} />}
    </div>
    {frame.truncated && <p className="text-xs text-muted-foreground">Graph shows the last 5 years.</p>}
    {sport === "track" && <TrackProgress sessions={query.data} range={frame.range} />}
    {stats.bySport.length > 1 && <Card>
      <CardContent className="p-4">
        <h3 id="by-sport" className="mb-2 font-semibold">{sport === "sports" ? "By sport" : "By type"}</h3>
        <ul aria-labelledby="by-sport" className="divide-y text-sm">
          {stats.bySport.map(({ label, sessions, seconds }) =>
            <li key={label} className="flex items-center justify-between gap-3 py-2 last:pb-0">
              <span className="min-w-0 break-words font-medium">{label}</span>
              <span className="shrink-0 text-muted-foreground">
                <span className="font-mono tabular-nums">{sessions}</span> {sessions === 1 ? "session" : "sessions"} ·{" "}
                <span className="font-mono tabular-nums text-foreground">{formatWorkoutDuration(seconds)}</span>
              </span>
            </li>)}
        </ul>
      </CardContent>
    </Card>}
    {charts(<WeeklyVolume embedded={endurance} sport={sport} actuals={stats.weeks.map(w => ({
      week: w.week, minutes: w.seconds / 60, sessions: w.sessions, miles: w.distanceMiles,
    }))} />, endurance && <EnduranceSlide sport={sport} sessions={query.data} frame={frame}
      preferredUnit={unit} onUnit={setUnit} />)}
  </>
}
