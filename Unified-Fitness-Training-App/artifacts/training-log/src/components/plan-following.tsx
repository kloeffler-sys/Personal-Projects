import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { addDays, sportNames, weekOf } from "@workspace/planning"
import { Check, ChevronDown, ChevronLeft, ChevronRight, Clock, LockKeyhole, Minus, SkipForward } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useToday } from "@/hooks/use-today"
import { useWeekStartsOn } from "@/hooks/use-week-starts-on"
import { followerWeek, progressLabel } from "@/lib/plan-sharing"
import { removeFollower, type Follower, type SharedSession } from "@/lib/plans"
import { trainingDate } from "@/lib/training"

const markers = {
  Done: { icon: Check, className: "bg-success/15 text-success-foreground" },
  Skipped: { icon: SkipForward, className: "bg-muted text-foreground" },
  "Not logged": { icon: Minus, className: "border border-dashed text-muted-foreground" },
  Upcoming: { icon: Clock, className: "bg-primary/10 text-action-selected" },
}

function sessionDate(day: string) {
  return trainingDate(day).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
}

function Marker({ session, today }: { session: SharedSession; today: string }) {
  const status = progressLabel(session, today)
  const { icon: Icon, className } = markers[status]
  const label = sessionDate(session.date) + " · " + session.title + " · " + status
  return <span role="img" title={label} aria-label={label} className={"grid size-6 place-items-center rounded-full " + className}>
    <Icon aria-hidden className="size-3.5" />
  </span>
}

function WeekDetails({ person, weekStart, today }: {
  person: Follower & { shareProgress: true }; weekStart: string; today: string
}) {
  const { week, done, total } = followerWeek(person.sessions, weekStart, today)
  return <details className="group">
    <summary className="cursor-pointer list-none space-y-2 [&::-webkit-details-marker]:hidden">
      <span className="flex items-center gap-2 pr-16">
        <span className="font-semibold">{person.displayName}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground group-open:rotate-180" />
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="text-sm font-medium tabular-nums">{done} of {total} done</span>
        <span className="flex flex-wrap gap-1">{week.map(s => <Marker key={s.id} session={s} today={today} />)}</span>
      </span>
    </summary>
    {week.length > 0 ? <ul className="mt-3 divide-y border-t">
      {week.map(s => <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm last:pb-0">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{sessionDate(s.date)} · {sportNames[s.sport]}</p>
          <p className="mt-0.5 font-medium">{s.title}</p>
        </div>
        <span className={"shrink-0 font-medium " + (s.status === "completed" ? "text-success-foreground" : "text-muted-foreground")}>
          {progressLabel(s, today)}
        </span>
      </li>)}
    </ul> : <p className="mt-2 text-sm text-muted-foreground">No sessions this week.</p>}
  </details>
}

export function Following({ id, followers, refresh }: { id: number; followers: Follower[]; refresh: () => Promise<unknown> }) {
  const [offset, setOffset] = useState(0)
  const today = useToday()
  const weekStart = weekOf(today, useWeekStartsOn(), -offset)
  const dates = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" })
  const remove = useMutation({
    networkMode: "always",
    mutationFn: (followId: number) => removeFollower(id, followId),
    onSuccess: refresh,
  })
  if (!followers.length) return <p className="text-sm text-muted-foreground">Nobody is following this plan yet.</p>
  const people = [...followers].sort((a,b) => Number(b.shareProgress) - Number(a.shareProgress))
  return <>
    <div className="flex items-center justify-between gap-1 rounded-xl bg-muted/60">
      <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Previous week" onClick={() => setOffset(n => n - 1)}>
        <ChevronLeft aria-hidden className="size-4" />
      </Button>
      <span aria-live="polite" className="text-center text-sm font-semibold">
        {dates.formatRange(trainingDate(weekStart), trainingDate(addDays(weekStart, 6)))}
      </span>
      <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Next week" onClick={() => setOffset(n => n + 1)}>
        <ChevronRight aria-hidden className="size-4" />
      </Button>
    </div>
    {remove.isError && <p role="alert" className="text-sm text-destructive">Couldn’t remove this person. Try again.</p>}
    <ul className="space-y-2.5">
      {people.map(person => <li key={person.id} className="relative rounded-xl border p-3">
        {person.shareProgress
          ? <WeekDetails person={person} weekStart={weekStart} today={today} />
          : <>
            <p className="pr-16 font-semibold">{person.displayName}</p>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
              <LockKeyhole aria-hidden className="size-3.5" />Progress private
            </p>
          </>}
        <Button variant="ghost" className="absolute right-1 top-0.5 h-11 px-2 text-xs text-muted-foreground"
          disabled={remove.isPending} onClick={() => {
            if (window.confirm(person.displayName + " keeps a copy of the plan but won't get updates, and you'll stop seeing their progress. They can rejoin while the link is on.")) {
              remove.mutate(person.id)
            }
          }}>Remove</Button>
      </li>)}
    </ul>
  </>
}
