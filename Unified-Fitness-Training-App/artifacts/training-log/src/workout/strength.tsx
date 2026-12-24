import { useState } from "react"
import { AlertTriangle, Check, ChevronDown, Dumbbell, History, Plus, Search, Trash2, X } from "lucide-react"
import { useGetExerciseNames, useGetPreviousLiftSets, type PreviousLiftExercise } from "@workspace/api-client-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { trainingDate } from "@/lib/training"
import { keyFor, newExercise, newSet, previousRows, setIssue, type Workout, type WorkoutExercise, type WorkoutSet } from "./model"
import { caption, dialogStyle, panel } from "./shared"

function ExercisePicker({ history, add, close }: {
  history: PreviousLiftExercise[]
  add: (exercise: WorkoutExercise) => void
  close: () => void
}) {
  const { data: names, isLoading } = useGetExerciseNames()
  const [search, setSearch] = useState("")
  const latest = new Map(history.map(item => [keyFor(item.exerciseName), item]))
  const query = keyFor(search)
  const catalogue = new Map((names ?? []).map(name => [keyFor(name), name]))
  history.forEach(ex => catalogue.set(keyFor(ex.exerciseName), ex.exerciseName))
  const matches = [...catalogue].filter(([key]) => key.includes(query))
    .sort(([a], [b]) => Number(b === query) - Number(a === query) ||
      Number(latest.has(b)) - Number(latest.has(a)) || a.localeCompare(b))

  function choose(name: string) {
    const previous = latest.get(keyFor(name))
    add(newExercise(name, previous?.sets.map(set => newSet(set.weightLbs, set.reps))))
  }

  return <Dialog open onOpenChange={open => { if (!open) close() }}>
    <DialogContent className={dialogStyle}>
      <DialogTitle>Add exercise</DialogTitle>
      <DialogDescription>Choose a movement to reuse your last sets, or enter a new name.</DialogDescription>
      <form onSubmit={event => {
        event.preventDefault()
        if (query) choose(catalogue.get(query) ?? search.trim())
      }} className="relative">
        <Search className="absolute left-3 top-3.5 size-4 text-muted-foreground" />
        <Input autoFocus maxLength={100} aria-label="Exercise name" className="h-11 pl-10 text-base" placeholder="Search or name an exercise"
          value={search} onChange={e => setSearch(e.target.value)} />
      </form>
      <div className="max-h-[45dvh] overflow-y-auto overscroll-contain divide-y divide-border/70">
        {query && !catalogue.has(query) && <button onClick={() => choose(search.trim())}
          className="flex w-full items-center gap-2 py-3 text-left font-semibold text-primary">
          <Plus className="size-4 shrink-0" /><span className="break-all">Add “{search.trim()}”</span>
        </button>}
        {isLoading && !history.length && <p className="py-2 text-sm text-muted-foreground">Loading exercises…</p>}
        {matches.map(([key, name]) => {
          const last = latest.get(key)
          return <button key={key} className="flex min-h-12 w-full items-center gap-3 rounded-md px-1 py-2 text-left hover:bg-muted"
            onClick={() => choose(name)}>
            <span className="flex-1 break-words font-medium">{name}</span>
            {last && <span className="shrink-0 text-xs text-muted-foreground"><span className="font-mono tabular-nums">{last.sets.length}</span> previous {last.sets.length === 1 ? "set" : "sets"}</span>}
            <Plus aria-hidden className="size-4 shrink-0 text-primary" />
          </button>
        })}
      </div>
    </DialogContent>
  </Dialog>
}

const grid = "grid grid-cols-[1.45rem_minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,.8fr)_minmax(0,.72fr)_2.4rem_1.4rem] items-center gap-1 sm:grid-cols-[2rem_1.5fr_1fr_1fr_1fr_2.75rem_2rem] sm:gap-3"

function ExerciseCard({ exercise, last, offset, index, change, remove, loading }: {
  exercise: WorkoutExercise
  last?: PreviousLiftExercise
  offset: number
  index: number
  change: (exercise: WorkoutExercise) => void
  remove: () => void
  loading: boolean
}) {
  const [problem, setProblem] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [pending, setPending] = useState<"exercise" | string | null>(null)
  const { sets, name } = exercise
  const done = sets.filter(row => row.done).length
  const allDone = sets.length === done
  function replaceRows(rows: WorkoutSet[]) { change({ ...exercise, sets: rows }) }
  function edit(row: WorkoutSet, patch: Partial<WorkoutSet>) {
    setProblem(null)
    const next = { ...row, ...patch }
    if (next.done && setIssue(next)) next.done = false
    replaceRows(sets.map(s => s === row ? next : s))
  }
  function removeRow(id: string) {
    if (id === "exercise") remove()
    else replaceRows(sets.filter(s => s.id !== id))
    setPending(null)
  }
  function append() {
    const previous = sets[sets.length - 1]
    const match = last?.sets[offset + sets.length]
    replaceRows([...sets, match ? newSet(match.weightLbs, match.reps) : newSet(previous?.weight, previous?.reps)])
  }

  return <section aria-label={name} className={cn(panel, "overflow-hidden", allDone && "border-success/35")}>
    <div className="flex items-center gap-3 px-3 pb-3 pt-4 sm:px-5">
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl font-mono tabular-nums text-sm", allDone ? "bg-success/15 text-success-foreground" : "bg-muted text-muted-foreground")}>
        {allDone ? <Check className="size-5" /> : String(index + 1).padStart(2, "0")}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-lg font-semibold leading-tight tracking-tight">{name}</h2>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span><span className="font-mono tabular-nums">{done}/{sets.length}</span> sets</span>
          {last ? <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded}
            className="flex items-center gap-1 font-medium text-primary hover:underline">
            <History className="size-3" />Last {trainingDate(last.date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
            <ChevronDown className={cn("size-3", expanded && "rotate-180")} />
          </button> : <span>{loading ? "Checking history…" : "No previous sets"}</span>}
        </div>
      </div>
      <button aria-label={`Remove ${name}`} className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
        onClick={() => done ? setPending("exercise") : remove()}><Trash2 className="size-4" /></button>
    </div>
    {last && expanded && <div className="mx-3 mb-3 rounded-lg border bg-muted/30 p-3 sm:mx-5">
      <p className={caption}>All previous sets</p>
      <div className="mt-2 flex flex-wrap gap-2">{last.sets.map((previous, i) =>
        <span className="rounded-md border bg-background/60 px-2 py-1 text-sm font-mono tabular-nums" key={i}>{previous.weightLbs} lb × {previous.reps}</span>)}</div>
    </div>}
    <div className="px-2 sm:px-4">
      <div aria-hidden className={cn(grid, "pb-1.5 pt-2 text-center text-[10px] font-semibold uppercase tracking-wide text-muted-foreground sm:text-xs")}>
        <span>Set</span><span>Previous</span><span>Lb</span><span>Reps</span><span>RPE</span><span>Done</span>
      </div>
      {sets.map((row, i) => {
        const prior = last?.sets[offset + i]
        const label = `${name}, set ${i + 1}`
        return <div key={row.id} className={cn("rounded-lg py-1.5", row.done && "bg-success/15")}>
          <div className={grid}>
            <span className={cn("text-center font-mono tabular-nums text-xs", row.done ? "text-success-foreground" : "text-muted-foreground")}>{i + 1}</span>
            {prior ? <button className="min-h-10 text-center font-mono tabular-nums text-xs text-action-selected hover:underline sm:text-sm"
              title="Copy previous weight and reps" aria-label={`Copy ${prior.weightLbs} lb × ${prior.reps} to ${label}`}
              onClick={() => edit(row, { weight: String(prior.weightLbs), reps: String(prior.reps) })}>
              {prior.weightLbs} × {prior.reps}
            </button> : <span className="text-center text-muted-foreground">—</span>}
            {(["weight", "reps", "rpe"] as const).map(field => <Input key={field} inputMode={field === "weight" ? "decimal" : "numeric"}
              aria-label={`${label}, ${field === "weight" ? "weight in pounds" : field === "rpe" ? "RPE" : "reps"}`}
              className={cn("h-11 min-w-0 bg-background/70 px-0.5 text-center text-base font-mono tabular-nums", row.done && "border-success/25")}
              placeholder="–" autoComplete="off" value={row[field]} onChange={event => edit(row, { [field]: event.target.value })} />)}
            <button role="checkbox" aria-label={`Complete ${label}`} aria-checked={row.done}
              className={cn("grid h-11 place-items-center rounded-lg border transition", row.done
                ? "border-success text-success-foreground" : "border-input bg-muted/40 text-muted-foreground hover:border-primary hover:text-primary")}
              onClick={() => {
                if (!row.done && setIssue(row)) setProblem(row.id)
                else edit(row, { done: !row.done })
              }}><Check className="size-5" strokeWidth={2.5} /></button>
            {sets.length > 1 && <button aria-label={`Remove ${label}`}
              onClick={() => row.done ? setPending(row.id) : removeRow(row.id)}
              className="grid h-11 place-items-center text-muted-foreground hover:text-destructive"><X className="size-4" /></button>}
          </div>
          {problem === row.id && !row.done && <p role="alert" className="mt-2 rounded-lg border p-3 text-sm text-foreground"><AlertTriangle aria-hidden className="mr-2 inline size-4 align-text-bottom" />{setIssue(row)}</p>}
        </div>
      })}
    </div>
    <button onClick={append} aria-label={`Add set to ${name}`} className="mt-2 flex h-12 w-full items-center justify-center gap-1.5 border-t text-sm font-semibold text-primary hover:bg-primary/5 hover:text-action-selected">
      <Plus className="size-4" />Add set
    </button>
    <Dialog open={pending !== null} onOpenChange={open => { if (!open) setPending(null) }}>
      <DialogContent className={dialogStyle}>
        <DialogTitle>Remove {pending === "exercise" ? name : "completed set"}?</DialogTitle>
        <DialogDescription>This removes completed work from the current session.</DialogDescription>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setPending(null)}>Keep</Button>
          <Button variant="destructive" onClick={() => pending && removeRow(pending)}>Remove</Button></div>
      </DialogContent>
    </Dialog>
  </section>
}

export function StrengthLog({ workout, update }: { workout: Workout; update: (w: Workout) => void }) {
  const [choosing, setChoosing] = useState(false)
  const previous = useGetPreviousLiftSets({ date: workout.date })
  const history = previous.data ?? []
  const rows = previousRows(workout.exercises, history)
  const change = (exercises: WorkoutExercise[]) => update({ ...workout, exercises })
  return <div className="space-y-4">
    <label className="block">
      <span className={caption}>Workout name</span>
      <Input maxLength={120} value={workout.name} placeholder="Strength" onChange={e => update({ ...workout, name: e.target.value })}
        className="mt-1 h-12 rounded-xl bg-card text-lg font-semibold" />
    </label>
    {workout.reference && <p className="text-sm text-muted-foreground font-mono tabular-nums">{workout.reference}</p>}
    {previous.isError && <p role="alert" className="rounded-lg border p-3 text-sm text-foreground"><AlertTriangle aria-hidden className="mr-2 inline size-4 align-text-bottom" />Previous sets are unavailable. <button className="text-primary underline" onClick={() => previous.refetch()}>Retry</button></p>}
    {!workout.exercises.length ? <div className={cn(panel, "flex flex-col items-center px-4 py-9 text-center")}>
      <Dumbbell className="mb-3 size-8 text-muted-foreground" />
      <h2 className="text-lg font-semibold">Add your first exercise</h2>
      <p className="mt-1 text-sm text-muted-foreground">Choose a previous lift or enter a new movement.</p>
      <Button className="mt-5 h-11 gap-2" onClick={() => setChoosing(true)}><Plus className="size-4" />Add exercise</Button>
    </div> : <>
      <p className="text-xs leading-relaxed text-muted-foreground">Tap a previous set to copy it. Use 0 lb for bodyweight. RPE is optional.</p>
      {workout.exercises.map((exercise, i) => <ExerciseCard key={exercise.id} index={i} exercise={exercise}
        loading={previous.isLoading} last={rows[i].history} offset={rows[i].offset}
        change={replacement => change(workout.exercises.map(ex => ex === exercise ? replacement : ex))}
        remove={() => change(workout.exercises.filter(ex => ex !== exercise))} />)}
      <Button variant="outline" className="h-12 w-full gap-2 rounded-xl border-dashed border-primary/60 text-primary hover:bg-primary/10 hover:text-action-selected"
        onClick={() => setChoosing(true)}><Plus className="size-4" />Add exercise</Button>
    </>}
    {choosing && <ExercisePicker history={history} close={() => setChoosing(false)}
      add={ex => { change([...workout.exercises, ex]); setChoosing(false) }} />}
  </div>
}
