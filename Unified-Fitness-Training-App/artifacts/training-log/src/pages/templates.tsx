import { sessionFetch } from "@workspace/api-client-react"
import { useState } from "react"
import { Link } from "wouter"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Plus, ClipboardList, Pencil, Trash2, Dumbbell, ArrowLeft, Play } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { fetchPlans } from "@/lib/plans"
import { localDateInput } from "@/lib/training"
import {
  exerciseTargets, templateDeleteWarning, templateExercises, templateQuery, upcomingTemplateDays,
  type WorkoutTemplate,
} from "@/lib/workout-templates"

async function deleteTemplate(id: number): Promise<void> {
  const r = await sessionFetch(`/api/templates/${id}`, { method: "DELETE" })
  if (!r.ok) throw new Error("Failed to delete template")
}

export default function Templates() {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  const templatesQuery = useQuery(templateQuery)
  const { data: templates, isPending } = templatesQuery
  const plans = useQuery({
    queryKey: ["plans"], queryFn: fetchPlans, retry: false, networkMode: "always",
    enabled: confirmDeleteId != null,
  })
  const upcoming = confirmDeleteId != null && plans.isSuccess && !plans.isFetching
    ? upcomingTemplateDays(plans.data, confirmDeleteId, localDateInput()) : 0

  const deleteMutation = useMutation({
    mutationFn: deleteTemplate,
    onSuccess: async (_, id) => {
      await queryClient.cancelQueries({ queryKey: templateQuery.queryKey })
      queryClient.setQueryData<WorkoutTemplate[]>(templateQuery.queryKey, list => list?.filter(item => item.id !== id))
      queryClient.removeQueries({ queryKey: ["template", id] })
      toast({ title: "Template deleted" })
      void queryClient.invalidateQueries({ queryKey: templateQuery.queryKey })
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
      {isPending ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-36" />)}
        </div>
      ) : templatesQuery.isError ? (
        <div role="alert" className="space-y-2">
          <p>Couldn’t load your workout templates.</p>
          <Button variant="outline" className="h-11" onClick={() => templatesQuery.refetch()}>Retry</Button>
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
                    <div className="min-w-0 max-w-md space-y-2 text-sm">
                      <p className="font-semibold">Delete template?</p>
                      <div aria-live="polite" className="break-words text-muted-foreground">
                        {plans.isFetching ? "Checking your schedule…" : templateDeleteWarning(template.name, upcoming)}
                      </div>
                      <div className="flex gap-2">
                        <Button variant="destructive" className="h-11" onClick={() => deleteMutation.mutate(template.id)}
                          disabled={deleteMutation.isPending || plans.isFetching}>Delete</Button>
                        <Button variant="ghost" className="h-11" disabled={deleteMutation.isPending}
                          onClick={() => setConfirmDeleteId(null)}>Cancel</Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <Button asChild className="mr-1 h-11 flex-1 gap-2 font-semibold">
                        <Link href={`/workout?template=${template.id}`} aria-label={`Start ${template.name}`} data-testid={`start-template-${template.id}`}>
                          <Play className="size-4 fill-current" />Start
                        </Link>
                      </Button>
                      <Button asChild variant="ghost" size="icon" className="size-11 text-muted-foreground">
                        <Link href={`/templates/${template.id}`} aria-label={`Edit ${template.name}`}>
                          <Pencil className="size-4" />
                        </Link>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${template.name}`}
                        className="size-11 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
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
                  {templateExercises(template).map((ex) => (
                    <div
                      key={ex.id}
                      className="inline-flex max-w-full flex-wrap items-center gap-2 bg-muted/40 border border-border/40 rounded-md px-3 py-1.5"
                    >
                      <Dumbbell className="size-3 text-muted-foreground shrink-0" />
                      <span className="min-w-0 break-words text-sm font-medium">{ex.exerciseName}</span>
                      <span className="text-xs font-mono tabular-nums text-muted-foreground">
                        {exerciseTargets(ex)}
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
