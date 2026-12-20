import { useRef, useState } from "react"
import { ArrowRight, CopyPlus } from "lucide-react"
import { addDays, type PlanSession } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { copyWeek, type CopyWeekOptions } from "@/lib/plan-days"
import { trainingDate } from "@/lib/training"
import { cn } from "@/lib/utils"

type Props = Omit<CopyWeekOptions, "mode" | "weeks"> & {
  sessions: PlanSession[]
  onCopy: (next: PlanSession[], destination: string, message: string) => void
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
      <WeekChoices {...props} title={title} onCopy={(next, date, message) => {
        copied.current = true
        props.onCopy(next, date, message)
        setOpen(false)
      }} />
    </DialogContent>
  </Dialog>
}

function WeekChoices({ title, sessions, sourceMonday, window, planEnd, saved, newId, onCopy }: Props & { title: string }) {
  const [mode, setMode] = useState<CopyWeekOptions["mode"]>("add")
  const sunday = addDays(sourceMonday, 6)
  const source = sessions.filter(s => s.date >= sourceMonday && s.date <= sunday)
  // Offer a partial last week only when at least one session fits there.
  const choices = [1, 2, 3, 4].filter(n => source.some(session => {
    const date = addDays(session.date, n * 7)
    return date >= window.from && date <= window.to && date <= planEnd
  }))
  const [weeks, setWeeks] = useState(choices[0] ?? 1)
  const options = { sourceMonday, weeks, mode, window, planEnd, saved }
  // Run the same rules as confirmation without generating IDs or changing the draft.
  const preview = copyWeek(sessions, { ...options, newId: source => source.id })
  const copies = preview.sessions.slice(preview.sessions.length - preview.copied)
  const replaced = sessions.length + preview.copied - preview.sessions.length
  const miles = copies.reduce((sum, s) => sum + (s.distanceMiles ?? 0), 0)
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
    onCopy(result.sessions, destination, notice)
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
        const count = source.filter(s => s.date === addDays(sourceMonday, index)).length
        return <div key={day} aria-label={day + ", " + sessionCount(count)}
          className={cn("rounded-lg bg-muted py-2 text-center text-xs text-muted-foreground", count > 0 && "bg-primary/10 text-primary")}>
          {day}<span className="mt-1 block text-base font-semibold leading-5">{count || "–"}</span>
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
      <div role="status" className="space-y-1.5 rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm">
        <p className="font-semibold">Copies {sessionCount(preview.copied)}{distance} to {dates}.</p>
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
