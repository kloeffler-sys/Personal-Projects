import { useState } from "react"
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import type { TrainingActivity } from "@workspace/api-client-react"
import { formatTrack, trackAxis, weeksBetween, type TrackKey, type TrackResult } from "@workspace/planning"
import { Card, CardContent } from "@/components/ui/card"
import { sportColor } from "@/lib/calendar-categories"
import { trackProgress } from "@/lib/track-progress"
import { axisDate, shortDate } from "@/lib/progress-plot"

function resultText({ event, value, timing }: TrackResult) {
  return formatTrack(event, value) + (timing === "hand" ? " · Hand timed" : timing === "gates" ? " · Gates" : "")
}

export function TrackProgress({ sessions, range }: {
  sessions: TrainingActivity[]; range: { dateFrom: string; dateTo: string }
}) {
  const [selection, setSelection] = useState<TrackKey>()
  const series = trackProgress(sessions, range, selection)
  if (!series) return <p className="text-sm text-muted-foreground">Log an event to see your daily best.</p>

  const { events, event, points } = series
  const unit = trackAxis(event.key)
  const long = weeksBetween(range.dateFrom, range.dateTo) > 52
  const color = sportColor("track")
  const description = points.map(p => shortDate(p.date, long) + " " + resultText(p)).join(". ")
  return <Card className="min-w-0">
    <CardContent className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">Daily best</h3>
          {event.metric === "time" && <p className="text-xs text-muted-foreground">Lower is faster</p>}
        </div>
        <select aria-label="Event" className="h-11 min-w-0 max-w-full rounded-md border bg-background px-2 text-base sm:text-sm"
          value={event.key} onChange={e => setSelection(e.currentTarget.value as TrackKey)}>
          {events.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      {points.length === 1 ? <div>
        <p className="font-mono text-xl font-semibold tabular-nums">{resultText(points[0])}</p>
        <p className="text-sm text-muted-foreground">{shortDate(points[0].date, long)}</p>
      </div> : <div className="h-56 w-full min-w-0" role="group" aria-label={event.label + " daily best. " + description}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart accessibilityLayer data={points} className="font-mono tabular-nums" margin={{ top: 12, right: 20, bottom: 6, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis dataKey="date" tickFormatter={date => long && points.length > 52 ? axisDate(date, true) : shortDate(date, long)} stroke="hsl(var(--muted-foreground))" fontSize={11}
              tickMargin={8} minTickGap={12} />
            <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} width={76} domain={["auto", "auto"]}
              tickFormatter={amount => amount + " " + unit} />
            <Tooltip content={({ active, label }) => {
              const point = points.find(p => p.date === label)
              if (!active || !point) return null
              return <div className="max-w-52 whitespace-normal rounded-lg border bg-popover px-3 py-2 text-sm shadow-lg">
                <p className="font-semibold">{shortDate(point.date, long)}</p>
                <p>{resultText(point)}</p>
              </div>
            }} />
            <Line dataKey="amount" type="linear" stroke={color} strokeWidth={2.5} dot={long ? false : { r: 4, fill: color }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>}
    </CardContent>
  </Card>
}
