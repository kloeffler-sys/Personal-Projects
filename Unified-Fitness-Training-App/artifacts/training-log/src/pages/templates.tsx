import { sessionFetch } from "@workspace/api-client-react"
import { useState } from "react"
import { Link } from "wouter"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Plus, ClipboardList, Pencil, Trash2, Dumbbell, ArrowLeft, Play } from "lucide-react"
import { useToast } from "@/hooks/use-toast"


export interface TemplateExercise {
  id: number
  templateId: number
  exerciseName: string
  orderIndex: number
  defaultSets: number
  defaultReps: number
  defaultWeightLbs: number | null
}

export interface WorkoutTemplate {
  id: number
  name: string
  exercises: TemplateExercise[]
  createdAt: string
  updatedAt: string
}

export async function fetchTemplates(): Promise<WorkoutTemplate[]> {
  const r = await sessionFetch(`/api/templates`)
  if (!r.ok) throw new Error("Failed to fetch templates")
  return r.json()
}

async function deleteTemplate(id: number): Promise<void> {
  const r = await sessionFetch(`/api/templates/${id}`, { method: "DELETE" })
  if (!r.ok) throw new Error("Failed to delete template")
}

export default function Templates() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  const { data: templates, isLoading } = useQuery({
    queryKey: ["templates"],
    queryFn: fetchTemplates,
  })

  const deleteMutation = useMutation({
    mutationFn: deleteTemplate,
    onSuccess: () => {
      toast({ title: "Template deleted" })
      queryClient.invalidateQueries({ queryKey: ["templates"] })
      setConfirmDeleteId(null)
    },
    onError: () => {
      toast({ title: "Failed to delete template", variant: "destructive" })
    },
  })

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="icon" className="shrink-0">
            <Link href="/workout" aria-label="Back to workout"><ArrowLeft className="size-5" /></Link>
          </Button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Workout Templates</h1>
            <p className="text-muted-foreground mt-1">Start a lift with your exercises and sets ready.</p>
          </div>
        </div>
        <Button asChild variant="outline" className="w-full sm:w-auto gap-2">
          <Link href="/templates/new"><Plus className="size-4" />New template</Link>
        </Button>
      </div>
      {isLoading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-36" />)}
        </div>
      ) : !templates?.length ? (
        <Card className="border-dashed border-border/50">
          <CardContent className="p-12 flex flex-col items-center justify-center text-center gap-4">
            <div className="size-16 rounded-full bg-muted/40 flex items-center justify-center">
              <ClipboardList className="size-8 text-muted-foreground/50" />
            </div>
            <div>
              <p className="font-semibold text-lg">No templates yet</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                Create a template to instantly load your favourite exercises when logging a new lift session.
              </p>
            </div>
            <Button asChild variant="outline" className="mt-2">
              <Link href="/templates/new">Create your first template</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {templates.map((template) => (
            <Card key={template.id} className="border-border/60">
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 p-4 pb-3 sm:p-6 sm:pb-3">
                <div className="min-w-0">
                  <CardTitle className="text-xl break-words">{template.name}</CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    <span className="font-mono tabular-nums">{template.exercises.length}</span> exercise{template.exercises.length !== 1 ? "s" : ""}
                  </p>
                </div>
                <div className="flex w-full sm:w-auto items-center gap-1">
                  {confirmDeleteId === template.id ? (
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">Delete template?</span>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => deleteMutation.mutate(template.id)}
                        disabled={deleteMutation.isPending}
                      >Delete</Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteId(null)}>Cancel</Button>
                    </div>
                  ) : (
                    <>
                      <Button asChild className="mr-1 flex-1 gap-2 font-semibold">
                        <Link href={`/workout?template=${template.id}`} aria-label={`Start ${template.name}`} data-testid={`start-template-${template.id}`}>
                          <Play className="size-4 fill-current" />Start
                        </Link>
                      </Button>
                      <Button asChild variant="ghost" size="icon" className="text-muted-foreground">
                        <Link href={`/templates/${template.id}`} aria-label={`Edit ${template.name}`}>
                          <Pencil className="size-4" />
                        </Link>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${template.name}`}
                        className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                        onClick={() => setConfirmDeleteId(template.id)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </>
                  )}
                </div>
              </CardHeader>
              <CardContent className="px-4 pb-4 sm:px-6 sm:pb-5">
                <div className="flex flex-wrap gap-2">
                  {[...template.exercises]
                    .sort((a, b) => a.orderIndex - b.orderIndex)
                    .map((ex) => (
                    <div
                      key={ex.id}
                      className="inline-flex max-w-full flex-wrap items-center gap-2 bg-muted/40 border border-border/40 rounded-md px-3 py-1.5"
                    >
                      <Dumbbell className="size-3 text-muted-foreground shrink-0" />
                      <span className="min-w-0 break-words text-sm font-medium">{ex.exerciseName}</span>
                      <span className="text-xs font-mono tabular-nums text-muted-foreground">
                        {ex.defaultSets}×{ex.defaultReps}
                        {ex.defaultWeightLbs ? ` @ ${ex.defaultWeightLbs}lbs` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
