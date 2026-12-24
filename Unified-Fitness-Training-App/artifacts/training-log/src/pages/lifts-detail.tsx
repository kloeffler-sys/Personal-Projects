import { EditSessionLink } from "@/components/edit-session-link"
import { LinkedRace } from "@/components/race-result"
import { useQueryClient } from "@tanstack/react-query"
import { invalidateTraining } from "@/lib/invalidate-training"
import { useWorkout } from "@/workout/context"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { trainingDate } from "@/lib/training"
import { useGetLiftSession, useDeleteLiftSession, useDeleteExercise, useDeleteSet, getGetLiftSessionQueryKey } from "@workspace/api-client-react"
import { useRoute, useLocation, Link } from "wouter"
import { formatTonnage } from "@/lib/utils"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ArrowLeft, Trash2, Dumbbell, Calendar, Info, Repeat2, Timer } from "lucide-react"
import { useToast } from "@/hooks/use-toast"

export default function LiftDetail() {
  const [, params] = useRoute("/lifts/:id")
  const id = params?.id ? parseInt(params.id, 10) : 0
  const [, setLocation] = useLocation()
  const { toast } = useToast()
  const client = useQueryClient()
  const { workout } = useWorkout()
  const history = "/workout?tab=history&sport=strength"

  const { data: session, isLoading, refetch } = useGetLiftSession(id, { 
    query: { enabled: !!id, queryKey: getGetLiftSessionQueryKey(id) } 
  })
  
  const deleteSession = useDeleteLiftSession()
  const deleteExercise = useDeleteExercise()
  const deleteSet = useDeleteSet()

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (!session) {
    return (
      <div className="flex flex-col items-center justify-center h-[50vh] space-y-4">
        <div className="p-4 bg-muted rounded-full">
          <Info className="size-8 text-muted-foreground" />
        </div>
        <h2 className="text-xl font-bold">Session not found</h2>
        <Button onClick={() => setLocation(history)} variant="outline">Back to history</Button>
      </div>
    )
  }

  const handleDeleteSession = () => {
    if (window.confirm("Are you sure you want to delete this entire session? This cannot be undone.")) {
      deleteSession.mutate({ id }, {
        onSuccess: () => {
          invalidateTraining(client)
          toast({ title: "Session deleted" })
          setLocation(history)
        },
        onError: () => toast({ title: "Error deleting session", variant: "destructive" })
      })
    }
  }

  const handleDeleteExercise = (exId: number) => {
    if (window.confirm("Delete this exercise and all its sets?")) {
      deleteExercise.mutate({ id: exId }, {
        onSuccess: () => {
          invalidateTraining(client)
          toast({ title: "Exercise deleted" })
          refetch()
        },
        onError: () => toast({ title: "Error deleting exercise", variant: "destructive" })
      })
    }
  }

  const handleDeleteSet = (setId: number) => {
    if (window.confirm("Delete this set?")) {
      deleteSet.mutate({ id: setId }, {
        onSuccess: () => {
          invalidateTraining(client)
          toast({ title: "Set deleted" })
          refetch()
        },
        onError: () => toast({ title: "Error deleting set", variant: "destructive" })
      })
    }
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-300 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Button asChild variant="ghost" size="icon" className="shrink-0">
            <Link href={history} aria-label="Back to history"><ArrowLeft className="size-5" /></Link>
          </Button>
          <h1 className="min-w-0 break-words text-2xl sm:text-3xl font-bold tracking-tight">
            {session.name?.trim() || "Lift session"}
          </h1>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <EditSessionLink kind="lift" id={id} from="lift" />
          {!workout && <Button asChild className="flex-1 gap-2 font-semibold">
            <Link href={`/workout?lift=${id}`} data-testid="link-repeat-lift">
              <Repeat2 className="size-4" />Repeat workout
            </Link>
          </Button>}
          <Button variant="ghost" size="icon" aria-label="Delete session" title="Delete session" className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive" onClick={handleDeleteSession}>
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>

      {session.eventId && <LinkedRace eventId={session.eventId} />}
      <Card className="bg-card border-border shadow-sm">
        <CardContent className="p-4 sm:p-6">
          <div className={`grid gap-5 sm:grid-cols-2 ${session.durationSeconds != null ? "xl:grid-cols-3" : ""}`}>
            <div className="flex items-center gap-3">
              <div className="p-3 bg-muted rounded-lg text-muted-foreground">
                <Calendar className="size-5" />
              </div>
              <div>
                <p className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Date</p>
                <p className="font-bold text-lg">
                  {trainingDate(session.date).toLocaleDateString(undefined, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })}
                </p>
              </div>
            </div>
            
            <div className="flex items-center gap-3">
              <div className="p-3 bg-muted rounded-lg text-muted-foreground">
                <Dumbbell className="size-5" />
              </div>
              <div>
                <p className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Total Volume</p>
                <p className="font-bold font-mono tabular-nums text-2xl text-foreground">
                  {formatTonnage(session.totalTonnage)}
                </p>
              </div>
            </div>

            {session.durationSeconds != null && (
              <div className="flex items-center gap-3">
                <div className="p-3 bg-muted rounded-lg text-muted-foreground"><Timer className="size-5" /></div>
                <div>
                  <p className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Duration</p>
                  <p className="font-bold font-mono tabular-nums text-xl">{formatWorkoutDuration(session.durationSeconds)}</p>
                </div>
              </div>
            )}
          </div>
          {session.notes && <p className="mt-5 border-t pt-4 text-sm text-muted-foreground break-words whitespace-pre-wrap">{session.notes}</p>}
        </CardContent>
      </Card>

      <div className="space-y-6">
        <h2 className="text-xl font-bold border-b border-border/50 pb-2">Exercises</h2>
        
        {session.exercises.length === 0 ? (
          <div className="text-center p-8 text-muted-foreground bg-muted/20 rounded-lg border border-dashed border-border">
            No exercises found in this session.
          </div>
        ) : (
          session.exercises.map((ex) => (
            <Card key={ex.id} className="overflow-hidden border-border/50 shadow-sm group">
              <div className="bg-muted/30 p-4 border-b border-border/50 flex items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <Badge variant="outline" className="shrink-0 font-mono tabular-nums text-muted-foreground w-8 h-8 rounded-full flex items-center justify-center p-0">
                    {ex.orderIndex + 1}
                  </Badge>
                  <h3 className="min-w-0 break-words text-lg font-bold">{ex.exerciseName}</h3>
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-sm font-mono tabular-nums text-muted-foreground hidden sm:inline-block">
                    Vol: <span className="font-bold text-foreground">{formatTonnage(ex.tonnage)}</span>
                  </span>
                  <Button variant="ghost" size="icon" aria-label={`Delete ${ex.exerciseName}`} onClick={() => handleDeleteExercise(ex.id)} className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive">
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm max-sm:[&_th]:px-1.5 max-sm:[&_td]:px-1.5 max-sm:[&_th:first-child]:w-9 max-sm:[&_th:last-child]:w-10">
                  <thead className="bg-muted/10 text-muted-foreground font-semibold">
                    <tr>
                      <th className="px-4 py-2 text-center w-16">Set</th>
                      <th className="px-4 py-2 text-right">Weight</th>
                      <th className="px-4 py-2 text-center">Reps</th>
                      <th className="px-4 py-2 text-center">RPE</th>
                      <th className="px-4 py-2 text-right">Vol</th>
                      <th className="px-4 py-2 w-12"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/30">
                    {ex.sets.map((set, setIndex) => (
                      <tr key={set.id} className="hover:bg-muted/10 group/row">
                        <td className="px-4 py-3 text-center text-muted-foreground font-mono tabular-nums">{setIndex + 1}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-foreground">{set.weightLbs} <span className="text-xs text-muted-foreground font-sans font-normal">lbs</span></td>
                        <td className="px-4 py-3 text-center font-mono tabular-nums font-bold text-foreground">{set.reps}</td>
                        <td className="px-4 py-3 text-center font-mono tabular-nums text-muted-foreground">{set.rpe || '-'}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground text-xs">{formatTonnage(set.tonnage)}</td>
                        <td className="px-4 py-3 text-center">
                          <Button variant="ghost" size="icon" aria-label={`Delete ${ex.exerciseName} set ${setIndex + 1}`} className="size-8 text-muted-foreground hover:bg-destructive/15 hover:text-destructive" onClick={() => handleDeleteSet(set.id)}>
                            <Trash2 className="size-3" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  )
}
