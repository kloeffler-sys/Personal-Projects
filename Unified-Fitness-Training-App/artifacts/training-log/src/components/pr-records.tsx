import { bestPerformance, formatTrack, trackEvents, trackGroups, trackMeasure, trackSpeed } from "@workspace/planning"
import { ArrowUpRight, ChevronDown, Pencil, Target, Trophy } from "lucide-react"
import { Link } from "wouter"
import { defaultMeasure, formatActivityDistance, mileMeters, sportNames, type GoalMatch, type Measure, type Performance, type WorkoutType } from "@workspace/planning"
import type { LiftPR } from "@workspace/api-client-react"
import { Button } from "@/components/ui/button"
import { formatClock, formatValue, goalTitle, measureTitle, paceLabel, type Editor, type Goal, type PerformanceData, type PerformanceResult } from "@/lib/goals"
import { fastestSession, liftGoal, recordRows, type RecordRow } from "@/lib/pr-display"
import { activityHref, shortDate } from "@/workout/history"

type Edit = (editor: Editor) => void

function GoalAction({ measure, goal, edit }: { measure: Measure; goal?: Goal; edit: Edit }) {
  const value = goal?.metric === "weight" && goal.targetValue === 0 ? goal.reps! : goal?.targetValue
  const reps = goal?.metric === "weight" && goal.targetValue && (goal.reps ?? 1) > 1 ? " × " + goal.reps : ""
  return <button type="button" onClick={() => edit({ kind: "goal", measure: goal ?? measure, id: goal?.id })}
    className="inline-flex min-h-11 max-w-32 items-center justify-center gap-1.5 rounded-lg px-1.5 text-sm font-semibold text-action-selected hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary sm:max-w-none">
    {!goal && <Target aria-hidden className="size-3.5 shrink-0" />}
    <span className="[overflow-wrap:anywhere]">{goal && value != null ? "Goal " + formatValue(goal, value, goal.targetValue) + reps : "Set goal"}</span>
  </button>
}

type Source = Pick<GoalMatch, "source" | "sourceId" | "date">

function SourceLink({ source, results, edit, className, children }: {
  source: Source; results: PerformanceResult[]; edit: Edit; className: string; children: React.ReactNode
}) {
  if (source.source !== "result") {
    return <Link href={activityHref(source.source, source.sourceId)} className={className}>{children}</Link>
  }
  const result = results.find(r => r.id === source.sourceId)
  return <button type="button" className={className} disabled={!result}
    onClick={() => result && edit({ kind: "result", id: result.id, measure: result })}>{children}</button>
}

function RecordEntry({ row: { measure, match, goal }, data, edit }: { row: RecordRow; data: PerformanceData; edit: Edit }) {
  const entry = match ? data.performances.find(p => p.sourceId === match.sourceId && p.source === match.source) : undefined
  const run = measure.sport === "run" && measure.metric === "distance"
  const timed = measure.metric === "time"
  const value = match ? recordValue(measure, match, entry) : "—"
  const pace = match && timed ? paceLabel(measure, match.value) : ""
  const fields = <>
    <span className="min-w-0">
      <span className="block font-semibold">{measureTitle(measure)}</span>
      {match && <span className="block text-xs text-muted-foreground">{shortDate(match.date)}</span>}
      {match?.source === "result" && <span className="block text-xs font-medium text-action-selected">Added by hand</span>}
    </span>
    <span className={match ? "min-w-0 text-right" : "min-w-0 text-center"}>
      <span className={"block font-mono text-base font-bold tabular-nums " + (match ? "text-earned-gold" : "text-muted-foreground")}>{value}</span>
      {pace && <span className="block text-xs tabular-nums text-muted-foreground">{pace}</span>}
    </span>
  </>
  const layout = "grid min-h-11 min-w-0 grid-cols-2 items-center gap-1 text-left [overflow-wrap:anywhere]"
  if (run) {
    const hero = <span className="block min-w-0 space-y-1 [overflow-wrap:anywhere]">
      <span className="flex items-center gap-2 text-sm font-semibold">
        <Trophy aria-hidden className={"size-4 " + (match ? "text-earned-gold" : "text-muted-foreground")} />
        Longest run
      </span>
      <span className={"block font-mono text-2xl font-bold tabular-nums " + (match ? "text-earned-gold" : "text-muted-foreground")}>{value}</span>
      {match && <span className="block text-xs text-muted-foreground">
        {shortDate(match.date)}{entry?.runType && " · " + entry.runType}
      </span>}
      {entry?.duration && entry.distanceMeters && <span className="block text-xs tabular-nums text-muted-foreground">
        {formatClock(entry.duration)} · {paceLabel({ sport: "run", metric: "time", distanceMeters: entry.distanceMeters }, entry.duration)}
      </span>}
      {match?.source === "result" && <span className="block text-xs font-medium text-action-selected">Added by hand</span>}
    </span>
    return <li className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3">
      {match ? <SourceLink source={match} results={data.results} edit={edit} className="min-w-0 flex-1 text-left">{hero}</SourceLink> : hero}
      <div className="flex flex-wrap items-center gap-2">
        {!match && <Button asChild variant="outline" className="h-11 px-3"><Link href="/activities/new?type=run">Log a run</Link></Button>}
        <GoalAction measure={measure} goal={goal} edit={edit} />
      </div>
    </li>
  }
  return <li className="grid grid-cols-[minmax(0,1fr)_minmax(5.25rem,auto)] items-center gap-2 px-3 py-1.5 text-sm sm:gap-6 sm:px-4">
    {match ? <SourceLink source={match} results={data.results} edit={edit} className={layout}>{fields}</SourceLink> :
      <span className={layout}>{fields}</span>}
    <GoalAction measure={measure} goal={goal} edit={edit} />
  </li>
}

function recordValue(measure: Measure, match: GoalMatch, entry?: Performance) {
  if (measure.metric === "distance" && entry?.source === "activity") {
    return formatActivityDistance(match.value / mileMeters, measure.sport, measure.activityDetail, undefined, entry.distanceUnit)
  }
  return formatValue(measure, match.value)
}

export function DistanceRecords({ sport, data, today, edit }: {
  sport: WorkoutType; data: PerformanceData; today: string; edit: Edit
}) {
  const { general, timed } = recordRows(sport, data.goals, data.results, data.performances, today)
  const speed = fastestSession(data.performances, sport, today)
  if (!general.length && !timed.length && !speed) return <NoRecords sport={sport} edit={edit} />
  return <>
    {(general.length > 0 || speed) && <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
      {general.map(row => <RecordEntry key={measureTitle(row.measure)} row={row} data={data} edit={edit} />)}
      {speed && <li>
        <Link href={activityHref(speed.entry.source, speed.entry.sourceId)}
          className="flex min-h-14 flex-wrap items-center justify-between gap-1 px-3 py-2 text-sm sm:px-4">
          <span><span className="block font-semibold">{speed.label}</span>
            <span className="block text-xs text-muted-foreground">{shortDate(speed.entry.date)}</span>
          </span>
          <span className="font-mono font-bold tabular-nums text-earned-gold">{speed.value}</span>
        </Link>
      </li>}
    </ul>}
    {timed.length > 0 && <section className="space-y-2.5" aria-labelledby="fastest-times">
      <h3 id="fastest-times" className="font-semibold">Fastest times by distance</h3>
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
        {timed.map(row => <RecordEntry key={[row.measure.activityDetail, row.measure.distanceMeters].join("-")} row={row} data={data} edit={edit} />)}
      </ul>
    </section>}
  </>
}

function NoRecords({ sport, edit }: { sport: WorkoutType; edit: Edit }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed px-4 py-3">
    <p className="text-sm text-muted-foreground">No {sportNames[sport]} records yet.</p>
    <div className="flex flex-wrap items-center gap-3">
      <Button asChild variant="outline" className="h-11"><Link href={"/activities/new?type=" + sport}>Log activity</Link></Button>
      <GoalAction measure={defaultMeasure(sport)} edit={edit} />
    </div>
  </div>
}

export function LiftRecords({ lifts, data, edit }: { lifts: LiftPR[]; data: PerformanceData; edit: Edit }) {
  if (!lifts.length) return <NoRecords sport="strength" edit={edit} />
  return <>
    <div className="grid gap-3 lg:grid-cols-2">
      {lifts.map(({ exerciseName, maxWeight, best1RM, maxSessionTonnage }) => {
        const goal = liftGoal(data.goals, exerciseName, maxWeight.reps)
        const measure: Measure = { sport: "strength", metric: "weight", exerciseName, reps: maxWeight.reps }
        return <article key={exerciseName} className="min-w-0 space-y-3 rounded-2xl border bg-card p-4">
          <h3 className="font-semibold [overflow-wrap:anywhere]">{exerciseName}</h3>
          <dl className="grid grid-cols-3 gap-2">
            {[
              { label: "Max weight", source: maxWeight, value: maxWeight.weightLbs + " lb", detail: "× " + maxWeight.reps + " reps" },
              { label: "Est. 1RM", source: best1RM, value: best1RM.estimated + " lb", detail: best1RM.weightLbs + " × " + best1RM.reps },
              { label: "Best volume", source: maxSessionTonnage, value: maxSessionTonnage?.tonnage.toLocaleString("en-US") + " lb" },
            ].map(({ label, source, value, detail }) => <div key={label} className="min-w-0 text-xs text-muted-foreground">
              <dt>{label}</dt>
              <dd className="mt-1">
                {source ? <SourceLink source={source} results={data.results} edit={edit}
                  className="block min-h-11 w-full space-y-1 text-left [overflow-wrap:anywhere]">
                  <span className="block font-mono text-sm font-bold tabular-nums text-earned-gold">{value}</span>
                  {detail && <span className="block tabular-nums">{detail}</span>}
                  <span className="block">{shortDate(source.date)}</span>
                  {source.source === "result" && <span className="block font-medium text-action-selected">Added by hand</span>}
                </SourceLink> : "—"}
              </dd>
            </div>)}
          </dl>
          <div className="flex flex-wrap items-center justify-end gap-4 border-t pt-1">
            <SourceLink source={best1RM} results={data.results} edit={edit}
              className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-action-selected">
              View <ArrowUpRight aria-hidden className="size-3.5" />
            </SourceLink>
            <GoalAction measure={measure} goal={goal} edit={edit} />
          </div>
        </article>
      })}
    </div>
    <p className="text-xs text-muted-foreground">Estimated one-rep max uses the Epley formula. Only logged workouts count toward Best volume.</p>
  </>
}

export function HandResults({ results, sport, edit }: { results: PerformanceResult[]; sport: WorkoutType; edit: Edit }) {
  const rows = results.filter(row => row.sport === sport).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
  if (!rows.length) return null
  return <details key={sport} className="group rounded-2xl border bg-card">
    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-semibold [&::-webkit-details-marker]:hidden">
      Results you added <span className="text-sm tabular-nums text-muted-foreground">{rows.length}</span>
      <ChevronDown aria-hidden className="ml-auto size-4 text-muted-foreground group-open:rotate-180" />
    </summary>
    {rows.map(row => <button type="button" key={row.id} data-testid={"result-" + row.id}
      className="flex min-h-14 w-full items-center justify-between gap-3 border-t px-4 py-3 text-left text-sm hover:bg-muted"
      onClick={() => edit({ kind: "result", id: row.id, measure: row })}>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="block font-semibold">{row.metric === "weight" ? goalTitle({ ...row, targetValue: row.value })
          : measureTitle(row) + " · " + formatValue(row, row.value)}</span>
        <span className="block text-xs text-muted-foreground">{shortDate(row.date)}{row.notes && " · " + row.notes}</span>
      </span>
      <Pencil aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </button>)}
  </details>
}

export function TrackRecords({data,today,edit}: {data: PerformanceData; today: string; edit: Edit}) {
  const entries = data.performances.filter(p => p.sport === "track" && p.date <= today)
  return <div className="space-y-4">
    <p className="text-xs text-muted-foreground">Mile and longer are under Run.</p>
    {!entries.length && <p className="rounded-xl border p-4 text-sm">Log your first event or add a past result to see your records here.</p>}
    {trackGroups.map(group => {
      const events = trackEvents.filter(e => e.group === group && entries.some(p => p.activityDetail === e.key))
      if (!events.length) return null
      return <section key={group} className="space-y-2">
        <h3 className="font-semibold">{group}</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          {events.map(({key,label}) => {
            const measure = trackMeasure(key)
            const goal = data.goals.find(g => g.sport === "track" && g.activityDetail === key && !g.reached)
            const recent = entries.filter(p => p.activityDetail === key).sort((a,b) => b.date.localeCompare(a.date))
            const best = bestPerformance(measure, recent, today)
            if (!best) return null
            const gate = best.timing === "hand" && bestPerformance(measure,recent.filter(p => p.timing === "gates"),today)
            const speed = trackSpeed(key,best.value)
            return <article key={key} data-testid={"record-" + key} className="min-w-0 self-start rounded-2xl border bg-card px-4 pt-3">
              <details className="group">
                <summary className="cursor-pointer list-none space-y-1 pb-2 [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2">
                    <span className="mr-auto font-semibold">{label}</span>
                    <span className="font-mono font-bold text-earned-gold">{formatTrack(key,best.value)}</span>
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground group-open:rotate-180" aria-hidden />
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {shortDate(best.date)} · {recent.length} {recent.length === 1 ? "result" : "results"}
                    {best.timing && (best.timing === "hand" ? " · Hand timed" : " · Gates")}
                    {best.source === "result" && " · Added by hand"}
                  </span>
                  {speed && <span className="block text-sm tabular-nums">{key === "fly-10m" ? "Top speed" : "Average speed"} {speed}</span>}
                  {gate && <span className="block text-sm tabular-nums">Best gate time {formatTrack(key,gate.value)}</span>}
                </summary>
                <div className="divide-y border-t text-sm">
                  {recent.slice(0,10).map((p,i) => <SourceLink key={i} source={p} results={data.results} edit={edit}
                    className="flex min-h-11 w-full items-center justify-between gap-1 text-left hover:bg-muted">
                    <span>{shortDate(p.date)}{p.source === "result" && <span className="block text-xs text-action-selected">Added by hand</span>}</span>
                    <span className="text-right font-mono">{formatTrack(key,p.value!)}
                      {p.timing && <span className="block font-sans text-xs text-muted-foreground">{p.timing === "hand" ? "Hand timed" : "Gates"}</span>}
                    </span>
                    <ArrowUpRight className="size-4 text-action-selected" />
                  </SourceLink>)}
                </div>
              </details>
              <div className="flex justify-end border-t"><GoalAction measure={measure} goal={goal} edit={edit}/></div>
            </article>
          })}
        </div>
      </section>
    })}
  </div>
}
