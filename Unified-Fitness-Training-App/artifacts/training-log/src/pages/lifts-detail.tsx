import { useQueryClient } from "@tanstack/react-query"
import { invalidateTraining } from "@/lib/invalidate-training"
import { useDeleteExercise, useDeleteSet, type LiftSessionDetail } from "@workspace/api-client-react"
import { formatTonnage } from "@/lib/utils"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Trash2 } from "lucide-react"
import { useToast } from "@/hooks/use-toast"

export function LiftExercises({ session, refetch }: { session: LiftSessionDetail; refetch: () => void }) {
  const { toast } = useToast()
  const client = useQueryClient()
  const deleteExercise = useDeleteExercise()
  const deleteSet = useDeleteSet()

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

  if (!session.exercises.length) return null
  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold border-b border-border/50 pb-2">Exercises</h2>
      {session.exercises.map((ex) => (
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
      ))}
    </div>
  )
}
