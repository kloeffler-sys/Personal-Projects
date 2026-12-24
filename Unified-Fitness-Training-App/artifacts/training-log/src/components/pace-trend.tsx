import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react"
import { getListRunsQueryKey, useListRuns, type Run } from "@workspace/api-client-react"
import { Link } from "wouter"
import { ChevronRight } from "lucide-react"
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts"
import { EditSessionLink } from "@/components/edit-session-link"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { activityRange } from "@/lib/dashboard-activities"
import { paceAxis, paceTrend, type PaceComparison, type PaceWeek } from "@/lib/pace-trend"
import { localDateInput, trainingDate } from "@/lib/training"
import { formatPace } from "@/lib/utils"
import { activityHref } from "@/workout/history"
import { selectStyle, SportIcon } from "@/workout/shared"

export type PaceFilters = { type?: string | null; includeTreadmill: boolean }

const dateLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })
const shortDate = (day: string) => dateLabel.format(trainingDate(day))
const distance = (miles: number) => miles.toLocaleString(undefined, { maximumFractionDigits: 3 }) + " mi"

function Trend({ trend }: { trend: PaceComparison | null }) {
  if (!trend) return <p className="text-sm text-muted-foreground">Log a few more weeks to see a trend.</p>
  const { latest, weeks, change, seconds } = trend
  return <p className="text-sm leading-relaxed">
    <strong className="whitespace-nowrap font-mono tabular-nums">{formatPace(latest)}</strong> over the last {weeks} weeks,{" "}
    {change === "same" ? "about the same as" : <>
      <span className={change === "faster" ? "font-semibold text-success-foreground" : undefined}>{seconds} sec {change}</span> than
    </>} your first {weeks} weeks.
  </p>
}

function weekLabel(point: PaceWeek, current: boolean) {
  return "Week of " + shortDate(point.week) + (current ? " so far" : "")
}

function weekStats(point: PaceWeek) {
  if (point.pace == null) return "No matching runs"
  const count = point.runs.length
  return [formatPace(point.pace), distance(point.miles), count + (count === 1 ? " run" : " runs")].join(" · ")
}

function RunRow({ run, showType }: { run: Run; showType: boolean }) {
  return <li>
    <Link href={activityHref("run", run.id)}
      className="flex min-h-11 items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary">
      <span className="min-w-0 flex-1">
        {shortDate(run.date)}
        {(showType || run.treadmill) && <span className="block break-words text-xs text-muted-foreground">
          {[showType && run.type, run.treadmill && "Treadmill"].filter(Boolean).join(" · ")}
        </span>}
      </span>
      <span className="font-mono tabular-nums">{distance(run.distanceMiles)}</span>
      <span className="w-20 text-right font-mono tabular-nums">{formatPace(run.durationSeconds / run.distanceMiles / 60)}</span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  </li>
}

const axisWidth = 46
const rightMargin = 20
const actual = "var(--plot-actual)"
const muted = "hsl(var(--muted-foreground))"

function PacePlot({ weeks, showType }: { weeks: PaceWeek[]; showType: boolean }) {
  const last = weeks.length - 1
  const [selected, setSelected] = useState(() => weeks.findLastIndex(w => w.pace != null))
  const [hover, setHover] = useState<number | null>(null)
  const press = useRef<{ x: number; y: number } | null>(null)
  const description = useId()
  const { min, max, ticks } = paceAxis(weeks)
  const point = weeks[selected]
  const summaries = weeks.map((week, i) => weekLabel(week, i === last) + " · " + weekStats(week))

  // Map taps to the same evenly spaced Monday positions as the category axis.
  // Leave drags to Embla and vertical movement to the scrolling page.
  function indexAt(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const fraction = (event.clientX - box.left - axisWidth) / (box.width - axisWidth - rightMargin)
    return Math.max(0, Math.min(last, Math.round(fraction * last)))
  }

  return <>
    <div>
      <p className="text-xs font-medium text-muted-foreground">Faster ↑</p>
      <p className="sr-only" id={description}>Higher is faster. {summaries.join(". ")}.</p>
      <div className="relative h-64 w-full min-w-0 cursor-crosshair rounded-sm focus-visible:ring-2 focus-visible:ring-primary sm:h-[280px]"
        role="slider" aria-label="Week for average pace" aria-describedby={description} tabIndex={0}
        aria-valuemin={1} aria-valuemax={weeks.length} aria-valuenow={selected + 1} aria-valuetext={summaries[selected]}
        onKeyDown={event => {
          const keys: Record<string, number> = {
            ArrowLeft: selected - 1, ArrowDown: selected - 1, ArrowRight: selected + 1, ArrowUp: selected + 1,
            Home: 0, End: last, Escape: selected,
          }
          if (!Object.hasOwn(keys, event.key)) return
          event.preventDefault()
          setHover(null)
          setSelected(Math.max(0, Math.min(last, keys[event.key])))
        }}
        onPointerDown={event => {
          setHover(null)
          press.current = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY } : null
        }}
        onPointerMove={event => {
          const start = press.current
          if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) press.current = null
          if (event.pointerType === "mouse" && !event.buttons) setHover(indexAt(event))
        }}
        onPointerUp={event => {
          if (press.current) setSelected(indexAt(event))
          press.current = null
        }}
        onPointerCancel={() => { press.current = null }}
        onBlur={() => setHover(null)}
        onPointerLeave={() => { press.current = null; setHover(null) }}>
        <div className="pointer-events-none h-full" aria-hidden>
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart className="font-mono tabular-nums" data={weeks}
              margin={{ top: 12, right: rightMargin, bottom: 6, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="week" interval="preserveStartEnd" stroke={muted} fontSize={11} minTickGap={18} tickMargin={8} tickFormatter={shortDate} />
              <YAxis reversed stroke={muted} fontSize={11} width={axisWidth} domain={[min, max]} ticks={ticks}
                tickFormatter={value => formatPace(value).split(" ")[0]} />
              <ReferenceLine x={weeks[hover ?? selected].week} stroke={muted} strokeOpacity={0.6} strokeDasharray="3 3" />
              {/* The solid series covers the dashed guide except across gaps. */}
              <Line dataKey="pace" connectNulls stroke={muted} strokeWidth={1.25} strokeDasharray="4 4"
                dot={false} isAnimationActive={false} />
              <Line dataKey="pace" stroke={actual} strokeWidth={2.5} dot={{ r: 3, fill: actual, strokeWidth: 0 }}
                isAnimationActive={false} />
              {point.pace != null && <ReferenceDot x={point.week} y={point.pace} r={5} fill={actual} stroke="hsl(var(--card))" strokeWidth={2} />}
            </LineChart>
          </ResponsiveContainer>
        </div>
        {hover != null && <div role="tooltip"
          className="pointer-events-none absolute top-1 max-w-full rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-lg"
          style={hover > last / 2 ? { left: 0 } : { right: 0 }}>{summaries[hover]}</div>}
      </div>
    </div>
    <div className="border-t pt-3">
      <h4 className="text-sm font-semibold" aria-live="polite">
        {weekLabel(point, selected === last)}<span className="hidden sm:inline"> · </span>
        <span className="block font-mono tabular-nums sm:inline">{weekStats(point)}</span>
      </h4>
      <ul className="mt-1 divide-y divide-border/60">
        {point.runs.map(run => <RunRow key={run.id} run={run} showType={showType} />)}
      </ul>
    </div>
  </>
}

function emptyMessage(type: string | null, weeks: number, treadmillOnly: boolean, omitted: boolean) {
  const label = type?.toLowerCase().replace(/ run$/, "")
  const runs = (label ? label + " " : "") + "runs"
  if (omitted) return "No " + runs + " to chart. Check the entries below."
  return "No " + (treadmillOnly ? "outdoor " : "") + runs + " in the last " + weeks + " weeks."
}

function Notes({ type, other, omitted, chooseOther }: {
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
        <span>{shortDate(run.date)} · {distance(run.distanceMiles)} · {formatPace(run.durationSeconds / run.distanceMiles / 60)}</span>
        <EditSessionLink kind="run" id={run.id} />
      </li>)}</ul>
    </>}
  </div>
}

export function PaceSlide({ weeks, filters, onChange }: {
  weeks: number; filters: PaceFilters; onChange: (filters: PaceFilters) => void
}) {
  const today = localDateInput()
  const range = activityRange(today, weeks)
  const { data: runs, isError, refetch } = useListRuns(range, {
    query: { queryKey: getListRunsQueryKey(range), retry: false },
  })
  const { includeTreadmill } = filters
  const type = filters.type === undefined ? (runs?.some(run => run.type === "Easy") ? "Easy" : null) : filters.type
  // Resolve the initial selection once. A later range can legitimately have zero runs of that type.
  useEffect(() => {
    if (runs && filters.type === undefined) onChange({ ...filters, type })
  }, [runs, filters, type, onChange])
  const data = useMemo(() => paceTrend(runs ?? [], weeks, today, type, includeTreadmill),
    [runs, weeks, today, type, includeTreadmill])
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
      <Trend trend={data.trend} />
      <PacePlot key={JSON.stringify([weeks, type, includeTreadmill])} weeks={data.weeks} showType={type === null} />
    </> : <p className="py-12 text-center text-sm text-muted-foreground" role="status">
      {emptyMessage(type, weeks, data.hasTreadmill && !includeTreadmill, !!data.omitted.length)}
    </p>}
    <Notes type={type} other={data.types.find(t => t.type === "Other")?.count ?? 0}
      omitted={data.omitted} chooseOther={() => choose("Other")} />
  </section>
}
