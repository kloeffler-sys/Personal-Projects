import { memo, useMemo, useRef, useState, type PointerEvent } from "react"
import { RepeatTable } from "./workout-pattern"
import type { WorkoutDetection, WorkoutRecording, RecordingReadings } from "@workspace/devices"
import { ChevronDown } from "lucide-react"
import { formatWorkoutDuration as clock } from "@/lib/workout-duration"
import { cursorAt, distanceAxis, heightAt, plotPath, plotSeries, positionAt, unitsFor, type Series, type SportUnits } from "@/lib/recording-plot"
import { panel } from "@/workout/shared"
import { cn } from "@/lib/utils"

const Line = memo(function Line({ line, axis, readings }: { line: Series; axis: number[]; readings: RecordingReadings }) {
  const y = heightAt(line, line.average) * 2
  return <svg aria-hidden className="absolute inset-0 h-full w-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 1000 200">
    {[0, 100, 200].map(row => <path key={row} d={"M0 " + row + "h1000"} vectorEffect="non-scaling-stroke" stroke="hsl(var(--border))" />)}
    <path d={"M0 " + y + "h1000"} vectorEffect="non-scaling-stroke" stroke="currentColor" opacity=".7" strokeDasharray="4 4" />
    <path d={plotPath(line, readings, axis)} vectorEffect="non-scaling-stroke" stroke="currentColor" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
  </svg>
})

const keys = ["heartRate", "speed", "elevation", "cadence", "power"] as const
export function WorkoutGraphs({ recording, sport, distanceUnit, detection }: SportUnits & { recording: WorkoutRecording; detection?: WorkoutDetection | null }) {
  const { readings, laps, splitType } = recording
  const units = unitsFor({ sport, distanceUnit })
  const distances = useMemo(() => distanceAxis(readings), [readings])
  const lines = useMemo(() => keys.flatMap(key => {
    if (sport === "strength" && key === "speed") return []
    const line = plotSeries(recording, key, { sport, distanceUnit })
    return line ? [line] : []
  }), [recording, sport, distanceUnit])
  const [byDistance, setByDistance] = useState(false)
  const [index, setIndex] = useState<number | null>(null)
  const [lapIndex, setLapIndex] = useState<number | null>(null)
  const [repeat, setRepeat] = useState<number | null>(null)
  const section = useRef<HTMLElement>(null)
  const blocks = detection?.repeats.length ? detection.repeats : detection?.blocks ?? []
  const [all, setAll] = useState(false)
  const touch = useRef<{x: number; y: number} | null>(null)
  const axis = byDistance ? distances : readings.time
  const hasDistance = (distances.at(-1) ?? 0) > 0
  const end = axis.at(-1) ?? 0
  const label = (v: number) => byDistance ? units.distance(v) + " " + units.unit : clock(Math.round(v))
  const at = (seconds: number) => byDistance
    ? positionAt(axis, cursorAt(readings.time, seconds / (readings.time.at(-1) || 1)))
    : Math.min(100, 100 * seconds / (end || 1))
  const lap = lapIndex == null ? null : laps[lapIndex]
  const from = lap ? at(lap.start) : 0
  const to = lap ? at(laps[lapIndex! + 1]?.start ?? Math.max(lap.start + lap.duration, readings.time.at(-1) ?? 0)) : 0
  function point(e: PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    setIndex(cursorAt(axis, (e.clientX - rect.left) / rect.width))
  }
  const cursor = index == null ? "" : [clock(Math.round(readings.time[index])),
    hasDistance && readings.distance[index] != null && units.distance(distances[index]) + " " + units.unit,
    ...lines.filter(l => l.key === "heartRate" || l.key === "speed").map(line => {
      const v = line.data[index]
      return v == null ? "— " + line.unit : line.format(v) + " " + line.unit
    })].filter(Boolean).join(" · ")
  const graph = (line: Series) => {
    const v = index == null ? null : line.data[index]
    return <div key={line.key} className="space-y-3" data-graph={line.key}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{line.title}
          {line.key === "speed" && <span className="ml-2 text-xs font-normal text-muted-foreground">Smoothed</span>}
        </h3>
        <span className="text-xs text-muted-foreground">{index == null && "Avg "}
          <span className="font-mono font-semibold text-foreground">{index == null ? line.format(line.average) : v == null ? "—" : line.format(v)}</span> {line.unit}
        </span>
      </div>
      <div className={cn("ml-12 mr-1", blocks.length && "pt-3")}>
        <div tabIndex={0} role="slider" aria-label={line.title + " · " + line.low + " to " + line.high + " " + line.unit + ". Use arrow keys to move through the recording."}
          aria-valuemin={0} aria-valuemax={axis.length - 1} aria-valuenow={index ?? 0} aria-valuetext={index == null ? "Average " + line.format(line.average) + " " + line.unit : clock(Math.round(readings.time[index])) + ", " + (v == null ? "No reading" : line.format(v) + " " + line.unit)}
          className={cn("relative h-32 touch-pan-y cursor-crosshair select-none sm:h-44", line.key === "heartRate" ? "text-heart-rate" : "text-action-selected")}
          onKeyDown={e => {
            if (e.key === "Escape") { setIndex(null); return }
            if (!["Home","End","ArrowLeft","ArrowRight"].includes(e.key)) return
            e.preventDefault()
            const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowLeft" ? -1 : 1)
            setIndex(e.key === "Home" ? 0 : e.key === "End" ? axis.length - 1 : Math.max(0, Math.min(axis.length - 1, (index ?? 0) + step)))
          }}
          onPointerDown={e => {
            touch.current = { x: e.clientX, y: e.clientY }
            e.currentTarget.setPointerCapture(e.pointerId)
            if (e.pointerType === "mouse") point(e)
          }}
          onPointerMove={e => {
            if (!touch.current && e.pointerType !== "mouse") return
            if (touch.current && e.pointerType !== "mouse" && Math.abs(e.clientY - touch.current.y) > Math.abs(e.clientX - touch.current.x)) return
            point(e)
          }}
          onPointerCancel={() => { touch.current = null }}
          onPointerUp={e => { if (touch.current) point(e); touch.current = null }}>
          {[0, 0.5, 1].map(p => <span key={p} aria-hidden className="absolute right-full mr-2 -translate-y-1/2 font-mono text-[10px] text-muted-foreground"
            style={{ top: p*100 + "%" }}>{line.format(line.max - p*(line.max - line.min))}</span>)}
          {blocks.map((block,i) => {
            const left = at(block.start)
            const width = Math.max(0, at(block.start + block.duration) - left)
            return <div key={i} data-block={i} data-selected={repeat === i} aria-hidden
              className={cn("absolute inset-y-0 bg-foreground/[.06]", repeat === i && "border-x border-primary bg-primary/20")}
              style={{left:left+"%",width:width+"%"}}>
              <span className={cn("absolute left-1/2 -top-4 -translate-x-1/2 font-mono text-[10px] font-semibold text-muted-foreground",
                repeat === i && "text-action-selected")}>{i+1}</span>
            </div>
          })}
          {lap && <div data-highlight={lapIndex} className="absolute inset-y-0 border-x border-primary/50 bg-primary/10" style={{ left: from+"%", width: Math.max(0, to-from)+"%" }} />}
          <Line line={line} axis={axis} readings={readings} />
          {index != null && <div data-cursor={index} className="absolute inset-y-0 border-l border-foreground/60" style={{left: positionAt(axis,index) + "%"}}>
            {v != null && <span className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2 ring-card" style={{top: heightAt(line,v)+"%"}} />}
          </div>}
        </div>
        <div className="mt-2 flex justify-between font-mono text-[10px] text-muted-foreground">
          {[0, 0.333333, 0.666667, 1].map(p => <span key={p}>{label(end * p)}</span>)}
        </div>
      </div>
    </div>
  }
  const primary = lines.filter(l => l.key === "heartRate" || l.key === "speed")
  const more = lines.filter(l => !primary.includes(l))
  return <>
    {lines.length > 0 && <section ref={section} className={cn(panel,"space-y-5 p-4 sm:p-5")} aria-label="Workout graphs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Graphs</h2>
        {hasDistance && <div className="flex rounded-lg bg-muted p-1 text-xs font-semibold">
          {["Time","Distance"].map((axis,i) => <button key={axis} aria-pressed={byDistance === !!i} className="min-h-9 rounded-md px-3 aria-pressed:bg-card aria-pressed:text-action-selected"
            onClick={() => setByDistance(!!i)}>{axis}</button>)}
        </div>}
      </div>
      <div className="min-h-5 text-xs text-muted-foreground">
        {index == null ? "Touch a graph or use arrow keys to see readings." :
          <button onClick={() => setIndex(null)} className="text-left font-mono text-foreground" title="Clear cursor">{cursor} ×</button>}
      </div>
      {primary.map(graph)}
      {!!more.length && <details className="group space-y-5 border-t pt-3">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between text-sm font-semibold">More graphs <ChevronDown aria-hidden className="size-4 group-open:rotate-180" /></summary>
        {more.map(graph)}
      </details>}
    </section>}
    {!!detection?.repeats.length && <RepeatTable detection={detection} selected={repeat} select={i => {
      setRepeat(repeat === i ? null : i)
      setIndex(null)
      setLapIndex(null)
      if (repeat !== i) section.current?.scrollIntoView({block:"start"})
    }} />}
    {!!laps.length && <section className={cn(panel,"overflow-hidden")}>
      <h2 className="px-4 pt-4 text-lg font-semibold">{splitType === "laps" ? "Laps" : "Splits"}</h2>
      <table className="mt-2 w-full text-right font-mono text-xs tabular-nums sm:text-sm [&_td]:px-1 [&_th]:px-1 [&_td:last-child]:pr-3 [&_th:last-child]:pr-3 [&_th]:font-medium">
        <thead className="font-sans text-xs text-muted-foreground"><tr className="h-10">
          <th className="text-center">#</th><th>Distance</th><th>Time</th><th>{units.cycling ? "Speed" : "Pace"}<span className="block text-[10px]">{units.rate}</span></th><th>Avg HR</th>
        </tr></thead>
        <tbody>{laps.slice(0, all ? undefined : 10).map((l,i) => {
          const speed = l.averagePace ? 1000/l.averagePace : l.distance && l.duration ? l.distance/l.duration : null
          return <tr key={i} className={cn("h-11 cursor-pointer border-t hover:bg-muted", lapIndex === i && "bg-primary/10 text-action-selected")}
            onClick={() => { setLapIndex(lapIndex === i ? null : i); setIndex(null); setRepeat(null) }}>
            <td className="text-center"><button aria-label={"Highlight " + (splitType === "laps" ? "lap " : "split ") + (i+1)} aria-pressed={lapIndex === i} className="min-h-11 min-w-7 font-semibold">{i+1}</button></td>
            <td>{l.distance == null ? "—" : units.distance(l.distance) + " " + units.unit}</td>
            <td>{clock(Math.round(l.duration))}</td>
            <td>{speed ? units.speed(speed) : "—"}</td><td>{l.averageHeartRate == null ? "—" : Math.round(l.averageHeartRate)}</td>
          </tr>
        })}</tbody>
      </table>
      {laps.length > 10 && <button className="h-11 w-full border-t text-sm font-semibold text-action-selected" onClick={() => setAll(!all)}>{all ? "Show less" : "Show all"}</button>}
    </section>}
  </>
}
