import { useLayoutEffect, useRef, useState } from "react"
import { Link, useLocation, useParams } from "wouter"
import { useHistoryState } from "wouter/use-browser-location"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, Pencil, Repeat2, Trash2 } from "lucide-react"
import {
  type LiftSessionDetail, type Run, type TrainingActivity,
  getLiftSession, getRun, getTrainingActivity, deleteLiftSession, deleteRun, deleteTrainingActivity,
  getGetRunQueryKey, getGetTrainingActivityQueryKey, getGetLiftSessionQueryKey,
} from "@workspace/api-client-react"
import { activityLabel, formatActivityDistance, stairStats } from "@workspace/planning"
import { useWorkout } from "@/workout/context"
import { shortDate, historyUrl } from "@/workout/history"
import { dialogStyle, panel, SportIcon } from "@/workout/shared"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { importInfo, type EditKind } from "@/lib/edit-session"
import { unitsFor } from "@/lib/recording-plot"
import { formatTonnage } from "@/lib/utils"
import { invalidateTraining } from "@/lib/invalidate-training"
import { LinkedRace } from "@/components/race-result"
import { RecordingSection } from "@/components/workout-recording"
import { TrackAttempts } from "@/components/track-attempts"
import { useToast } from "@/hooks/use-toast"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { LiftExercises } from "./lifts-detail"

function separate(session: Run | LiftSessionDetail | TrainingActivity) {
  return {
    run: "type" in session ? session : null,
    lift: "exercises" in session ? session : null,
    activity: "activityType" in session ? session : null,
  }
}

const remove = { lift: deleteLiftSession, run: deleteRun, activity: deleteTrainingActivity }
const key = { lift: getGetLiftSessionQueryKey, run: getGetRunQueryKey, activity: getGetTrainingActivityQueryKey }

export default function WorkoutDetail({ kind }: { kind: EditKind }) {
  const params = useParams<{id:string}>()
  const id = Number(params.id)
  const [,navigate] = useLocation()
  const state = useHistoryState<{ workoutBack?: boolean; fallback?: string } | null>()
  const client = useQueryClient()
  const { workout } = useWorkout()
  const { toast } = useToast()
  const [deleting,setDeleting] = useState(false)
  const page = useRef<HTMLDivElement>(null)
  const query = useQuery<Run | LiftSessionDetail | TrainingActivity>({
    queryKey: key[kind](id), enabled: Number.isSafeInteger(id) && id > 0 && /^\d+$/.test(params.id),
    retry: false,
    queryFn: async ({signal}) => kind === "run" ? getRun(id,{signal})
      : kind === "activity" ? getTrainingActivity(id,{signal}) : getLiftSession(id,{signal}),
  })
  const result: Run | TrainingActivity | LiftSessionDetail | undefined = query.data
  const back = () => {
    if (state?.workoutBack) window.history.back()
    else navigate(state?.fallback ?? historyUrl("all"), { replace:true })
  }
  const deletion = useMutation({
    mutationFn: () => remove[kind](id),
    onSuccess() {
      invalidateTraining(client)
      toast({title:"Workout deleted"})
      back()
    },
  })
  useLayoutEffect(() => { page.current?.closest("main")?.scrollTo(0,0) },[kind,id,!!result])
  if (query.isLoading) return <Skeleton className="h-40" aria-label="Loading workout" />
  if (!result || query.isError) {
    const failed = query.error && (!("status" in query.error) || query.error.status !== 404)
    return <div className="space-y-4 py-12 text-center">
      <h1 className="text-xl font-bold">{failed ? "Couldn’t load workout" : "Workout not found"}</h1>
      {failed && <Button variant="outline" onClick={() => void query.refetch()}>Try again</Button>}
      <Link className="block font-semibold text-primary hover:underline" href={historyUrl("all")}>Back to history</Link>
    </div>
  }

  const { run, lift, activity } = separate(result)
  const sport = activity?.activityType ?? (run ? "run" : "strength")
  const title = run ? (/run$/i.test(run.type) ? run.type : run.type + " run")
    : activity ? activityLabel(sport,activity) : lift?.name?.trim() || "Strength"
  const { notes, provider } = importInfo(result)
  const seconds = result.durationSeconds ?? (activity?.durationMinutes ? activity.durationMinutes * 60 : null)
  const miles = run?.distanceMiles ?? activity?.distanceMiles
  const distanceUnit = activity?.distanceUnit
  const units = unitsFor({sport,distanceUnit})
  const stats: [string,string][] = []
  if (miles) stats.push(["Distance",formatActivityDistance(miles,sport,activity?.activityDetail,undefined,distanceUnit)])
  if (seconds) stats.push(["Time",formatWorkoutDuration(seconds)])
  if (miles && seconds) stats.push([units.cycling ? "Avg speed" : "Avg pace", units.speed(miles*1609.344/seconds) + " " + units.rate])
  if (lift?.exercises.length) {
    stats.push(["Volume",formatTonnage(lift.totalTonnage)],["Sets",String(lift.exercises.reduce((n,e) => n+e.sets.length,0))])
  }
  const rpe = activity?.rpe ?? run?.rpe
  const extra = [run?.treadmill && "Treadmill", run?.treadmill && run.inclinePercent != null && run.inclinePercent + "% incline",
    rpe != null && "RPE " + rpe, activity?.carriedWeightLbs && activity.carriedWeightLbs + " lb carried",
    ...(activity ? stairStats(activity) : [])].filter(Boolean).join(" · ")
  return <div ref={page} className="mx-auto max-w-4xl space-y-4 pb-8">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <Button variant="ghost" className="-ml-2 h-11 gap-1 px-2" onClick={back}><ArrowLeft className="size-4" />Back</Button>
      <div className="flex items-center gap-1">
        <Button asChild variant="ghost" className="h-11 gap-1.5 px-2"><Link replace state={state} href={"/activities/"+kind+"/"+id+"/edit?from=detail"}>
          <Pencil className="size-4" />Edit</Link></Button>
        {!workout && <Button asChild className="h-10 gap-1.5 px-3"><Link href={"/workout?"+kind+"="+id} data-testid={"link-repeat-"+kind}>
          <Repeat2 className="size-4" />Repeat</Link></Button>}
        <Button aria-label="Delete workout" title="Delete workout" variant="ghost" className="size-11 p-0 text-muted-foreground hover:text-destructive"
          onClick={() => { deletion.reset(); setDeleting(true) }}><Trash2 className="size-4" /></Button>
      </div>
    </div>
    <header className="flex items-center gap-3">
      <SportIcon sport={sport} className="size-12" />
      <div className="min-w-0">
        <h1 className="break-words text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        <p className="text-sm text-muted-foreground">{shortDate(result.date)}{provider && " · From " + provider}</p>
      </div>
    </header>
    {(!!stats.length || extra || notes) && <section className={panel + " space-y-3 p-4 sm:p-5"}>
      {!!stats.length && <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5.5rem),1fr))] gap-2">
        {stats.map(([label,value]) => <div key={label}>
          <dt className="text-xs text-muted-foreground sm:text-sm">{label}</dt>
          <dd className="mt-1 font-mono text-lg font-bold leading-tight tabular-nums sm:text-2xl">
            {value.split(" ")[0]} <span className="inline-block font-sans text-xs font-medium text-muted-foreground sm:text-sm">{value.split(" ").slice(1).join(" ")}</span>
          </dd>
        </div>)}
      </dl>}
      {extra && <p className="text-sm">{extra}</p>}
      {notes && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{notes}</p>}
    </section>}
    {result.eventId && <LinkedRace eventId={result.eventId} />}
    {!!activity?.results.length && <TrackAttempts results={activity.results} />}
    <RecordingSection run={run} key={kind+id} {...{kind,id,sport,provider,distanceUnit,durationSeconds:seconds,notes:result.notes,date:result.date}}
        avgHr={run?.avgHr} maxHr={run?.maxHr} elevationGainFeet={run?.elevationGainFeet} />
    {lift && <LiftExercises session={lift} refetch={query.refetch} />}
    <AlertDialog open={deleting} onOpenChange={open => { if (!deletion.isPending) setDeleting(open) }}>
      <AlertDialogContent className={dialogStyle}>
        <AlertDialogTitle>Delete this workout?</AlertDialogTitle>
        <AlertDialogDescription>This permanently removes {title} from {shortDate(result.date)}, including its graphs.</AlertDialogDescription>
        {deletion.isError && <p role="alert" className="text-destructive">Couldn’t delete this workout. Try again.</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deletion.isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" disabled={deletion.isPending} onClick={() => deletion.mutate()}>Delete workout</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}
