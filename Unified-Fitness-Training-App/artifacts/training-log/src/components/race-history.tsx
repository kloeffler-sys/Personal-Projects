import { useMemo } from "react"
import { Link, useLocation, useSearch } from "wouter"
import { ArrowUpRight, Check, ChevronDown, Flag, Link2, Pencil, Target } from "lucide-react"
import { useListLiftSessions, useListRuns, useListTrainingActivities, type RaceEvent } from "@workspace/api-client-react"
import { sportNames, workoutTypes } from "@workspace/planning"
import { ActivitySelect } from "@/components/activity-select"
import { EventGoal } from "@/components/event-goal"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { eventDistance, eventGoal } from "@/lib/event-goal"
import { useEvents } from "@/lib/events"
import { formatClock } from "@/lib/goal-format"
import { editRaceUrl, filterRaceHistory, raceFilters, raceHistory, raceHistoryUrl, type Race } from "@/lib/race-history"
import { activityHref, shortDate } from "@/workout/history"
import { panel, selectStyle, SportIcon } from "@/workout/shared"

const action = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium text-action-selected hover:bg-primary/10 hover:underline"
const detail = "block text-xs text-muted-foreground tabular-nums"

function RaceEntry({ race, edit }: { race: Race; edit: string }) {
  const { workout, event, finish, difference, distance, pace, delta } = race
  const { kind, sport, date } = workout
  const name = event?.name ?? (kind === "run" ? "Run" : workout.name)
  const course = event && eventDistance(event)
  const goal = event && eventGoal(event)
  const timed = !!event?.goalTimeSeconds
  const session = sport === "track" || kind === "lift"
  const info = [shortDate(date), name !== sportNames[sport] && sportNames[sport]].filter(Boolean)
  const logged = course && distance !== course ? distance : ""
  return <li data-testid={"race-" + race.key} className="grid min-w-0 items-center gap-x-4 gap-y-2 px-4 py-3.5 text-sm [overflow-wrap:anywhere] lg:grid-cols-[minmax(0,1fr)_minmax(14rem,1fr)_9rem] lg:px-5 xl:grid-cols-[minmax(0,1fr)_minmax(14rem,1fr)_9rem_6rem]">
    <Link href={activityHref(kind, workout.id)} aria-label={"View workout for " + name + " on " + shortDate(date)}
      className="group flex min-w-0 items-center gap-3 rounded-lg">
      <SportIcon sport={sport} />
      <span className="min-w-0 space-y-1">
        <span className="block text-base font-semibold leading-tight tracking-tight group-hover:text-action-selected group-hover:underline">
          {name} <ArrowUpRight className="inline size-3.5 text-muted-foreground" aria-hidden />
        </span>
        <span className={detail}>
          {info.join(" · ")}{(course || distance) && <> · <span className="inline-block">{course || distance}</span></>}
        </span>
        {event && event.date !== date && <span className={detail}>Event on {shortDate(event.date)}</span>}
      </span>
    </Link>
    <dl className="grid grid-cols-2 gap-2 tabular-nums">
      <div className={session && !timed ? "col-span-2" : ""}>
        <dt className={detail}>{session && !timed ? "Result" : "Finish"}</dt>
        <dd>
          {session && !timed ? <span className="font-medium">{workout.summary || "Completed"}</span> : <>
            <span className="font-mono text-lg font-bold">{finish || "—"}</span>
            {(logged || pace) && <span className={detail + " flex flex-wrap gap-x-2"}>
              {logged && <span>{logged}</span>}{pace && <span>{pace}</span>}
            </span>}
          </>}
        </dd>
      </div>
      {(!session || timed) && <div>
        <dt className={detail}>Goal time</dt>
        <dd>
          <span className="font-mono text-lg font-semibold">{event?.goalTimeSeconds ? formatClock(event.goalTimeSeconds) : "—"}</span>
          {goal?.pace && <span className={detail}>{goal.pace}</span>}
        </dd>
      </div>}
    </dl>
    {goal?.goal && <p className="flex items-start gap-1.5 leading-snug lg:col-span-2 lg:row-start-2">
      <Target className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span><span className="sr-only">Goal </span>{goal.goal}</span>
    </p>}
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 -mb-1 lg:flex-col lg:items-end xl:contents">
      {delta !== null ? <span className={"inline-flex items-center gap-1 justify-self-start rounded-md px-2 py-1 text-xs font-semibold tabular-nums " +
        (delta <= 0 ? "bg-primary/10 text-action-selected" : "bg-muted text-foreground")}>
        {delta <= 0 && <Check className="size-3.5 shrink-0" aria-hidden />}{difference}
      </span> : <span className={detail}>{!event ? "No event linked" : goal?.goal ? "Written goal" : "No time goal"}</span>}
      <Link href={edit} className={action + " -mr-2 lg:justify-self-end"}>
        {event ? <><Pencil aria-hidden className="size-3.5" />Edit result</> : <><Link2 aria-hidden className="size-4" />Link event</>}
      </Link>
    </div>
  </li>
}

function MissingResults({ events }: { events: RaceEvent[] }) {
  if (!events.length) return null
  return <details className={panel + " group"}>
    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
      <Flag aria-hidden className="size-4" />Past events without results
      <span className="text-muted-foreground">{events.length}</span>
      <ChevronDown aria-hidden className="ml-auto size-4 group-open:rotate-180" />
    </summary>
    <p className="px-4 pb-3 text-sm text-muted-foreground">If you already logged a race, choose Link event on its workout. These events don’t count as finishes.</p>
    <ul className="divide-y border-t">
      {events.map(e => <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
        <div className="min-w-0 flex-1 basis-48 space-y-1 [overflow-wrap:anywhere]">
          <p className="font-semibold">{e.name}</p>
          <p className={detail}>{shortDate(e.date)} · {e.sport ? sportNames[e.sport] : "Multi-sport or other"}</p>
          <EventGoal event={e} />
        </div>
        <Link href={"/activities/new?type=" + (e.sport ?? "sports") + "&eventId=" + e.id} className={action}>Log race</Link>
      </li>)}
    </ul>
  </details>
}

export function RaceHistory({ today }: { today: string }) {
  const [, navigate] = useLocation()
  const filters = raceFilters(new URLSearchParams(useSearch()))
  const events = useEvents(today)
  const runs = useListRuns({ type: "Race", dateTo: today })
  const lifts = useListLiftSessions({ competition: true, dateTo: today })
  const activities = useListTrainingActivities({ competition: true, dateTo: today })
  const queries = [events, runs, lifts, activities]
  const history = useMemo(() => raceHistory(today, events.data ?? [], runs.data ?? [], lifts.data ?? [], activities.data ?? []),
    [today, events.data, runs.data, lifts.data, activities.data])
  if (queries.some(q => q.isError)) return <div role="alert" className={panel + " space-y-3 p-6 text-center"}>
    <p className="text-sm text-muted-foreground">Couldn’t load your race history.</p>
    <Button variant="outline" onClick={() => queries.forEach(q => { if (q.isError) void q.refetch() })}>Retry</Button>
  </div>
  if (queries.some(q => q.isPending)) return <Skeleton className="h-56" aria-label="Loading race history" />

  const { races, missing, met, timed } = filterRaceHistory(history, filters)
  const years = new Set([...history.races.map(r => r.workout.date.slice(0, 4)), ...history.missing.map(e => e.date.slice(0, 4))])
  const change = (next: Partial<typeof filters>) => navigate(raceHistoryUrl({ ...filters, ...next }), { replace: true })
  const filtered = filters.sport !== "all" || !!filters.year
  if (filters.year) years.add(filters.year)
  const sports = workoutTypes.filter(s => s === filters.sport || history.races.some(r => r.workout.sport === s) || history.missing.some(e => e.sport === s))
  return <section aria-label="Race history" className="space-y-4">
    {(history.races.length > 0 || history.missing.length > 0 || filtered) && <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 basis-72 gap-2 sm:max-w-sm">
        <ActivitySelect includeAll options={sports} value={filters.sport} onValueChange={sport => change({ sport })}
          className="min-w-0 flex-1 gap-1 px-2 sm:px-3" />
        <select aria-label="Year" className={selectStyle + " shrink-0 bg-card font-semibold"} value={filters.year}
          onChange={e => change({ year: e.target.value })}>
          <option value="">All years</option>
          {[...years].sort().reverse().map(year => <option key={year} value={year}>{year}</option>)}
        </select>
      </div>
      <p role="status" className="text-sm font-semibold tabular-nums">
        {races.length} {races.length === 1 ? "race" : "races"}
        {timed > 0 && <span className="font-normal text-muted-foreground"> · {met} of {timed} time {timed === 1 ? "goal" : "goals"} met</span>}
      </p>
    </div>}
    {races.length ? <ul className={panel + " divide-y"}>
      {races.map(race => <RaceEntry key={race.key} race={race} edit={editRaceUrl(race.workout, filters)} />)}
    </ul> : <div className={panel + " space-y-2 px-5 py-8 text-center"}>
      <Flag className="mx-auto mb-3 size-6 text-muted-foreground" aria-hidden />
      <h2 className="font-semibold">{filtered ? "No races match these filters" : "No races logged yet"}</h2>
      {filtered ? <button className={action} onClick={() => change({ sport: "all", year: "" })}>Clear filters</button> :
        <>
          <p className="mx-auto max-w-md text-sm text-muted-foreground">Choose Race for a run or check Race / competition on a workout. Link a calendar event to compare your finish with your goal.</p>
          <Link className={action} href="/workout?tab=history">Open workout history</Link>
        </>}
    </div>}
    <MissingResults events={missing} />
  </section>
}
