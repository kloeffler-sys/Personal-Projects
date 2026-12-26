import { useMemo } from "react"
import type { PlanSession, ScheduledWorkout, VolumeMetric } from "@workspace/planning"
import { draftWeekRow, draftWeekRows, type DraftVolumePlan } from "@/lib/plan-volume"
import { trainingDate } from "@/lib/training"
import { unitNames } from "@/lib/volume-draft"
import { sportNames, type Sport } from "@/workout/model"
import { SportIcon } from "@/workout/shared"

type Props = {
  plan: DraftVolumePlan
  sessions: PlanSession[]
  weekStart: string
  saved: ReadonlyMap<string, ScheduledWorkout>
}

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
const unit = (metric: VolumeMetric, value: number) => metric === "sessions" && value === 1 ? "session" : unitNames[metric]
const shortDay = (date: string) => trainingDate(date).toLocaleDateString(undefined, { month: "short", day: "numeric" })

export function totalLabel({ total, metric, target }: { total: number; metric: VolumeMetric; target: number | null }) {
  return number.format(total) + (target == null ? "" : " / " + number.format(target)) + " " + unit(metric, target ?? total)
}

export function GridTotal({ plan, sessions, weekStart, saved, sport }: Props & { sport: Sport }) {
  const row = useMemo(() => draftWeekRow(plan, sessions, sport, weekStart, saved), [plan, sessions, sport, weekStart, saved])
  return <span className="col-span-full flex items-center justify-end gap-2 pb-1 text-xs text-muted-foreground lg:col-span-1 lg:pb-0"
    data-testid={"week-total-" + weekStart}>
    <span className="lg:sr-only">{sportNames[sport]}</span>
    <span className="font-mono font-medium tabular-nums">{number.format(row.total)} {unit(row.metric, row.total)}</span>
  </span>
}

function missingLabel(sport: Sport, missing: number, metric: VolumeMetric) {
  const noun = sport === "run" ? "run" : sport === "cycling" ? "ride" : "session"
  return missing + " " + noun + (missing === 1 ? " has" : "s have") + " no " +
    (metric === "miles" ? "distance" : "duration") + " set"
}

export function PlanWeekTotals({ plan, weekStart, sessions, saved, onInspect }: Props & { onInspect: (date: string) => void }) {
  const rows = useMemo(() => draftWeekRows(plan, sessions, weekStart, saved), [plan, sessions, weekStart, saved])
  const week = "Week of " + shortDay(weekStart)
  return <section aria-label={"Weekly totals for week of " + shortDay(weekStart)}
    className="space-y-3 rounded-xl border bg-background/40 p-3 sm:p-4">
    <div className="flex flex-wrap items-baseline justify-between gap-1">
      <h3 className="font-semibold">This week</h3>
      <span className="text-xs text-muted-foreground">{week}</span>
    </div>
    {!rows.length && <p className="text-sm text-muted-foreground">No sessions or targets this week.</p>}
    {rows.map(row => {
      const { sport, metric, total, target, missing, missingDate } = row
      const name = sportNames[sport]
      const over = target != null && total > target
      const percent = target ? Math.round(total / target * 100) : 0
      const fill = over ? 100 : Math.max(0, Math.min(100, percent))
      const detail = target == null ? "No target set" : over
        ? number.format(total - target) + " " + unit(metric, total - target) + " over" : percent + "%"
      const label = totalLabel(row)
      return <div key={sport} className="flex items-start gap-2.5">
        <SportIcon sport={sport} className="size-8 rounded-lg [&>svg]:size-4" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
            <span className="mr-auto font-medium">{name}</span>
            <span className="font-mono font-semibold tabular-nums" aria-live="polite" aria-atomic="true">
              <span className="sr-only">{name} </span>{label}
            </span>
            <span className={"text-xs text-muted-foreground" + (target == null ? "" : " font-mono tabular-nums")}>{detail}</span>
          </div>
          {target != null && <div role="progressbar" aria-label={name + " planned volume"} aria-valuemin={0}
            aria-valuemax={100} aria-valuenow={fill}
            aria-valuetext={label + ", " + detail} className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-border">
            <div className="h-full rounded-full bg-primary" style={{ width: fill + "%" }} />
          </div>}
          {missing > 0 && missingDate && <button type="button" onClick={() => onInspect(missingDate)}
            className="mt-1 min-h-11 text-left text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground sm:min-h-7">
            {missingLabel(sport, missing, metric)} · {shortDay(missingDate)}
          </button>}
        </div>
      </div>
    })}
    {!!rows.length && <p className="border-t pt-2 text-xs leading-relaxed text-muted-foreground">
      Includes completed sessions at their planned distance. Skipped sessions are excluded.
    </p>}
  </section>
}
