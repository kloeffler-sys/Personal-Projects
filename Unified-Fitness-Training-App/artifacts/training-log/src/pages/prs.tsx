import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Flag, Plus, Trophy } from "lucide-react"
import { useLocation, useSearch } from "wouter"
import { RaceHistory } from "@/components/race-history"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { getLiftPRs } from "@workspace/api-client-react"
import { defaultMeasure, goalSports, type WorkoutType } from "@workspace/planning"
import { ActivitySelect } from "@/components/activity-select"
import { StatsError } from "@/components/activity-stats"
import { PerformanceDialog } from "@/components/performance-dialog"
import { GoalList } from "@/components/pr-goals"
import { TrackRecords, DistanceRecords, HandResults, LiftRecords } from "@/components/pr-records"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { usePerformances, type Editor } from "@/lib/goals"
import { useToday } from "@/hooks/use-today"

export default function PRs() {
  const [sport, setSport] = useState<WorkoutType>("run")
  const [editor, setEditor] = useState<Editor | null>(null)
  const today = useToday()
  const [, navigate] = useLocation()
  const racing = new URLSearchParams(useSearch()).get("tab") === "races"
  const data = usePerformances(today, !racing)
  const hintNeeded = data.goals.some(g => !g.reached && g.metric === "weight" && g.targetValue > 0 && g.reps === 1)
  const lifts = useQuery({
    queryKey: ["prsLifts", today], queryFn: ({ signal }) => getLiftPRs({ today }, { signal }),
    staleTime: 60_000, enabled: !racing && (sport === "strength" || hintNeeded),
  })

  return <div className="space-y-5 pb-4 animate-in fade-in duration-300">
    <header className="flex min-h-11 flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">PRs &amp; Goals</h1>
      {!racing && <Button className="h-11 gap-1.5 rounded-xl" disabled={data.loading || data.error}
        onClick={() => setEditor({ kind: "goal", measure: defaultMeasure(sport) })}>
        <Plus aria-hidden className="size-4" />Add goal
      </Button>}
    </header>
    <Tabs value={racing ? "races" : "records"} activationMode="manual"
      onValueChange={tab => navigate(tab === "races" ? "/prs?tab=races" : "/prs")}>
      <TabsList aria-label="PRs and goals" className="grid w-full max-w-sm grid-cols-2 bg-muted/50 p-1">
        <TabsTrigger value="records" className="gap-1.5 px-1 font-semibold">
          <Trophy className="size-4 max-[360px]:hidden" aria-hidden />Goals &amp; records
        </TabsTrigger>
        <TabsTrigger value="races" className="gap-1.5 px-1 font-semibold">
          <Flag className="size-4 max-[360px]:hidden" aria-hidden />Race history
        </TabsTrigger>
      </TabsList>
      <TabsContent value="records" className="mt-5 space-y-5">
        {data.error ? <StatsError retry={data.retry} />
          : data.loading ? <Skeleton className="h-48" />
          : <>
            <GoalList goals={data.goals} lifts={lifts.data ?? []} today={today} edit={setEditor} />
            <section aria-labelledby="record-heading" className="space-y-4 border-t pt-5">
              <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 max-[385px]:grid-cols-2 sm:gap-4">
                <h2 id="record-heading" className="text-lg font-semibold tracking-tight">Records</h2>
                <ActivitySelect options={goalSports} value={sport} onValueChange={setSport}
                  className="min-w-0 gap-1 px-2 max-[385px]:order-3 max-[385px]:col-span-2 sm:w-52 sm:px-3 [&>span]:text-sm" />
                <Button variant="outline" className="h-11 gap-1.5 justify-self-end rounded-lg px-2.5 sm:px-4"
                  onClick={() => setEditor({ kind: "result", measure: defaultMeasure(sport) })}>
                  <Plus aria-hidden className="size-4" />Add a result
                </Button>
              </div>
              {sport === "track" ? <TrackRecords data={data} today={today} edit={setEditor} />
                : sport !== "strength" ? <DistanceRecords data={data} sport={sport} today={today} edit={setEditor} />
                : lifts.isError ? <StatsError retry={() => lifts.refetch()} />
                  : lifts.data ? <LiftRecords data={data} lifts={lifts.data} edit={setEditor} />
                    : <Skeleton className="h-48" />}
              <HandResults results={data.results} sport={sport} edit={setEditor} />
            </section>
          </>}
      </TabsContent>
      <TabsContent value="races" className="mt-5">
        <RaceHistory today={today} />
      </TabsContent>
    </Tabs>
    {editor && <PerformanceDialog editor={editor} data={data} onClose={() => setEditor(null)} />}
  </div>
}
