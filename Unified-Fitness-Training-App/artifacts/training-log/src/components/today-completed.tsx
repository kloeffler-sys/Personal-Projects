import { Link } from "wouter"
import { formatActivityDistance, usesMeters } from "@workspace/planning"
import type { Progress } from "@/components/dashboard-progress"
import { EditSessionLink } from "@/components/edit-session-link"
import { Card } from "@/components/ui/card"
import { completedToday, type TodaySession } from "@/lib/today"
import { formatTonnage } from "@/lib/utils"
import { activityHref, historyItems, type HistoryItem } from "@/workout/history"
import { SportIcon } from "@/workout/shared"

function totals(items: HistoryItem[]) {
  const parts = [items.length + (items.length === 1 ? " workout" : " workouts")]
  let seconds = 0, miles = 0, meterActivityMiles = 0, tonnage = 0
  for (const item of items) {
    seconds += item.durationSeconds ?? (item.durationMinutes ?? 0) * 60
    if (usesMeters(item.sport, item.activityDetail)) meterActivityMiles += item.distanceMiles ?? 0
    else miles += item.distanceMiles ?? 0
    tonnage += item.totalTonnage ?? 0
  }
  const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value, index) => value ? value + [" h", " min", " s"][index] : "").filter(Boolean)
  if (time.length) parts.push(time.join(" "))
  if (miles > 0) {
    const single = items.length === 1 ? items[0] : undefined
    parts.push(single?.distanceUnit
      ? formatActivityDistance(miles, single.sport, single.activityDetail, undefined, single.distanceUnit)
      : Number(miles.toFixed(3)) + " mi")
  }
  if (meterActivityMiles > 0) parts.push(formatActivityDistance(meterActivityMiles, "rowing"))
  if (items.some(item => item.kind === "lift")) parts.push(formatTonnage(tonnage))
  return parts.join(" · ")
}

export function TodayCompleted({ progress, sessions }: { progress: Progress; sessions: TodaySession[] }) {
  if (!progress.logs) return null
  const { lifts, runs, activities } = progress.logs
  const items = completedToday(historyItems(lifts, runs, activities), progress.today)
  if (!items.length) return null

  return <section aria-labelledby="done-heading">
    <Card className="divide-y divide-border/60">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
        <h2 id="done-heading" className="font-semibold tracking-tight text-success-foreground">Done today</h2>
        <p className="text-sm tabular-nums text-muted-foreground">{totals(items)}</p>
      </div>
      {items.map(item => {
        const linked = sessions.find(({ workout }) => workout?.kind === item.kind && workout.workoutId === item.id)
        return <div key={item.kind + item.id} className="flex items-center gap-1 pr-2">
          <Link href={activityHref(item.kind, item.id)}
            className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 hover:bg-muted/30">
            <SportIcon sport={item.sport} className="size-9" />
            <span className="min-w-0 break-words">
              <span className="block text-sm font-semibold">{item.name}</span>
              <span className="block text-xs tabular-nums text-muted-foreground">{item.summary}</span>
              {linked && <span className="mt-1 inline-block max-w-full rounded-md bg-success/15 px-1.5 py-0.5 text-xs text-success-foreground">
                Planned: {linked.title}
              </span>}
            </span>
          </Link>
          <EditSessionLink kind={item.kind} id={item.id} from="dashboard" />
        </div>
      })}
    </Card>
  </section>
}
