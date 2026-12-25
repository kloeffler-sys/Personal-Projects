import { CalendarClock, CheckCircle2, Flag, Trophy } from "lucide-react"
import { categoryColor, categoryDetails, categoryStyle } from "@/lib/calendar-categories"
import { restDay, type CalendarEntry } from "@/lib/calendar-entries"
import type { TrainingPlan } from "@/lib/plans"
import { trainingDate } from "@/lib/training"
import { cn } from "@/lib/utils"

// Keep short measurements together when a phone wraps the comparison.
function withUnits(text: string) {
  return text.replace(/(\d) (?=(?:mi|km|m|yd|lb|min|ft|in|s|W)\b)/g, "$1\u00a0")
}

function WeekEntry({ entry }: { entry: CalendarEntry }) {
  const { title, extendedProps: details } = entry
  const competition = details.category === "competition"
  if (details.kind === "planned") {
    const completed = details.status === "completed"
    const skipped = details.status === "skipped"
    const race = competition && !completed && !skipped
    const Icon = completed ? CheckCircle2 : race ? Trophy : CalendarClock
    return (
      <span className={cn("flex items-start gap-2 rounded-lg border px-2.5 py-2",
        completed ? "border-success bg-success/10 text-success-foreground"
          : skipped ? "border-transparent text-muted-foreground line-through"
          : race ? "border-dashed" : "border-dashed border-primary bg-card text-action-selected")}
        style={race ? { ...categoryStyle("competition"), borderColor: categoryColor("competition") } : undefined}>
        <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="sr-only">{completed ? "Completed" : skipped ? "Skipped" : race ? "Planned competition" : "Planned"} </span>
          <span className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 font-semibold">{title}</span>
            {details.time && <span className="shrink-0 font-mono text-xs tabular-nums">{details.time}</span>}
          </span>
          <span className="block text-xs leading-relaxed">{withUnits(details.details)}</span>
          {details.comparison && <span className="block text-xs leading-relaxed tabular-nums text-balance">{withUnits(details.comparison)}</span>}
        </span>
      </span>
    )
  }
  return (
    <span className="flex items-start gap-2 rounded-lg px-2.5 py-2 font-semibold"
      style={{ color: entry.textColor, backgroundColor: entry.backgroundColor }}>
      {details.kind === "event" ? <>
        <Flag className="mt-0.5 size-4 shrink-0" fill="currentColor" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="sr-only">Event </span>{title}
          <span className="mt-0.5 block text-xs font-medium tabular-nums empty:hidden">
            {[details.time, details.remaining].filter(Boolean).join(" · ")}
          </span>
        </span>
      </> : <>
        {competition && <Trophy className="mt-0.5 size-4 shrink-0" aria-hidden />}
        <span className="min-w-0">
          <span className="sr-only">{categoryDetails(details.category).label} </span>{withUnits(title)}
        </span>
      </>}
    </span>
  )
}

type WeekProps = {
  dates: readonly string[]
  entries: CalendarEntry[]
  plans: readonly TrainingPlan[]
  today: string
  selectedDate: string | null
  openDay: (date: string) => void
  dayState: (date: string) => "ready" | "loading" | "error"
}

export function CalendarWeek({ dates, entries, plans, today, selectedDate, openDay, dayState }: WeekProps) {
  return (
    <ol aria-label="Week" className="divide-y divide-border/70 border-t border-border/70">
      {dates.map(date => {
        const state = dayState(date)
        const day = trainingDate(date)
        const items = entries.filter(entry => entry.date === date)
        return (
          <li key={date}>
            <button type="button" data-date={date} onClick={() => openDay(date)}
              aria-current={date === today ? "date" : undefined} aria-pressed={date === selectedDate}
              className={cn("grid min-h-16 w-full cursor-pointer grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-2 p-2.5 text-left text-sm hover:bg-muted/30 sm:grid-cols-[5rem_minmax(0,1fr)] sm:gap-4 sm:px-4",
                "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                date === today && "bg-primary/5",
                date === selectedDate && "ring-2 ring-inset ring-action-tint")}>
              <time dateTime={date} className={cn("space-y-0.5 text-center", date === today ? "text-action-selected" : "text-muted-foreground")}>
                <span className="sr-only">{day.toLocaleDateString("en-US", { dateStyle: "full" })} </span>
                <span aria-hidden className="block text-[11px] font-bold uppercase tracking-wider">
                  {day.toLocaleDateString("en-US", { weekday: "short" })}
                </span>
                <span aria-hidden className={cn("block font-mono text-xs font-semibold tabular-nums sm:text-sm",
                  date === today && "underline underline-offset-4")}>
                  {day.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </span>
              </time>
              <span className="min-w-0 space-y-1.5 [overflow-wrap:anywhere]">
                {items.map(entry => <WeekEntry key={entry.id} entry={entry} />)}
                {state === "loading" ? (
                  <span className="block h-6 w-2/3 animate-pulse rounded bg-muted motion-reduce:animate-none">
                    <span className="sr-only">Loading activities</span>
                  </span>
                ) : state === "error" ? (
                  <span className="block text-sm text-muted-foreground">Not loaded</span>
                ) : !items.length && (
                  <span className="block text-sm text-muted-foreground">
                    {restDay(plans, date) ? "Rest day" : <><span aria-hidden>—</span><span className="sr-only">Nothing on this day</span></>}
                  </span>
                )}
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
