import { useMemo } from "react"
import { Link, useLocation } from "wouter"
import { useListLiftSessions, useListRuns, useListTrainingActivities } from "@workspace/api-client-react"
import { ChevronRight, Repeat2, Search } from "lucide-react"
import { ActivitySelect } from "@/components/activity-select"
import { ActivityTypePicker } from "@/components/activity-type-picker"
import { detailOptions, type ActivityDetail } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { panel, SportIcon } from "./shared"
import { activityHref, historyItems, historySelection, historyUrl, matchesHistory, shortDate } from "./history"

export function HistoryList({ params, canRepeat }: { params: URLSearchParams; canRepeat: boolean }) {
  const [, navigate] = useLocation()
  const { sport } = historySelection(params)
  const search = params.get("q") ?? ""
  const selectedType = detailOptions(sport).find(option => option.value === params.get("detail"))?.value
  function filter(next: string, detail?: ActivityDetail | null) {
    const url = new URLSearchParams({ tab: "history" })
    if (sport !== "all") url.set("sport", sport)
    if (next) url.set("q", next)
    if (detail) url.set("detail", detail)
    navigate("/workout?" + url, { replace: true })
  }
  const lifts = useListLiftSessions()
  const runs = useListRuns()
  const activities = useListTrainingActivities()
  const queries = sport === "all" ? [lifts, runs, activities] : [sport === "strength" ? lifts : sport === "run" ? runs : activities]
  const failed = queries.filter(query => query.isError)
  const loading = queries.some(query => query.isLoading)
  const items = useMemo(() => historyItems(lifts.data ?? [], runs.data ?? [], activities.data ?? []),
    [lifts.data, runs.data, activities.data])
  const matches = items.filter(item => matchesHistory(item, sport, search, selectedType))

  return <>
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <ActivitySelect includeAll value={sport} onValueChange={value => { navigate(historyUrl(value), { replace: true }) }}
        className="h-11 w-full shrink-0 rounded-xl sm:w-48" />
      <ActivityTypePicker sport={sport} value={selectedType} onChange={v => filter(search, v)} />
      <label className="relative block min-w-0 flex-1">
        <Search className="absolute left-3 top-3.5 size-4 text-muted-foreground" />
        <Input aria-label="Search workouts" type="search" className="h-11 rounded-xl pl-10" placeholder="Search workouts, exercises or dates"
          value={search} onChange={event => filter(event.target.value, selectedType)} />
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
              onClick={() => { navigate(historyUrl("all"), { replace: true }) }}>Clear filters</button>
          </> : <>
            <p className="font-semibold">No saved workouts yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Finish a workout or log an activity to see it here.</p>
          </>}
        </div>
        : matches.map(item => {
          const key = `${item.kind}=${item.id}`
          const date = shortDate(item.date)
          const label = `${item.name} from ${date}`
          return <div key={key} className="flex items-center gap-1 pr-2 sm:pr-4">
              <Link href={activityHref(item.kind, item.id)} className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left transition hover:bg-muted/50 sm:gap-4 sm:p-4">
                <SportIcon sport={item.sport} className="size-9 sm:size-10" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{item.name}</span>
                  <span className="block text-sm font-mono tabular-nums text-muted-foreground">{item.summary}</span>
                  <time dateTime={item.date} className="mt-1 block text-xs text-muted-foreground sm:hidden">{date}</time>
                </span>
                <time dateTime={item.date} className="hidden text-sm text-muted-foreground sm:block">{date}</time>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
              {canRepeat && <Button asChild variant="ghost" className="size-11 shrink-0 gap-2 px-0 text-primary hover:bg-primary/10 hover:text-action-selected sm:w-auto sm:px-3">
                <Link href={`/workout?${key}&from=history&sport=${sport}`} replace aria-label={`Repeat ${label}`}
                  title={`Repeat ${label}`} data-testid={`repeat-${item.kind}-${item.id}`}>
                  <Repeat2 className="size-4" /><span className="hidden sm:inline">Repeat</span>
                </Link>
              </Button>}
          </div>
        })}
    </div>
  </>
}
