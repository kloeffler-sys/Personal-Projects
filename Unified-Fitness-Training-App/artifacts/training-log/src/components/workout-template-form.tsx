import { useLayoutEffect } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useFieldArray, useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { Plus, Trash2 } from "lucide-react"
import { sessionFetch } from "@workspace/api-client-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { templateExercises, templateQuery, type WorkoutTemplate } from "@/lib/workout-templates"

const exerciseSchema = z.object({
  exerciseName: z.string().trim().min(1, "Exercise name required"),
  defaultSets: z.coerce.number().int().min(1, "Min 1").max(20),
  defaultReps: z.coerce.number().int().min(1, "Min 1").max(100),
  defaultWeightLbs: z.string(),
})

const formSchema = z.object({
  name: z.string().trim().min(1, "Template name is required"),
  exercises: z.array(exerciseSchema).min(1, "Add at least one exercise"),
})

type FormValues = z.infer<typeof formSchema>
const blankExercise = { exerciseName: "", defaultSets: 3, defaultReps: 8, defaultWeightLbs: "" }

async function saveTemplate(values: FormValues, id?: number): Promise<WorkoutTemplate> {
  const response = await sessionFetch(id ? "/api/templates/" + id : "/api/templates", {
    method: id ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: values.name,
      exercises: values.exercises.map((exercise, orderIndex) => ({
        ...exercise, orderIndex,
        defaultWeightLbs: exercise.defaultWeightLbs ? Number(exercise.defaultWeightLbs) : null,
      })),
    }),
  })
  if (!response.ok) throw new Error("Failed to save template")
  return response.json()
}

export type TemplateFormState = { dirty: boolean; saving: boolean }

export function WorkoutTemplateForm({ template, inline, onSave, onCancel, onStateChange }: {
  template?: WorkoutTemplate
  inline?: boolean
  onSave: (template: WorkoutTemplate) => void
  onCancel: () => void
  onStateChange: (state: TemplateFormState) => void
}) {
  const client = useQueryClient()
  // Only initialize on mount. Background refetches must leave a draft alone.
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: template?.name ?? "",
      exercises: template ? templateExercises(template).map(ex => ({
        exerciseName: ex.exerciseName,
        defaultSets: ex.defaultSets,
        defaultReps: ex.defaultReps,
        defaultWeightLbs: ex.defaultWeightLbs == null ? "" : String(ex.defaultWeightLbs),
      })) : [blankExercise],
    },
  })
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "exercises" })
  const save = useMutation({
    mutationFn: (values: FormValues) => saveTemplate(values, template?.id),
    networkMode: "always",
    onSuccess: async saved => {
      // An earlier request must not overwrite the newly attached template.
      await client.cancelQueries({ queryKey: templateQuery.queryKey })
      client.setQueryData<WorkoutTemplate[]>(templateQuery.queryKey, list =>
        [saved, ...(list ?? []).filter(item => item.id !== saved.id)])
      client.setQueryData(["template", saved.id], saved)
      void client.invalidateQueries({ queryKey: templateQuery.queryKey })
      onSave(saved)
    },
  })
  const dirty = form.formState.isDirty
  const saving = save.isPending
  useLayoutEffect(() => { onStateChange({ dirty, saving }) }, [dirty, saving, onStateChange])

  return <Form {...form}>
    <form onSubmit={form.handleSubmit(values => save.mutate(values))} className="min-w-0 space-y-5">
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        <FormField control={form.control} name="name" render={({ field }) => <FormItem>
          <FormLabel>Template Name</FormLabel>
          <FormControl>
            <Input autoFocus={inline} placeholder="e.g. Leg Day, Full Body, Push Day A" className="h-11 text-base font-semibold" {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>} />
        <div className="space-y-3">
          <h2 className="text-sm font-semibold">Exercises <span className="ml-1 text-muted-foreground">{fields.length}</span></h2>
          {fields.map((exercise, index) => <div key={exercise.id} className="min-w-0 space-y-3 rounded-xl border bg-card p-3 sm:p-4">
            <div className="flex items-start gap-1.5">
              <FormField control={form.control} name={`exercises.${index}.exerciseName`} render={({ field }) => (
                <FormItem className="min-w-0 flex-1">
                  <FormLabel className="sr-only">Exercise name {index + 1}</FormLabel>
                  <FormControl>
                    <Input placeholder="Exercise name (e.g. Back Squat)" className="!mt-0 h-11 text-base font-medium" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <Button type="button" variant="ghost" size="icon" aria-label={"Remove exercise " + (index + 1)}
                className="size-11 shrink-0 text-muted-foreground hover:text-destructive" onClick={() => remove(index)}
                disabled={fields.length === 1}>
                <Trash2 className="size-4" />
              </Button>
            </div>
            <div className="grid grid-cols-[1fr_1fr_1.45fr] gap-2 sm:gap-3">
              {(["defaultSets", "defaultReps", "defaultWeightLbs"] as const).map(key => {
                const weight = key === "defaultWeightLbs"
                return <FormField key={key} control={form.control} name={`exercises.${index}.${key}`} render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className="block text-xs text-muted-foreground">
                      {weight ? "Weight (lbs)" : key === "defaultSets" ? "Sets" : "Reps"}
                    </FormLabel>
                    <FormControl>
                      <Input type="number" inputMode={weight ? "decimal" : "numeric"} min={weight ? 0 : 1}
                        max={weight ? undefined : key === "defaultSets" ? 20 : 100}
                        step={weight ? "any" : 1} placeholder={weight ? "—" : undefined}
                        className="h-11 min-w-0 px-2 text-center font-mono text-base tabular-nums" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              })}
            </div>
          </div>)}
          <Button type="button" variant="outline" className="h-11 w-full gap-2 border-dashed" onClick={() => append(blankExercise)}>
            <Plus className="size-4" />Add Exercise
          </Button>
        </div>
      </fieldset>
      {save.isError && <p role="alert" className="text-sm text-destructive">Couldn’t save the template. Check your connection and try again.</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" disabled={saving} className="h-11" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving} className="h-11 font-semibold">
          {saving ? "Saving…" : template ? "Update Template" : inline ? "Save template" : "Create Template"}
        </Button>
      </div>
    </form>
  </Form>
}
