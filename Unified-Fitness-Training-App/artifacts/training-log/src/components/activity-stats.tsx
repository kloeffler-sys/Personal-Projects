import { getListTrainingActivitiesQueryKey, useListTrainingActivities } from "@workspace/api-client-react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { activityRange, type ActivityType } from "@/lib/dashboard-activities"
import { chartLabels } from "@/lib/dashboard-settings"
import { activityRecords, swimPaceSeconds, weeklyStats } from "@/lib/activity-stats"
import { localDateInput, trainingDate } from "@/lib/training"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { SportIcon } from "@/workout/shared"

export function StatsError({ retry }: { retry: () => void }) {
  return <div role="alert" className="space-y-3 rounded-xl border border-border p-6 text-center">
    <p className="text-sm text-muted-foreground">Couldn’t load your stats. Check your connection and try again.</p>
    <Button type="button" variant="outline" onClick={retry}>Retry</Button>
  </div>
}

function EmptyStats({ sport, weeks }: { sport: ActivityType; weeks?: number }) {
  return <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">
    <SportIcon sport={sport} />
    <p>No {chartLabels[sport]} sessions logged {weeks ? `in the last ${weeks} weeks` : "yet"}.</p>
  </div>
}

function Metric({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return <Card className="min-w-0">
    <CardContent className="p-4">
      <h3 className="text-sm font-medium text-muted-foreground">{label}</h3>
      <p className="mt-2 break-words font-mono text-2xl font-bold tracking-tight">{value}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </CardContent>
  </Card>
}

function formatDate(date: string) {
  return trainingDate(date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

function durationTick(seconds: number) {
  return seconds < 60 ? `${seconds}s` : `${Number((seconds / 60).toFixed(1))} min`
}

export function ActivityTrends({ sport, weeks }: { sport: ActivityType; weeks: number }) {
  const range = activityRange(localDateInput(), weeks)
  const query = useListTrainingActivities(range, {
    query: { queryKey: getListTrainingActivitiesQueryKey(range), staleTime: 60_000 },
  })
  if (query.isError) return <StatsError retry={() => query.refetch()} />
  if (!query.data) return <Skeleton className="h-72" />
  const stats = weeklyStats(query.data, sport, weeks, range.dateTo)
  if (!stats.sessionCount) return <EmptyStats sport={sport} weeks={weeks} />
  const sauna = sport === "sauna"
  return <>
    <div className="grid gap-3 sm:grid-cols-3">
      <Metric label="Sessions" value={stats.sessionCount} note={`Last ${weeks} weeks`} />
      <Metric label="Total time" value={formatWorkoutDuration(stats.totalSeconds)} note={stats.totalSeconds >= 3600 ? "hr : min : sec" : "min : sec"} />
      {sauna
        ? <Metric label="Weeks logged" value={stats.weeks.filter(w => w.sessions).length} />
        : <Metric label="Total distance" value={stats.distanceCount ? `${stats.distanceMiles.toFixed(2)} mi` : "—"}
            note={stats.distanceCount ? `Distance in ${stats.distanceCount} of ${stats.sessionCount} sessions` : "No distances logged"} />}
    </div>
    <Card>
      <CardContent className="space-y-5 p-4 sm:p-6">
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <SportIcon sport={sport} className="size-8" />{sauna ? "Weekly sessions" : "Weekly duration"}
        </h3>
        <div className="h-[280px]" aria-label={`${chartLabels[sport]} by week for the last ${weeks} weeks`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={stats.weeks}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="week" stroke="hsl(var(--muted-foreground))" fontSize={12} minTickGap={20} tickMargin={8}
                tickFormatter={date => trainingDate(date).toLocaleDateString(undefined, { month: "short", day: "numeric" })} />
              <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} width={sauna ? 30 : 65}
                allowDecimals={false} tickFormatter={sauna ? undefined : durationTick} />
              <Tooltip cursor={{ fill: "hsl(var(--muted) / 0.3)" }}
                contentStyle={{ background: "hsl(var(--popover))", borderColor: "hsl(var(--border))", borderRadius: 8, fontSize: 13 }}
                labelFormatter={week => `Week of ${formatDate(week)}`}
                formatter={value => sauna ? String(value) : formatWorkoutDuration(Number(value))} />
              <Bar dataKey={sauna ? "sessions" : "seconds"} name={sauna ? "Sessions" : "Duration"}
                fill="hsl(var(--primary))" maxBarSize={52} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  </>
}

export function ActivityRecords({ sport }: { sport: ActivityType }) {
  const query = useListTrainingActivities(undefined, {
    query: { queryKey: getListTrainingActivitiesQueryKey(), staleTime: 60_000 },
  })
  if (query.isError) return <StatsError retry={() => query.refetch()} />
  if (!query.data) return <Skeleton className="h-48" />
  const { sessionCount, latestDate, saunaWeeks, duration, distance, speed } = activityRecords(query.data, sport)
  if (!sessionCount) return <EmptyStats sport={sport} />
  if (sport === "sauna") return <section className="space-y-4">
    <h2 className="text-lg font-semibold">Sauna history</h2>
    <div className="grid gap-3 sm:grid-cols-3">
      <Metric label="Sessions logged" value={sessionCount} />
      <Metric label="Weeks logged" value={saunaWeeks} />
      <Metric label="Last session" value={formatDate(latestDate)} />
    </div>
    <p className="text-sm text-muted-foreground">Sauna sessions are tracked for recovery. Time in the heat isn’t ranked.</p>
  </section>
  return <section className="space-y-4">
    <h2 className="text-lg font-semibold">{chartLabels[sport]} records</h2>
    <div className="grid gap-3 sm:grid-cols-3">
      {duration && <Metric label="Longest duration" value={formatWorkoutDuration(duration.value)} note={formatDate(duration.date)} />}
      <Metric label="Farthest distance" value={distance ? `${distance.value.toFixed(2)} mi` : "—"} note={distance ? formatDate(distance.date) : undefined} />
      <Metric label={sport === "swimming" ? "Best average pace" : "Best average speed"}
        value={!speed ? "—" : sport === "swimming"
          ? `${formatWorkoutDuration(swimPaceSeconds(speed.value))} /100 yd`
          : `${speed.value.toFixed(2)} mph`}
        note={speed ? formatDate(speed.date) : undefined} />
    </div>
    <p className="text-sm text-muted-foreground">
      {distance ? "Averages use the full duration of each session with a recorded distance." : "Include a distance when logging a session to see the other records."}
    </p>
  </section>
}
