import { useRef, useState } from "react"
import { ArrowRight, CopyPlus, Moon } from "lucide-react"
import { addDays, type PlanSession } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { copyWeek, type CopyWeekOptions } from "@/lib/plan-days"
import { draftWeekRows, weekTotals, type DraftVolumePlan } from "@/lib/plan-volume"
import { totalLabel } from "@/components/plan-week-totals"
import { sportNames } from "@/workout/model"
import { trainingDate } from "@/lib/training"
import { cn } from "@/lib/utils"

type Props = Omit<CopyWeekOptions, "mode" | "weeks"> & {
  plan: DraftVolumePlan
  sessions: PlanSession[]
  onCopy: (next: PlanSession[], destination: string, message: string, restDays: string[]) => void
}
const shortDay = (date: string) => trainingDate(date).toLocaleDateString(undefined, { month: "short", day: "numeric" })
const sessionCount = (n: number) => n + (n === 1 ? " session" : " sessions")
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

export function CopyWeekDialog(props: Props) {
  const [open, setOpen] = useState(false)
  const copied = useRef(false)
  const title = "Copy week of " + shortDay(props.sourceMonday)
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <Button type="button" size="sm" variant="outline" className="gap-1.5 max-sm:h-11">
        <CopyPlus className="size-4" aria-hidden /> {title}
      </Button>
    </DialogTrigger>
    <DialogContent className="w-[calc(100%-2rem)] max-w-md gap-5 rounded-2xl bg-card p-5 sm:p-6"
      onCloseAutoFocus={event => {
        if (!copied.current) return
        event.preventDefault()
        copied.current = false
        const heading = document.getElementById("selected-day-heading")
        heading?.focus({ preventScroll: true })
        heading?.scrollIntoView({ block: "nearest" })
      }}>
      <WeekChoices {...props} title={title} onCopy={(next, date, message, restDays) => {
        copied.current = true
        props.onCopy(next, date, message, restDays)
        setOpen(false)
      }} />
    </DialogContent>
  </Dialog>
}

function WeekChoices({ title, plan, sessions, restDays, sourceMonday, window, planEnd, saved, newId, onCopy }: Props & { title: string }) {
  const [mode, setMode] = useState<CopyWeekOptions["mode"]>("add")
  const sunday = addDays(sourceMonday, 6)
  const source = sessions.filter(s => s.date >= sourceMonday && s.date <= sunday)
  // Offer a partial last week only when at least one session fits there.
  const choices = [1, 2, 3, 4].filter(n => source.some(session => {
    const date = addDays(session.date, n * 7)
    return date >= window.from && date <= window.to && date <= planEnd
  }))
  const [weeks, setWeeks] = useState(choices[0] ?? 1)
  const options = { sourceMonday, weeks, mode, window, planEnd, saved, restDays }
  // Run the same rules as confirmation without generating IDs or changing the draft.
  // A preview must not inherit the source's saved skip or completion status.
  let previewId = 0
  const preview = copyWeek(sessions, { ...options, newId: () => "preview-" + previewId++ })
  const copies = preview.sessions.slice(preview.sessions.length - preview.copied)
  const replaced = sessions.length + preview.copied - preview.sessions.length
  const addedRest = preview.restDays.filter(day => !restDays?.includes(day)).length
  const removedRest = restDays?.filter(day => !preview.restDays.includes(day)).length ?? 0
  const destinations = Array.from({ length: weeks }, (_, i) => addDays(sourceMonday, 7 * (i + 1)))
    .filter(monday => copies.some(s => s.date >= monday && s.date <= addDays(monday, 6)))
  const miles = destinations.reduce((sum, monday) => sum + weekTotals(copies, null, "miles", monday).total, 0)
  const distance = copies.some(s => s.distanceMiles != null) ? " (" + Number(miles.toFixed(2)) + " mi)" : ""
  const first = addDays(sourceMonday, 7)
  const last = addDays(sunday, weeks * 7)
  const dates = shortDay(first < window.from ? window.from : first) + " – " + shortDay(last > window.to ? window.to : last)
  const afterEnd = source.reduce((count, session) => {
    for (let i = 1; i <= weeks; i++) if (addDays(session.date, i * 7) > planEnd) count++
    return count
  }, 0)
  const outside = preview.skipped - afterEnd
  const skipped = [
    afterEnd > 0 && (afterEnd === 1 ? "1 falls" : afterEnd + " fall") + " after your plan ends.",
    outside > 0 && (outside === 1 ? "1 falls" : outside + " fall") + " outside the programming window.",
  ].filter(Boolean).join(" ")

  function confirm() {
    if (!copies.length) return
    const result = copyWeek(sessions, { ...options, newId })
    const destination = copies.reduce((earliest, s) => s.date < earliest ? s.date : earliest, copies[0]!.date)
    const notice = result.skipped
      ? "Copied " + result.copied + " of " + sessionCount(result.copied + result.skipped) + ". " + skipped
      : "Copied week of " + shortDay(sourceMonday) + " to " + dates + "."
    onCopy(result.sessions, destination, notice, result.restDays)
  }

  return <>
    <DialogHeader className="gap-1 text-left">
      <DialogTitle className="pr-6 text-xl">{title}</DialogTitle>
      <DialogDescription>{source.length
        ? sessionCount(source.length) + " · " + shortDay(sourceMonday) + " – " + shortDay(sunday)
        : "This week is empty. Add a session or select another week."}</DialogDescription>
    </DialogHeader>
    {!!source.length && <div className="grid grid-cols-7 gap-1" aria-label="Source week">
      {weekdays.map((day, index) => {
        const date = addDays(sourceMonday, index)
        const count = source.filter(s => s.date === date).length
        const rest = restDays?.includes(date)
        return <div key={day} aria-label={day + ", " + (rest ? "rest day" : sessionCount(count))}
          className={cn("rounded-lg bg-muted py-2 text-center text-xs text-muted-foreground", count > 0 && "text-foreground font-bold")}>
          {day}<span className="mt-1 grid h-5 place-items-center text-base font-semibold tabular-nums leading-5">
            {rest ? <Moon aria-hidden className="size-4" /> : count || "–"}
          </span>
        </div>
      })}
    </div>}
    {!!source.length && (!choices.length ? <p className="rounded-lg bg-muted p-3 text-sm">
      {source.every(s => addDays(s.date, 7) > planEnd) ? "Your plan ends before the next session would fit. Extend the target date in Goal to copy this week."
        : <>Extend how far ahead you program to copy this week. Choose <strong>Weeks</strong> or <strong>One month</strong> above the calendar.</>}
    </p> : <>
      <label className="grid gap-2 text-sm font-semibold">Copy to
        <select aria-label="Copy to" className="block h-11 w-full rounded-md border border-input bg-background px-3 font-normal"
          value={weeks} onChange={event => setWeeks(Number(event.target.value))}>
          {choices.map(n => <option key={n} value={n}>{n === 1 ? "Next week" : "Next " + n + " weeks"}</option>)}
        </select>
      </label>
      <fieldset className="space-y-1">
        <legend className="mb-1 text-sm font-semibold">If the week already has sessions</legend>
        {(["add", "replace"] as const).map(value =>
          <label key={value} className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
            <input type="radio" name="copy-mode" className="size-5 accent-primary" checked={mode === value}
              onChange={() => setMode(value)} />
            {value === "add" ? "Add alongside existing sessions" : "Replace planned sessions"}
          </label>)}
      </fieldset>
      <div role="status" className="space-y-1.5 rounded-xl border bg-muted/40 p-3 text-sm">
        <p className="text-balance font-semibold">Copies {sessionCount(preview.copied)}<span className="tabular-nums">{distance}</span> to {dates}.</p>
        {addedRest > 0 && <p>Marks {addedRest} {addedRest === 1 ? "rest day" : "rest days"}.</p>}
        {removedRest > 0 && <p>Clears {removedRest} {removedRest === 1 ? "rest day" : "rest days"}.</p>}
        {destinations.map(monday => {
          const before = draftWeekRows(plan, sessions, monday, saved)
          const after = draftWeekRows(plan, preview.sessions, monday, saved)
          // Replace can remove a sport's only session. Still show the drop to zero.
          const removed = before.filter(row => !after.some(next => next.sport === row.sport))
            .map(row => ({ ...row, total: 0, missing: 0 }))
          const end = addDays(monday, 6)
          return <div key={monday} className="space-y-1 border-t pt-2 text-xs">
            <p className="font-medium">{shortDay(monday)} – {shortDay(end)} after copying</p>
            {[...after, ...removed].map(row => {
              const previous = before.find(r => r.sport === row.sport)
              const original = { metric: previous?.metric ?? row.metric, total: previous?.total ?? 0, target: null }
              return <p key={row.sport} className="flex flex-wrap justify-between gap-1">
                {sportNames[row.sport]}
                <span className="font-mono tabular-nums">
                  <span className="text-muted-foreground">{totalLabel(original)} → </span>
                  {totalLabel(row)}
                </span>
                {row.missing > 0 && <span className="w-full text-right text-muted-foreground">
                  {row.missing} missing {row.metric === "miles" ? "distance" : "duration"}
                </span>}
              </p>
            })}
          </div>
        })}
        {mode === "replace" && <p>Replaces {replaced} planned {replaced === 1 ? "session" : "sessions"}. Completed and skipped sessions stay.</p>}
        {skipped && <p>{skipped}</p>}
        <p className="text-xs text-muted-foreground">Save the plan to keep your changes.</p>
      </div>
    </>)}
    <div className="flex justify-end gap-2">
      <DialogClose asChild><Button type="button" variant="outline" className="h-11">{choices.length ? "Cancel" : "Got it"}</Button></DialogClose>
      {!!choices.length && <Button type="button" className="h-11 gap-2" onClick={confirm}>
        Copy week <ArrowRight className="size-4" aria-hidden />
      </Button>}
    </div>
  </>
}
