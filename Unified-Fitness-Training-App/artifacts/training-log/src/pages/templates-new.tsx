import { sessionFetch } from "@workspace/api-client-react"
import { useEffect } from "react"
import { useLocation, useParams } from "wouter"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { useForm, useFieldArray } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Skeleton } from "@/components/ui/skeleton"
import { ArrowLeft, Plus, Trash2, GripVertical } from "lucide-react"
import { useToast } from "@/hooks/use-toast"


// ─── Schema ───────────────────────────────────────────────────────────────────

const exerciseRowSchema = z.object({
  exerciseName: z.string().min(1, "Exercise name required"),
  defaultSets: z.coerce.number().int().min(1, "Min 1").max(20),
  defaultReps: z.coerce.number().int().min(1, "Min 1").max(100),
  defaultWeightLbs: z.string().optional(), // "" or "135" — converted on submit
})

const formSchema = z.object({
  name: z.string().min(1, "Template name is required"),
  exercises: z.array(exerciseRowSchema).min(1, "Add at least one exercise"),
})

type FormValues = z.infer<typeof formSchema>

// ─── API helpers ──────────────────────────────────────────────────────────────

async function fetchTemplate(id: number) {
  const r = await sessionFetch(`/api/templates/${id}`)
  if (!r.ok) throw new Error("Template not found")
  return r.json() as Promise<{
    id: number; name: string
    exercises: { exerciseName: string; orderIndex: number; defaultSets: number; defaultReps: number; defaultWeightLbs: number | null }[]
  }>
}

async function saveTemplate(opts: { id?: number; body: object }) {
  const url = opts.id != null ? `/api/templates/${opts.id}` : `/api/templates`
  const method = opts.id != null ? "PUT" : "POST"
  const r = await sessionFetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(opts.body) })
  if (!r.ok) throw new Error("Failed to save template")
  return r.json()
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function TemplateForm() {
  const params = useParams<{ id?: string }>()
  const [, setLocation] = useLocation()
  const { toast } = useToast()
  const queryClient = useQueryClient()

  const templateId = params.id ? parseInt(params.id, 10) : undefined
  const isEdit = templateId != null && !isNaN(templateId)

  const { data: existing, isLoading: loadingExisting } = useQuery({
    queryKey: ["template", templateId],
    queryFn: () => fetchTemplate(templateId!),
    enabled: isEdit,
  })

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      exercises: [{ exerciseName: "", defaultSets: 3, defaultReps: 8, defaultWeightLbs: "" }],
    },
  })

  // Populate form when editing an existing template
  useEffect(() => {
    if (!existing) return
    form.reset({
      name: existing.name,
      exercises: existing.exercises
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map((ex) => ({
          exerciseName: ex.exerciseName,
          defaultSets: ex.defaultSets,
          defaultReps: ex.defaultReps,
          defaultWeightLbs: ex.defaultWeightLbs != null ? String(ex.defaultWeightLbs) : "",
        })),
    })
  }, [existing, form])

  const { fields, append, remove } = useFieldArray({ control: form.control, name: "exercises" })

  const saveMutation = useMutation({
    mutationFn: (values: FormValues) =>
      saveTemplate({
        id: templateId,
        body: {
          name: values.name,
          exercises: values.exercises.map((ex, i) => ({
            exerciseName: ex.exerciseName,
            orderIndex: i,
            defaultSets: ex.defaultSets,
            defaultReps: ex.defaultReps,
            defaultWeightLbs: ex.defaultWeightLbs ? parseFloat(ex.defaultWeightLbs) : null,
          })),
        },
      }),
    onSuccess: () => {
      toast({ title: isEdit ? "Template updated" : "Template created" })
      queryClient.invalidateQueries({ queryKey: ["templates"] })
      if (isEdit) queryClient.invalidateQueries({ queryKey: ["template", templateId] })
      setLocation("/templates")
    },
    onError: () => {
      toast({ title: "Failed to save template", variant: "destructive" })
    },
  })

  if (isEdit && loadingExisting) {
    return (
      <div className="space-y-4 max-w-2xl mx-auto">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-20" />
        <Skeleton className="h-48" />
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-2xl mx-auto animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button type="button" variant="ghost" size="icon" onClick={() => setLocation("/templates")}>
          <ArrowLeft className="size-5" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            {isEdit ? "Edit Template" : "New Template"}
          </h1>
          <p className="text-muted-foreground mt-1">
            {isEdit ? `Editing "${existing?.name}"` : "Define a reusable workout structure."}
          </p>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit((d) => saveMutation.mutate(d))} className="space-y-6">
          {/* Name */}
          <Card>
            <CardContent className="p-6">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-base font-semibold">Template Name</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="e.g. Leg Day, Full Body, Push Day A"
                        className="text-lg font-semibold"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>

          {/* Exercises */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                Exercises
              </h2>
              <span className="text-xs text-muted-foreground">
                <span className="font-mono tabular-nums">{fields.length}</span> exercise{fields.length !== 1 ? "s" : ""}
              </span>
            </div>

            {fields.map((field, index) => (
              <Card key={field.id} className="border-border/60">
                <CardContent className="p-4">
                  <div className="flex items-start gap-3">
                    {/* Drag handle / index */}
                    <div className="flex flex-col items-center gap-1 pt-2.5 text-muted-foreground select-none">
                      <GripVertical className="size-4" />
                      <span className="text-[10px] font-mono tabular-nums">{index + 1}</span>
                    </div>

                    <div className="flex-1 space-y-3">
                      {/* Exercise name */}
                      <FormField
                        control={form.control}
                        name={`exercises.${index}.exerciseName`}
                        render={({ field }) => (
                          <FormItem>
                            <FormControl>
                              <Input
                                placeholder="Exercise name (e.g. Back Squat)"
                                className="font-semibold"
                                {...field}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      {/* Defaults grid */}
                      <div className="grid grid-cols-3 gap-3">
                        <FormField
                          control={form.control}
                          name={`exercises.${index}.defaultSets`}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs text-muted-foreground">Sets</FormLabel>
                              <FormControl>
                                <Input
                                  type="number"
                                  min="1"
                                  max="20"
                                  className="font-mono tabular-nums text-center"
                                  {...field}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name={`exercises.${index}.defaultReps`}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs text-muted-foreground">Reps</FormLabel>
                              <FormControl>
                                <Input
                                  type="number"
                                  min="1"
                                  max="100"
                                  className="font-mono tabular-nums text-center"
                                  {...field}
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name={`exercises.${index}.defaultWeightLbs`}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs text-muted-foreground">Weight (lbs)</FormLabel>
                              <FormControl>
                                <Input
                                  type="number"
                                  min="0"
                                  step="2.5"
                                  placeholder="—"
                                  className="font-mono tabular-nums text-right"
                                  {...field}
                                />
                              </FormControl>
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 mt-1 text-muted-foreground hover:text-destructive shrink-0"
                      onClick={() => remove(index)}
                      disabled={fields.length === 1}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}

            <Button
              type="button"
              variant="outline"
              className="w-full border-dashed border-primary/50 text-primary hover:text-action-selected"
              onClick={() => append({ exerciseName: "", defaultSets: 3, defaultReps: 8, defaultWeightLbs: "" })}
            >
              <Plus className="size-4 mr-2" />
              Add Exercise
            </Button>
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={() => setLocation("/templates")}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saveMutation.isPending}
              className="font-bold px-8"
            >
              {saveMutation.isPending
                ? "Saving…"
                : isEdit
                ? "Update Template"
                : "Create Template"}
            </Button>
          </div>
        </form>
      </Form>
    </div>
  )
}
