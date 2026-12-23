import { useMemo, useState } from "react"
import { Link, useLocation, useSearch } from "wouter"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  getGetTrainingProfileQueryKey, getLiftSession, getRun, listTrainingActivities, type TrainingProfile,
} from "@workspace/api-client-react"
import { AlertTriangle, ChevronRight, ChevronUp, ClipboardList, Ellipsis, History, Play, Plus, Search, Timer } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { fetchPlannedStart } from "@/lib/plans"
import { plannedDetails } from "@/lib/plan-days"
import { cn } from "@/lib/utils"
import { historySelection, historyUrl, shortDate } from "./history"
import { HistoryList } from "./history-list"
import { fetchTemplates } from "@/pages/templates"
import { quickStartTiles, sportNames, startWorkout, types, type Sport, type Start } from "./model"
import { caption, dialogStyle, panel, SportIcon, sportsHint } from "./shared"
import { useWorkout } from "./context"

async function selection(query: string): Promise<Start> {
  const params = new URLSearchParams(query)
  const sport = types.find(type => type === params.get("type"))
  if (sport && (params.has("planId") || params.has("sessionId"))) {
    return { sport, plan: await fetchPlannedStart(params, sport) }
  }
  if (sport) return { sport }
  if (params.has("lift")) return { lift: await getLiftSession(Number(params.get("lift"))) }
  if (params.has("run")) return { run: await getRun(Number(params.get("run"))) }
  if (params.has("activity")) {
    const activity = (await listTrainingActivities()).find(a => a.id === Number(params.get("activity")))
    if (activity) return { activity }
  }
  if (params.has("template")) {
    const template = (await fetchTemplates()).find(t => t.id === Number(params.get("template")))
    if (template) return { template }
  }
  throw new Error("Workout unavailable")
}

function WorkoutPreview({ query, close, start }: { query: string; close: () => void; start: (source: Start) => void }) {
  const selected = useQuery({ queryKey: ["workout-preview", query], queryFn: () => selection(query), retry: false, gcTime: 0 })
  const [templateId, setTemplateId] = useState("")
  const plan = selected.data?.plan
  const strengthPlan = !!(plan && selected.data && "sport" in selected.data && selected.data.sport === "strength")
  const templates = useQuery({ queryKey: ["templates"], queryFn: fetchTemplates, enabled: strengthPlan, retry: 1 })
  const source = useMemo<Start | undefined>(() => {
    const template = templates.data?.find(t => String(t.id) === templateId)
    return template && strengthPlan ? { template, plan } : selected.data
  }, [selected.data, templates.data, templateId, plan, strengthPlan])
  const workout = useMemo(() => source && startWorkout(source), [source])
  const dated = source && ("lift" in source ? source.lift : "run" in source ? source.run : "activity" in source ? source.activity : null)
  return <Dialog open onOpenChange={open => { if (!open) close() }}>
    <DialogContent className={dialogStyle}>
      <DialogTitle className="mr-5 break-words text-xl">{workout?.name || (selected.isError ? "Workout unavailable" : "Loading workout…")}</DialogTitle>
      <DialogDescription>
        {selected.isError ? selected.error.message
          : plan && workout ? [shortDate(plan.date), plan.competition && "Race / competition",
            plannedDetails({ ...plan, sport: workout.sport }, false), workout.reference].filter(Boolean).join(" · ")
          : dated ? `Repeat the workout from ${shortDate(dated.date)} with a fresh timer.`
          : source && "template" in source ? "Start with these targets and adjust each set as you go."
          : "Your timer starts when you begin the session."}
      </DialogDescription>
      {plan?.notes && <p className="whitespace-pre-wrap break-words text-sm">{plan.notes}</p>}
      {strengthPlan && <label className="space-y-2 text-sm font-medium">Attach a template (optional)
        <select className="block h-11 w-full rounded-lg border bg-background px-3" value={templateId}
          onChange={event => setTemplateId(event.target.value)}>
          <option value="">Start without a template</option>
          {templates.data?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        {templates.isError && <span role="alert" className="text-destructive">Couldn’t load templates. <button type="button" onClick={() => templates.refetch()} className="text-primary underline">Retry</button></span>}
      </label>}
      {workout?.exercises.length ? <ul className="divide-y divide-border">
        {workout.exercises.map(ex => <li key={ex.id} className="flex justify-between gap-4 py-3 text-sm">
          <span className="font-semibold break-words min-w-0">{ex.name}</span>
          <span className="shrink-0 text-muted-foreground"><span className="font-mono tabular-nums">{ex.sets.length}</span> {ex.sets.length === 1 ? "set" : "sets"}</span>
        </li>)}
      </ul> : null}
      {!plan && workout?.reference && <div className="rounded-xl bg-muted/50 p-4">
        <p className={caption}>Previous effort</p><p className="mt-1 font-mono tabular-nums">{workout.reference}</p>
      </div>}
      {source && <Button className="h-12 gap-2 text-base" onClick={() => start(source)}><Play className="size-4 fill-current" />Start workout</Button>}
      {selected.isError && <Button onClick={() => selected.refetch()}>Retry</Button>}
    </DialogContent>
  </Dialog>
}

function TemplateList() {
  const [filter, setFilter] = useState("")
  const templates = useQuery({ queryKey: ["templates"], queryFn: fetchTemplates, retry: 1 })
  const matches = templates.data?.filter(template => [template.name, ...template.exercises.map(ex => ex.exerciseName)]
    .join(" ").toLowerCase().includes(filter.trim().toLowerCase()))

  return <>
    {!!templates.data?.length && <label className="relative block">
      <Search className="absolute left-3 top-3.5 size-4 text-muted-foreground" />
      <Input aria-label="Search workouts" type="search" className="h-11 rounded-xl pl-10" placeholder="Search templates or exercises"
        value={filter} onChange={event => setFilter(event.target.value)} />
    </label>}
    <div className={cn(panel, "divide-y divide-border/70 overflow-hidden")}>
      {templates.isLoading ? <p role="status" className="p-6 text-sm">Loading…</p>
        : templates.isError ? <div role="alert" className="p-5 text-sm text-destructive">Could not load templates. <button className="ml-1 text-primary underline" onClick={() => templates.refetch()}>Retry</button></div>
        : !matches?.length ? <div className="px-5 py-9 text-center">
          <p className="font-semibold">{filter ? "No matches" : "No templates yet"}</p>
          <p className="mt-1 text-sm text-muted-foreground">{filter ? "Try another exercise or workout name." : "Create a strength routine or start a new session above."}</p>
        </div>
        : matches.map(template => <Link key={template.id} href={`/workout?template=${template.id}`} replace
          className="flex w-full items-center gap-3 p-4 text-left transition hover:bg-muted/50 sm:gap-4 sm:px-5">
          <SportIcon sport="strength" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{template.name}</span>
            <span className="block truncate text-sm text-muted-foreground">
              <span className="font-mono tabular-nums">{template.exercises.reduce((sum, ex) => sum + ex.defaultSets, 0)}</span> sets · {template.exercises.map(ex => ex.exerciseName).join(", ")}
            </span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
        </Link>)}
    </div>
  </>
}

function QuickStart({ start }: { start: (source: Start) => void }) {
  const client = useQueryClient()
  // Layout loads the profile. Snapshot it on entry so a late response can't
  // move a tile from under someone's finger.
  const [{ primary, more }] = useState(() =>
    quickStartTiles(client.getQueryData<TrainingProfile>(getGetTrainingProfileQueryKey())?.favoriteModalities))
  const [expanded, setExpanded] = useState(false)
  const tile = cn(panel, "group flex min-w-0 flex-col items-center justify-center gap-2 py-3 text-xs font-semibold transition hover:border-primary/70 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-primary max-[360px]:text-[11px] sm:py-4 sm:text-sm lg:max-xl:text-xs")
  const activity = (sport: Sport) => <button key={sport} type="button" onClick={() => start({ sport })}
    title={sport === "sports" ? sportsHint : undefined} className={tile}>
    <SportIcon sport={sport} className="transition-transform group-hover:scale-110" />
    <span>{sportNames[sport]}</span>
  </button>
  return <section aria-label="Quick start">
    <h2 className="mb-3 text-lg font-semibold">Quick start</h2>
    <div className="grid grid-cols-4 gap-2 lg:grid-cols-8">
      {primary.map(activity)}
      <button type="button" aria-controls="more-activities" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className={cn(tile, "aria-expanded:border-primary/60 aria-expanded:bg-primary/10 aria-expanded:text-action-selected")}>
        <span className="grid size-10 place-items-center rounded-xl bg-muted">
          {expanded ? <ChevronUp aria-hidden className="size-5" /> : <Ellipsis aria-hidden className="size-5" />}
        </span>
        <span>More</span>
      </button>
    </div>
    <div id="more-activities" hidden={!expanded} className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
      {more.map(activity)}
    </div>
  </section>
}

export function Launcher() {
  const { workout, update, warning } = useWorkout()
  const [, navigate] = useLocation()
  const query = useSearch()
  const params = new URLSearchParams(query)
  const inHistory = params.get("tab") === "history" || params.get("from") === "history" || !!workout
  const showPreview = !workout && params.get("tab") !== "history" &&
    ["lift", "run", "activity", "type", "template"].some(key => params.has(key))

  function close() {
    navigate(inHistory ? historyUrl(historySelection(params).sport) : "/workout", { replace: true })
  }
  function start(source: Start) {
    if (workout) return
    update(startWorkout(source))
    navigate("/workout", { replace: true })
  }

  return <div className="mx-auto max-w-4xl space-y-7 pb-6">
    <header className="space-y-1">
      <p className={cn(caption, "flex items-center gap-2")}><Timer className="size-4" />Training log</p>
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{inHistory ? "Workout history" : "Start a workout"}</h1>
    </header>
    {warning && <p role="alert" className="rounded-lg border p-3 text-sm text-foreground"><AlertTriangle aria-hidden className="mr-2 inline size-4 align-text-bottom" />{warning}</p>}
    {!inHistory && <QuickStart start={start} />}
    <section className="space-y-4">
      {!workout && <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={inHistory ? "history" : "templates"} onValueChange={value => {
          navigate(value === "history" ? historyUrl("all") : "/workout", { replace: true })
        }}>
          <TabsList className="h-11 rounded-xl">
            <TabsTrigger className="h-9 gap-2 rounded-lg" value="templates"><ClipboardList className="size-4" />Templates</TabsTrigger>
            <TabsTrigger className="h-9 gap-2 rounded-lg" value="history"><History className="size-4" />History</TabsTrigger>
          </TabsList>
        </Tabs>
        {inHistory ? <Link href="/workout" className="flex min-h-10 items-center gap-1 text-sm font-semibold text-primary hover:underline">
          <Play className="size-4" />Quick start
        </Link> : <div className="flex items-center gap-4 text-sm font-semibold">
          <Link href="/templates" className="text-primary hover:underline">Manage templates</Link>
          <Link href="/templates/new" className="flex items-center gap-1 text-primary hover:underline"><Plus className="size-4" />New template</Link>
        </div>}
      </div>}
      {inHistory ? <HistoryList params={params} canRepeat={!workout} /> : <TemplateList />}
    </section>
    {showPreview && <WorkoutPreview query={query} close={close} start={start} />}
  </div>
}
