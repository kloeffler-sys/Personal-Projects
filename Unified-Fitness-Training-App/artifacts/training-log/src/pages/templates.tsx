import { useState } from "react"
import { Link } from "wouter"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Plus, ClipboardList, Pencil, Trash2, Dumbbell, ArrowLeft } from "lucide-react"
import { useToast } from "@/hooks/use-toast"

const API = import.meta.env.BASE_URL.replace(/\/$/, "")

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
  const r = await fetch(`${API}/api/templates`)
  if (!r.ok) throw new Error("Failed to fetch templates")
  return r.json()
}

async function deleteTemplate(id: number): Promise<void> {
  const r = await fetch(`${API}/api/templates/${id}`, { method: "DELETE" })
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
      <div className="flex items-center justify-between gap-4">
        {/* Left: back arrow + title block */}
        <div className="flex items-center gap-3">
          <Link href="/lifts">
            <Button variant="ghost" size="icon" className="shrink-0">
              <ArrowLeft className="size-5" />
            </Button>
          </Link>
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Workout Templates</h1>
            <p className="text-muted-foreground mt-1">Reusable workout structures for faster logging.</p>
          </div>
        </div>

        {/* Right: new template button */}
        <Link href="/templates/new">
          <Button className="bg-accent text-accent-foreground hover:bg-accent/90 font-bold shrink-0">
            <Plus className="size-4 mr-2" />
            New Template
          </Button>
        </Link>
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
            <Link href="/templates/new">
              <Button variant="outline" className="mt-2">Create your first template</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {templates.map((template) => (
            <Card key={template.id} className="border-border/60 group">
              <CardHeader className="pb-3 flex flex-row items-start justify-between gap-4">
                <div>
                  <CardTitle className="text-xl">{template.name}</CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    {template.exercises.length} exercise{template.exercises.length !== 1 ? "s" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Link href={`/templates/${template.id}`}>
                    <Button variant="ghost" size="icon" className="size-8 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Pencil className="size-3.5" />
                    </Button>
                  </Link>
                  {confirmDeleteId === template.id ? (
                    <div className="flex items-center gap-2 bg-destructive/10 border border-destructive/30 rounded-md px-3 py-1">
                      <span className="text-xs font-medium text-destructive">Delete?</span>
                      <Button
                        variant="destructive"
                        size="sm"
                        className="h-6 text-xs px-2"
                        onClick={() => deleteMutation.mutate(template.id)}
                        disabled={deleteMutation.isPending}
                      >Yes</Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 text-xs px-2"
                        onClick={() => setConfirmDeleteId(null)}
                      >No</Button>
                    </div>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
                      onClick={() => setConfirmDeleteId(template.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="pb-5">
                <div className="flex flex-wrap gap-2">
                  {template.exercises
                    .sort((a, b) => a.orderIndex - b.orderIndex)
                    .map((ex) => (
                    <div
                      key={ex.id}
                      className="inline-flex items-center gap-2 bg-muted/40 border border-border/40 rounded-md px-3 py-1.5"
                    >
                      <Dumbbell className="size-3 text-muted-foreground shrink-0" />
                      <span className="text-sm font-medium">{ex.exerciseName}</span>
                      <span className="text-xs text-muted-foreground">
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
