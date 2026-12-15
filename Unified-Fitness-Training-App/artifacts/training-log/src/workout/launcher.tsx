import { useMemo, useState } from "react"
import { Link, useLocation, useSearch } from "wouter"
import { useQuery } from "@tanstack/react-query"
import {
  getLiftSession, getRun, listLiftSessions, listRuns, listTrainingActivities,
} from "@workspace/api-client-react"
import { ChevronRight, ClipboardList, History, Play, Plus, Search, Timer } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { trainingDate } from "@/lib/training"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { fetchTemplates } from "@/pages/templates"
import { sportNames, startWorkout, types, type Sport, type Start } from "./model"
import { caption, dialogStyle, panel, SportIcon } from "./shared"
import { useWorkout } from "./context"

interface Option {
  url: string
  sport: Sport
  name: string
  detail: string
  date?: string
  createdAt?: string
  searchTerms?: string
}

function shortDate(day: string) {
  return trainingDate(day).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
}

async function historyOptions(): Promise<Option[]> {
  const [lifts, runs, activities] = await Promise.all([listLiftSessions(), listRuns(), listTrainingActivities()])
  const options: Option[] = [
    ...lifts.map(lift => ({
      url: `lift=${lift.id}`, sport: "strength" as const, name: lift.name || "Strength",
      date: lift.date, createdAt: lift.createdAt, searchTerms: lift.notes ?? "",
      detail: [`${lift.setCount} sets`, lift.exerciseNames.join(", ") || lift.notes].filter(Boolean).join(" · "),
    })),
    ...runs.map(run => ({
      url: `run=${run.id}`, sport: "run" as const, name: `${run.type} run`,
      date: run.date, createdAt: run.createdAt, searchTerms: run.notes ?? "",
      detail: `${run.distanceMiles} mi · ${formatWorkoutDuration(run.durationSeconds)}`,
    })),
    ...activities.map(a => ({
      url: `activity=${a.id}`, sport: a.activityType, name: sportNames[a.activityType],
      date: a.date, createdAt: a.createdAt, searchTerms: a.notes ?? "",
      detail: [a.distanceMiles ? `${a.distanceMiles} mi` : "", formatWorkoutDuration(a.durationSeconds ?? a.durationMinutes * 60)].filter(Boolean).join(" · "),
    })),
  ]
  return options.sort((a, b) => b.date!.localeCompare(a.date!) || b.createdAt!.localeCompare(a.createdAt!))
}

async function selection(query: string): Promise<Start> {
  const params = new URLSearchParams(query)
  const sport = types.find(type => type === params.get("type"))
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
  const source = selected.data
  const workout = useMemo(() => source && startWorkout(source), [source])
  const dated = source && ("lift" in source ? source.lift : "run" in source ? source.run : "activity" in source ? source.activity : null)
  return <Dialog open onOpenChange={open => { if (!open) close() }}>
    <DialogContent className={dialogStyle}>
      <DialogTitle className="mr-5 text-xl">{workout?.name || (selected.isError ? "Workout unavailable" : "Loading workout…")}</DialogTitle>
      <DialogDescription>
        {selected.isError ? "This workout could not be loaded. Check your connection or pick another session."
          : dated ? `Repeat the workout from ${shortDate(dated.date)} with a fresh timer.`
          : source && "template" in source ? "Start with these targets and adjust each set as you go."
          : "Your timer starts when you begin the session."}
      </DialogDescription>
      {workout?.exercises.length ? <ul className="divide-y divide-border">
        {workout.exercises.map(ex => <li key={ex.id} className="flex justify-between gap-4 py-3 text-sm">
          <span className="font-semibold break-words min-w-0">{ex.name}</span>
          <span className="shrink-0 text-muted-foreground">{ex.sets.length} {ex.sets.length === 1 ? "set" : "sets"}</span>
        </li>)}
      </ul> : null}
      {workout?.reference && <div className="rounded-xl bg-muted/50 p-4">
        <p className={caption}>Previous effort</p><p className="mt-1 font-mono">{workout.reference}</p>
      </div>}
      {source && <Button className="h-12 gap-2 text-base" onClick={() => start(source)}><Play className="size-4 fill-current" />Start workout</Button>}
      {selected.isError && <Button onClick={() => selected.refetch()}>Retry</Button>}
    </DialogContent>
  </Dialog>
}

export function Launcher() {
  const { update, warning } = useWorkout()
  const [, navigate] = useLocation()
  const query = useSearch()
  const historyLink = query === "tab=history"
  const [tab, setTab] = useState(historyLink ? "history" : "templates")
  const [filter, setFilter] = useState("")
  const templates = useQuery({ queryKey: ["templates"], queryFn: fetchTemplates, retry: 1 })
  const history = useQuery({ queryKey: ["workout-history"], queryFn: historyOptions, enabled: tab === "history", retry: 1 })
  const isTemplates = tab === "templates"
  const list = isTemplates ? templates : history
  const items: Option[] = isTemplates ? (templates.data ?? []).map(template => ({
    url: `template=${template.id}`, sport: "strength", name: template.name,
    detail: [`${template.exercises.reduce((sum, ex) => sum + ex.defaultSets, 0)} sets`,
      template.exercises.map(ex => ex.exerciseName).join(", ")].join(" · "),
  })) : history.data ?? []
  const matches = items.filter(item =>
    [item.name, item.detail, item.date, item.date && shortDate(item.date), item.searchTerms, sportNames[item.sport]]
      .join(" ").toLowerCase().includes(filter.trim().toLowerCase()))

  function close() { navigate("/workout", { replace: true }) }
  function start(source: Start) {
    update(startWorkout(source))
    close()
  }

  return <div className="mx-auto max-w-4xl space-y-7 pb-6">
    <header className="space-y-1">
      <p className={cn(caption, "flex items-center gap-2 text-primary")}><Timer className="size-4" />Training log</p>
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Start a workout</h1>
    </header>
    {warning && <p role="alert" className="text-sm text-amber-400">{warning}</p>}
    <section aria-label="Quick start">
      <h2 className="mb-3 text-lg font-semibold">Quick start</h2>
      <div className="grid grid-cols-12 gap-2 lg:grid-cols-7">
        {types.map((sport, index) => <button key={sport} onClick={() => start({ sport })}
          className={cn(panel, index < 4 ? "col-span-3" : "col-span-4", "group flex flex-col items-center justify-center gap-2 py-3 text-sm font-semibold transition lg:col-span-1 sm:py-4 hover:border-primary/70 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-primary")}>
          <SportIcon sport={sport} className="transition-transform group-hover:scale-110" />
          <span>{sportNames[sport]}</span>
        </button>)}
      </div>
    </section>
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={value => {
          setTab(value)
          setFilter("")
          navigate(value === "history" ? "/workout?tab=history" : "/workout", { replace: true })
        }}>
          <TabsList className="h-11 rounded-xl">
            <TabsTrigger className="h-9 gap-2 rounded-lg" value="templates"><ClipboardList className="size-4" />Templates</TabsTrigger>
            <TabsTrigger className="h-9 gap-2 rounded-lg" value="history"><History className="size-4" />History</TabsTrigger>
          </TabsList>
        </Tabs>
        {isTemplates && <Link href="/templates/new" className="flex items-center gap-1 text-sm font-semibold text-primary hover:underline"><Plus className="size-4" />New template</Link>}
      </div>
      {items.length > 0 && <label className="relative block">
        <Search className="absolute left-3 top-3.5 size-4 text-muted-foreground" />
        <Input aria-label="Search workouts" type="search" className="h-11 rounded-xl pl-10" placeholder={isTemplates ? "Search templates or exercises" : "Search workouts, exercises or dates"}
          value={filter} onChange={event => setFilter(event.target.value)} />
      </label>}
      <div className={cn(panel, "divide-y divide-border/70 overflow-hidden")}>
        {list.isLoading ? <p role="status" className="p-6 text-sm">Loading…</p>
          : list.isError ? <div role="alert" className="p-5 text-sm">Could not load {tab}. <button className="ml-1 text-primary underline" onClick={() => list.refetch()}>Retry</button></div>
          : !matches.length ? <div className="px-5 py-9 text-center">
            <p className="font-semibold">{filter ? "No matches" : isTemplates ? "No templates yet" : "No saved workouts yet"}</p>
            <p className="mt-1 text-sm text-muted-foreground">{filter ? "Try another exercise or workout name." : isTemplates
              ? "Create a strength routine or start a new session above." : "Finish a session to repeat it here."}</p>
          </div>
          : matches.map(item => <button key={item.url} onClick={() => navigate(`/workout?${item.url}`, { replace: true })}
            className="flex w-full items-center gap-3 p-4 text-left transition hover:bg-muted/50 sm:gap-4 sm:px-5">
            <SportIcon sport={item.sport} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{item.name}</span>
              <span className="block truncate text-sm text-muted-foreground">{item.detail}</span>
              {item.date && <span className="mt-1 block text-xs text-muted-foreground sm:hidden">{shortDate(item.date)}</span>}
            </span>
            {item.date && <span className="hidden text-sm text-muted-foreground sm:block">{shortDate(item.date)}</span>}
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
          </button>)}
      </div>
    </section>
    {query && !historyLink && <WorkoutPreview query={query}
      close={() => isTemplates ? close() : navigate("/workout?tab=history", { replace: true })} start={start} />}
  </div>
}
