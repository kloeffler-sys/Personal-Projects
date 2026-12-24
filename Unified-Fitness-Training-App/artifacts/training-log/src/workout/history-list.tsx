import { EditSessionLink } from "@/components/edit-session-link"
import { LinkedRace } from "@/components/race-result"
import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation } from "wouter"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  deleteLiftSession, deleteRun, deleteTrainingActivity,
  useListLiftSessions, useListRuns, useListTrainingActivities,
} from "@workspace/api-client-react"
import { ArrowRight, ChevronDown, Repeat2, Search, Trash2 } from "lucide-react"
import { ActivitySelect } from "@/components/activity-select"
import { ActivityTypePicker } from "@/components/activity-type-picker"
import { TrackAttempts } from "@/components/track-attempts"
import { detailOptions, type ActivityDetail } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useToast } from "@/hooks/use-toast"
import { invalidateTraining } from "@/lib/invalidate-training"
import { cn } from "@/lib/utils"
import { dialogStyle, panel, SportIcon } from "./shared"
import { historyItems, historySelection, historyUrl, matchesHistory, shortDate, type HistoryItem } from "./history"

const removeSession = { lift: deleteLiftSession, run: deleteRun, activity: deleteTrainingActivity }

export function HistoryList({ params, canRepeat }: { params: URLSearchParams; canRepeat: boolean }) {
  const [, navigate] = useLocation()
  const { sport, expanded } = historySelection(params)
  const [search, setSearch] = useState("")
  const [type, setType] = useState<ActivityDetail | null>(null)
  const selectedType = detailOptions(sport).find(option => option.value === type)?.value
  const [deleting, setDeleting] = useState<HistoryItem | null>(null)
  const { toast } = useToast()
  const client = useQueryClient()
  const lifts = useListLiftSessions()
  const runs = useListRuns()
  const activities = useListTrainingActivities()
  const queries = sport === "all" ? [lifts, runs, activities] : [sport === "strength" ? lifts : sport === "run" ? runs : activities]
  const failed = queries.filter(query => query.isError)
  const loading = queries.some(query => query.isLoading)
  const items = useMemo(() => historyItems(lifts.data ?? [], runs.data ?? [], activities.data ?? []),
    [lifts.data, runs.data, activities.data])
  const matches = items.filter(item => matchesHistory(item, sport, search, selectedType))
  const focused = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!loading && expanded) focused.current?.scrollIntoView({ block: "nearest" })
  }, [expanded, loading, items])

  const remove = useMutation({
    mutationFn: (item: HistoryItem) => removeSession[item.kind](item.id),
    onSuccess: () => {
      invalidateTraining(client)
      setDeleting(null)
      navigate(historyUrl(sport), { replace: true })
      toast({ title: "Workout deleted" })
    },
  })

  return <>
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <ActivitySelect includeAll value={sport} onValueChange={value => { setType(null); navigate(historyUrl(value), { replace: true }) }}
        className="h-11 w-full shrink-0 rounded-xl sm:w-48" />
      <ActivityTypePicker sport={sport} value={selectedType} onChange={setType} />
      <label className="relative block min-w-0 flex-1">
        <Search className="absolute left-3 top-3.5 size-4 text-muted-foreground" />
        <Input aria-label="Search workouts" type="search" className="h-11 rounded-xl pl-10" placeholder="Search workouts, exercises or dates"
          value={search} onChange={event => setSearch(event.target.value)} />
      </label>
    </div>
    {!!failed.length && <p role="alert" className="text-sm text-destructive">
      Some workouts couldn’t load. <button className="font-semibold text-primary underline" onClick={() => failed.forEach(query => void query.refetch())}>Retry</button>
    </p>}
    <div className={cn(panel, "divide-y divide-border/70 overflow-hidden empty:hidden")}>
      {loading ? <p role="status" className="p-6 text-sm">Loading history…</p>
        : !matches.length ? !failed.length && <div className="px-5 py-9 text-center">
          {search || sport !== "all" ? <>
            <p className="font-semibold">No matching workouts</p>
            <button className="mt-1 text-sm font-semibold text-primary hover:underline"
              onClick={() => { setSearch(""); setType(null); navigate(historyUrl("all"), { replace: true }) }}>Clear filters</button>
          </> : <>
            <p className="font-semibold">No saved workouts yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Finish a workout or log an activity to see it here.</p>
          </>}
        </div>
        : matches.map(item => {
          const key = `${item.kind}=${item.id}`
          const open = expanded === key && params.get("tab") === "history"
          const date = shortDate(item.date)
          const label = `${item.name} from ${date}`
          return <div key={key} ref={open ? focused : undefined} className={cn("scroll-mb-20 sm:scroll-mb-2", open && "bg-muted/30")}>
            <div className="flex items-center gap-1 pr-2 sm:pr-4">
              <button aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left transition hover:bg-muted/50 sm:gap-4 sm:p-4"
                onClick={() => navigate(historyUrl(sport, open ? "" : key), { replace: true })}>
                <SportIcon sport={item.sport} className="size-9 sm:size-10" />
                <span className="min-w-0 flex-1">
                  <span className={cn("block font-semibold", open ? "break-words" : "truncate")}>{item.name}</span>
                  <span className="block text-sm font-mono tabular-nums text-muted-foreground">{item.summary}</span>
                  <time dateTime={item.date} className="mt-1 block text-xs text-muted-foreground sm:hidden">{date}</time>
                </span>
                <time dateTime={item.date} className="hidden text-sm text-muted-foreground sm:block">{date}</time>
                <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
              </button>
              {canRepeat && <Button asChild variant="ghost" className="size-11 shrink-0 gap-2 px-0 text-primary hover:bg-primary/10 hover:text-action-selected sm:w-auto sm:px-3">
                <Link href={`/workout?${key}&from=history&sport=${sport}`} replace aria-label={`Repeat ${label}`}
                  title={`Repeat ${label}`} data-testid={`repeat-${item.kind}-${item.id}`}>
                  <Repeat2 className="size-4" /><span className="hidden sm:inline">Repeat</span>
                </Link>
              </Button>}
            </div>
            {open && <div className="space-y-2 px-4 pb-3 text-sm sm:pl-[4.5rem]">
              {item.eventId && <LinkedRace eventId={item.eventId} />}
              {item.sport === "track" && <TrackAttempts results={item.results} />}
              {item.details && <p className={cn("break-words", item.kind === "run" && "font-mono tabular-nums")}>{item.details}</p>}
              {item.notes && <p className="whitespace-pre-wrap break-words text-muted-foreground">{item.notes}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <EditSessionLink kind={item.kind} id={item.id} />
                {item.kind === "lift" && <Link href={`/lifts/${item.id}`} className="flex min-h-10 items-center gap-1 font-semibold text-primary hover:underline">
                  View sets <ArrowRight className="size-4" />
                </Link>}
                <Button variant="ghost" className="ml-auto gap-2 px-2 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                  aria-label={`Delete ${label}`} data-testid={`delete-${item.kind}-${item.id}`} onClick={() => { remove.reset(); setDeleting(item) }}>
                  <Trash2 className="size-4" />Delete
                </Button>
              </div>
            </div>}
          </div>
        })}
    </div>
    {deleting && <AlertDialog open onOpenChange={open => { if (!open && !remove.isPending) setDeleting(null) }}>
      <AlertDialogContent className={dialogStyle}>
        <AlertDialogTitle>Delete this workout?</AlertDialogTitle>
        <AlertDialogDescription className="break-words">
          This permanently removes {deleting.name} from {shortDate(deleting.date)} and updates your training history and records.
        </AlertDialogDescription>
        {remove.isError && <p role="alert" className="text-sm text-destructive">Couldn’t delete this workout. Try again.</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(deleting)}>
            {remove.isPending ? "Deleting…" : "Delete workout"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>}
  </>
}
