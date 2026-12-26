import { useWeekStartsOn } from "@/hooks/use-week-starts-on"
import { useEffect, useMemo } from "react"
import { getListRunsQueryKey, useListRuns, type Run } from "@workspace/api-client-react"
import { RatePlot, RateRow, RateTrend, shortDate } from "@/components/weekly-rate"
import { EditSessionLink } from "@/components/edit-session-link"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { timeframe, type Timeframe } from "@/lib/timeframe"
import { paceAxis, paceTrend, type PaceWeek } from "@/lib/pace-trend"
import { useToday } from "@/hooks/use-today"
import { formatPace } from "@/lib/utils"
import { activityHref } from "@/workout/history"
import { selectStyle, SportIcon } from "@/workout/shared"

export type PaceFilters = { type?: string | null; includeTreadmill: boolean }

const distance = (miles: number) => miles.toLocaleString(undefined, { maximumFractionDigits: 3 }) + " mi"

function weekStats(point: PaceWeek) {
  if (point.pace == null) return "No matching runs"
  const count = point.runs.length
  return [formatPace(point.pace), distance(point.miles), count + (count === 1 ? " run" : " runs")].join(" · ")
}

function emptyMessage(type: string | null, suffix: string, treadmillOnly: boolean, omitted: boolean) {
  const label = type?.toLowerCase().replace(/ run$/, "")
  const runs = (label ? label + " " : "") + "runs"
  if (omitted) return "No " + runs + " to chart. Check the entries below."
  return "No " + (treadmillOnly ? "outdoor " : "") + runs + " " + suffix + "."
}

function Notes({ type, other, omitted, chooseOther, long }: {
  long: boolean
  type: string | null; other: number; omitted: Run[]; chooseOther: () => void
}) {
  const note = type === null ? "Mixes easy and hard days. Pick a run type for a fairer comparison."
    : type === "Interval" ? "Includes warm-ups and recovery, so it reads slower than your reps."
    : type === "Race" ? "Shorter races are faster, so compare similar distances." : null
  const showOther = type !== null && type !== "Other" && other > 0
  if (!note && !showOther && !omitted.length) return null
  return <div className="space-y-2 border-t pt-2 text-sm text-muted-foreground">
    {note && <p>{note}</p>}
    {showOther && <button type="button" className="min-h-11 text-left font-medium text-primary underline underline-offset-4" onClick={chooseOther}>
      {other === 1 ? "1 run is marked Other and isn't included." : other + " runs are marked Other and aren't included."}
    </button>}
    {omitted.length > 0 && <>
      <p>{omitted.length === 1 ? "1 run left out. Check its distance or time." :
        omitted.length + " runs left out. Check their distances or times."}</p>
      <ul>{omitted.map(run => <li key={run.id} className="flex flex-wrap items-center justify-between gap-x-2">
        <span>{shortDate(run.date, long)} · {distance(run.distanceMiles)} · {formatPace(run.durationSeconds / run.distanceMiles / 60)}</span>
        <EditSessionLink kind="run" id={run.id} />
      </li>)}</ul>
    </>}
  </div>
}

export function PaceSlide({ period, weeks, filters, onChange }: {
  period: Timeframe
  weeks: number; filters: PaceFilters; onChange: (filters: PaceFilters) => void
}) {
  const today = useToday()
  const firstDay = useWeekStartsOn()
  const { request, emptySuffix, allTime } = timeframe(period, today, undefined, undefined, firstDay)
  const { data: runs, isError, refetch } = useListRuns(request, {
    query: { queryKey: getListRunsQueryKey(request), retry: false },
  })
  const { includeTreadmill } = filters
  const type = filters.type === undefined ? (runs?.some(run => run.type === "Easy") ? "Easy" : null) : filters.type
  // Resolve the initial selection once. A later range can legitimately have zero runs of that type.
  useEffect(() => {
    if (runs && filters.type === undefined) onChange({ ...filters, type })
  }, [runs, filters, type, onChange])
  const data = useMemo(() => paceTrend(runs ?? [], weeks, today, type, includeTreadmill, allTime, firstDay),
    [runs, weeks, today, type, includeTreadmill, allTime, firstDay])
  const choose = (type: string | null) => onChange({ ...filters, type })
  if (isError) return <div role="alert" className="space-y-3 p-6 text-center">
    <p>Couldn’t load average pace.</p>
    <Button variant="outline" onClick={() => refetch()}>Try again</Button>
  </div>
  if (!runs) return <Skeleton className="h-[540px] w-full" />

  return <section className="min-w-0 space-y-3 p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-lg font-bold"><SportIcon sport="run" className="size-8" />Average pace</h3>
      <select aria-label="Run type" className={selectStyle + " min-w-0 max-w-full truncate text-base sm:text-sm"}
        value={type ?? ""} onChange={event => choose(event.target.value || null)}>
        <option value="">All runs ({data.total})</option>
        {data.types.map(item => <option key={item.type} value={item.type}>{item.type} ({item.count})</option>)}
        {type && !data.types.some(item => item.type === type) && <option value={type}>{type} (0)</option>}
      </select>
    </div>
    {data.hasTreadmill && <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm sm:justify-start">
      Include treadmill <Switch checked={includeTreadmill} onCheckedChange={value => onChange({ ...filters, includeTreadmill: value })} />
    </label>}
    {data.weeks.some(w => w.pace != null) ? <>
      <RateTrend trend={data.trend} latest={formatPace(data.trend?.latest)} difference={data.trend?.seconds + " sec"} />
      <RatePlot key={JSON.stringify([weeks, type, includeTreadmill])} metric="pace"
        weeks={data.weeks.map(w => ({ week: w.week, value: w.pace, stats: weekStats(w) }))}
        axis={paceAxis(data.weeks)} tick={value => formatPace(value).split(" ")[0]}>
        {index => data.weeks[index].runs.map(run =>
          <RateRow long={weeks > 52} key={run.id} href={activityHref("run", run.id)} date={run.date}
            detail={[type === null && run.type, run.treadmill && "Treadmill"].filter(Boolean).join(" · ")}
            distance={distance(run.distanceMiles)} rate={formatPace(run.durationSeconds / run.distanceMiles / 60)} />)}
      </RatePlot>
    </> : <p className="py-12 text-center text-sm text-muted-foreground" role="status">
      {emptyMessage(type, data.truncated ? "in the last 5 years" : emptySuffix, data.hasTreadmill && !includeTreadmill, !!data.omitted.length)}
    </p>}
    <Notes long={weeks > 52} type={type} other={data.types.find(t => t.type === "Other")?.count ?? 0}
      omitted={data.omitted} chooseOther={() => choose("Other")} />
  </section>
}
