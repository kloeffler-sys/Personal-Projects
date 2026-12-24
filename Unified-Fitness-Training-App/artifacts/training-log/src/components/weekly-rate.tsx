import { useId, useRef, useState, type PointerEvent, type ReactNode } from "react"
import { Link } from "wouter"
import { ChevronRight } from "lucide-react"
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts"
import { axisDate, shortDate } from "@/lib/progress-plot"
import { WeeklyDot } from "@/components/weekly-dot"

export { shortDate }

export function RateTrend({ trend, latest, difference }: {
  trend: { change: "faster" | "slower" | "same"; weeks: number } | null
  latest?: string; difference?: string
}) {
  if (!trend) return <p className="text-sm text-muted-foreground">Log a few more weeks to see a trend.</p>
  const { weeks, change } = trend
  return <p className="text-sm leading-relaxed">
    <strong className="whitespace-nowrap font-mono tabular-nums">{latest}</strong> over the last {weeks} weeks,{" "}
    {change === "same" ? "about the same as" : <>
      <span className={change === "faster" ? "font-semibold text-success-foreground" : undefined}>{difference} {change}</span> than
    </>} your first {weeks} weeks.
  </p>
}


type Point = { week: string; value: number | null; stats: string }

function weekLabel(point: Point, current: boolean, long: boolean) {
  return "Week of " + shortDate(point.week, long) + (current ? " so far" : "")
}


export function RateRow({ href, date, detail, distance, rate, long }: {
  href: string; date: string; detail?: string; distance: string; rate: string; long?: boolean
}) {
  return <li>
    <Link href={href}
      className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary">
      <span className="min-w-12 flex-1">
        {shortDate(date, long)}
        {detail && <span className="block break-words text-xs text-muted-foreground">{detail}</span>}
      </span>
      <span className="font-mono tabular-nums">{distance}</span>
      <span className="min-w-20 text-right font-mono tabular-nums">{rate}</span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  </li>
}

const axisWidth = 46
const rightMargin = 20
const actual = "var(--plot-actual)"
const muted = "hsl(var(--muted-foreground))"

export function RatePlot({ weeks, axis, metric, tick, children }: {
  weeks: Point[]
  axis: { min: number; max: number; ticks: number[] }
  metric: "pace" | "speed"
  tick: (value: number) => string
  children: (index: number) => ReactNode
}) {
  const long = weeks.length > 52
  const last = weeks.length - 1
  const [selected, setSelected] = useState(() => weeks.findLastIndex(w => w.value != null))
  const [hover, setHover] = useState<number | null>(null)
  const press = useRef<{ x: number; y: number } | null>(null)
  const description = useId()
  const { min, max, ticks } = axis
  const point = weeks[selected]
  const summaries = weeks.map((week, i) => weekLabel(week, i === last, long) + " · " + week.stats)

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
        role="slider" aria-label={"Week for average " + metric} aria-describedby={description} tabIndex={0}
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
              <XAxis dataKey="week" interval="preserveStartEnd" stroke={muted} fontSize={11} minTickGap={18} tickMargin={8} tickFormatter={date => axisDate(date, long)} />
              <YAxis reversed={metric === "pace"} stroke={muted} fontSize={11} width={axisWidth} domain={[min, max]} ticks={ticks}
                tickFormatter={tick} />
              <ReferenceLine x={weeks[hover ?? selected].week} stroke={muted} strokeOpacity={0.6} strokeDasharray="3 3" />
              {/* The solid series covers the dashed guide except across gaps. */}
              <Line dataKey="value" connectNulls stroke={muted} strokeWidth={1.25} strokeDasharray="4 4"
                dot={false} isAnimationActive={false} />
              <Line dataKey="value" stroke={actual} strokeWidth={2.5} dot={<WeeklyDot series={weeks.map(w => w.value)} />}
                isAnimationActive={false} />
              {point.value != null && <ReferenceDot x={point.week} y={point.value} r={5} fill={actual} stroke="hsl(var(--card))" strokeWidth={2} />}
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
        {weekLabel(point, selected === last, long)}<span className="hidden sm:inline"> · </span>
        <span className="block font-mono tabular-nums sm:inline">{point.stats}</span>
      </h4>
      <ul className="mt-1 divide-y divide-border/60">
        {children(selected)}
      </ul>
    </div>
  </>
}
