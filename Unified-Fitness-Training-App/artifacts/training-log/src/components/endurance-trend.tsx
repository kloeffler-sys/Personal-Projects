import { useWeekStartsOn } from "@/hooks/use-week-starts-on"
import type { TrainingActivity } from "@workspace/api-client-react"
import { formatActivityDistance } from "@workspace/planning"
import { EditSessionLink } from "@/components/edit-session-link"
import { RatePlot, RateRow, RateTrend, shortDate } from "@/components/weekly-rate"
import { enduranceAxis, enduranceTrend, sessionRate } from "@/lib/endurance-trend"
import type { timeframe } from "@/lib/timeframe"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { activityHref } from "@/workout/history"
import { SportIcon } from "@/workout/shared"
import { cn } from "@/lib/utils"

type PoolUnit = "yd" | "m"
const clock = (seconds: number) => formatWorkoutDuration(Math.round(seconds))

export function EnduranceSlide({ sessions, sport, frame, preferredUnit, onUnit }: {
  sessions: TrainingActivity[]; sport: "cycling" | "swimming"; frame: ReturnType<typeof timeframe>
  preferredUnit?: PoolUnit; onUnit: (unit: PoolUnit) => void
}) {
  const firstDay = useWeekStartsOn()
  const { weeks, range: { dateTo: today } } = frame
  const bike = sport === "cycling"
  const noun = bike ? "ride" : "swim"
  const { weeks: points, unit, trend, omitted } = enduranceTrend(sessions, sport, weeks, today, preferredUnit, firstDay)
  const rate = (value: number, displayUnit = unit) =>
    bike ? value.toFixed(1) + " mph" : clock(value) + " /100 " + displayUnit
  const distance = (value: number) => bike ? formatActivityDistance(value, sport) : Math.round(value).toLocaleString() + " " + unit
  const mixed = !bike && points.some(w => w.sessions.some(s => (s.distanceUnit ?? "yd") !== unit))
  return <section className="min-w-0 space-y-3 p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-lg font-bold">
        <SportIcon sport={sport} className="size-8" />{bike ? "Average speed" : "Average pace"}
      </h3>
      {bike ? <span className="text-sm font-medium text-muted-foreground">mph</span> :
        <div role="group" aria-label="Swim pace unit" className="flex rounded-lg bg-muted p-0.5">
          {(["yd", "m"] as const).map(u => <button key={u} type="button" aria-pressed={unit === u}
            className={cn("h-11 rounded-md px-2 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-primary",
              unit === u ? "bg-card text-action-selected shadow-sm" : "text-muted-foreground")}
            onClick={() => onUnit(u)}>100 {u}</button>)}
        </div>}
    </div>
    {points.some(w => w.value != null) ? <>
      <RateTrend trend={trend} latest={trend ? rate(trend.latest) : undefined}
        difference={trend ? (bike ? trend.difference.toFixed(1) + " mph" : Math.round(trend.difference) + " sec") : undefined} />
      <RatePlot key={weeks + unit} metric={bike ? "speed" : "pace"}
        axis={enduranceAxis(points, sport)} tick={bike ? value => String(Number(value.toFixed(1))) : clock}
        weeks={points.map(w => ({
          week: w.week, value: w.value,
          stats: w.value == null ? "No " + noun + "s with distance and time" :
            [rate(w.value), distance(w.distance), w.sessions.length + " " + noun + (w.sessions.length === 1 ? "" : "s")].join(" · "),
        }))}>
        {index => points[index].sessions.map(s => {
          const original = s.distanceUnit ?? "yd"
          return <RateRow long={weeks > 52} key={s.id} href={activityHref("activity", s.id)} date={s.date}
            distance={formatActivityDistance(s.distanceMiles!, sport, null, undefined, s.distanceUnit)}
            rate={rate(sessionRate(s, original)!, original)} />
        })}
      </RatePlot>
      {mixed && <p className="text-sm text-muted-foreground">The graph converts all swims to {unit === "m" ? "meters" : "yards"}. Each swim below the graph keeps its logged unit.</p>}
    </> : <p role="status" className="py-12 text-center text-sm text-muted-foreground">
      No {noun}s with distance and time {frame.truncated ? "in the last 5 years" : frame.emptySuffix}.
    </p>}
    {!!omitted.length && <div className="border-t pt-3 text-sm text-muted-foreground">
      <p>{omitted.length} {noun}{omitted.length === 1 ? "" : "s"} left out. Add distance and time to include {omitted.length === 1 ? "it" : "them"}.</p>
      <ul>{omitted.map(s => <li key={s.id} className="flex items-center justify-between">
        {shortDate(s.date, weeks > 52)}<EditSessionLink kind="activity" id={s.id} />
      </li>)}</ul>
    </div>}
  </section>
}
