import { getListTrainingActivitiesQueryKey, useListTrainingActivities } from "@workspace/api-client-react"
import { formatActivityDistance } from "@workspace/planning"
import { WeeklyVolume } from "@/components/weekly-volume"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { activityRange, type ActivityType } from "@/lib/dashboard-activities"
import { chartLabels } from "@/lib/dashboard-settings"
import { activityRecords, swimPaceSeconds, weeklyStats, type RecordActivity } from "@/lib/activity-stats"
import { hasActivityDistance } from "@/lib/edit-session"
import { localDateInput, trainingDate } from "@/lib/training"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { SportIcon } from "@/workout/shared"

export function StatsError({ retry }: { retry: () => void }) {
  return <div role="alert" className="space-y-3 rounded-xl border border-border p-6 text-center">
    <p className="text-sm text-muted-foreground">Couldn’t load your stats. Check your connection and try again.</p>
    <Button type="button" variant="outline" onClick={retry}>Retry</Button>
  </div>
}

function EmptyStats({ sport }: { sport: ActivityType }) {
  return <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">
    <SportIcon sport={sport} />
    <p>No {chartLabels[sport]} sessions logged yet.</p>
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

function formatRecordSpeed(sport: RecordActivity, speed: number) {
  if (sport === "rowing") return `${formatWorkoutDuration(Math.round(500 / speed))} /500 m`
  if (sport === "swimming") return `${formatWorkoutDuration(swimPaceSeconds(speed))} /100 yd`
  return `${speed.toFixed(2)} mph`
}

export function ActivityTrends({ sport, weeks }: { sport: ActivityType; weeks: number }) {
  const range = activityRange(localDateInput(), weeks)
  const query = useListTrainingActivities(range, {
    query: { queryKey: getListTrainingActivitiesQueryKey(range), staleTime: 60_000 },
  })
  if (query.isError) return <StatsError retry={() => query.refetch()} />
  if (!query.data) return <Skeleton className="h-72" />
  const stats = weeklyStats(query.data, sport, weeks, range.dateTo)
  const coverage = (count: number) => `in ${count} of ${stats.sessionCount} ${stats.sessionCount === 1 ? "session" : "sessions"}`
  return <>
    <div className="grid gap-3 sm:grid-cols-3">
      <Metric label="Sessions" value={stats.sessionCount} note={`Last ${weeks} weeks`} />
      <Metric label="Total time" value={formatWorkoutDuration(stats.totalSeconds)} note={stats.totalSeconds >= 3600 ? "hr : min : sec" : "min : sec"} />
      {!hasActivityDistance(sport)
        ? <Metric label="Weeks logged" value={stats.weeks.filter(w => w.sessions).length} />
        : <Metric label="Total distance" value={stats.distanceCount
            ? formatActivityDistance(stats.distanceMiles, sport, null, stats.distanceMiles.toFixed(2)) : "—"}
            note={stats.distanceCount ? "Distance " + coverage(stats.distanceCount) : "No distances logged"} />}
      {stats.floorCount > 0 && <Metric label="Total floors" value={stats.floors.toLocaleString("en-US")}
        note={"Floors " + coverage(stats.floorCount)} />}
      {stats.stepCount > 0 && <Metric label="Total steps" value={stats.steps.toLocaleString("en-US")}
        note={"Steps " + coverage(stats.stepCount)} />}
    </div>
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
    <WeeklyVolume sport={sport} actuals={stats.weeks.map(w => ({
      week: w.week, minutes: w.seconds / 60, sessions: w.sessions, miles: w.distanceMiles,
    }))} />
  </>
}

export function ActivityRecords({ sport }: { sport: RecordActivity }) {
  const query = useListTrainingActivities(undefined, {
    query: { queryKey: getListTrainingActivitiesQueryKey(), staleTime: 60_000 },
  })
  if (query.isError) return <StatsError retry={() => query.refetch()} />
  if (!query.data) return <Skeleton className="h-48" />
  const { sessionCount, duration, distance, speed, floors, steps, heaviestRuck } = activityRecords(query.data, sport)
  if (!sessionCount) return <EmptyStats sport={sport} />
  return <section className="space-y-4">
    <h2 className="text-lg font-semibold">{chartLabels[sport]} records</h2>
    <div className="grid gap-3 sm:grid-cols-3">
      {duration && <Metric label="Longest duration" value={formatWorkoutDuration(duration.value)} note={formatDate(duration.date)} />}
      <Metric label="Farthest distance" value={distance ? formatActivityDistance(distance.value, sport, null, distance.value.toFixed(2)) : "—"}
        note={distance ? formatDate(distance.date) : undefined} />
      <Metric label={sport === "swimming" || sport === "rowing" ? "Best average pace" : "Best average speed"}
        value={speed ? formatRecordSpeed(sport, speed.value) : "—"}
        note={speed ? formatDate(speed.date) : undefined} />
      {heaviestRuck && <Metric label="Heaviest ruck" value={heaviestRuck.value + " lb"} note={formatDate(heaviestRuck.date)} />}
      {floors && <Metric label="Most floors" value={floors.value.toLocaleString("en-US")} note={formatDate(floors.date)} />}
      {steps && <Metric label="Most steps" value={steps.value.toLocaleString("en-US")} note={formatDate(steps.date)} />}
    </div>
    <p className="text-sm text-muted-foreground">
      {sport === "skiing" ? "Distance and speed records exclude SkiErg sessions." :
        distance ? "Averages use the full duration of each session with a recorded distance." : "Include a distance when logging a session to see the other records."}
    </p>
  </section>
}
