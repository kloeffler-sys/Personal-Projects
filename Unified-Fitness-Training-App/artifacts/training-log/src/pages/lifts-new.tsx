import { sessionFetch } from "@workspace/api-client-react"
import { liftingVolume, localDateInput } from "@/lib/training"
import { useCallback, useEffect, useState, useRef } from "react"
import { useLocation } from "wouter"
import { useForm, useFieldArray, type UseFormReturn } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useCreateLiftSession, useGetExerciseNames, type LiftSessionDetail, type RaceEvent } from "@workspace/api-client-react"
import { RaceEventPicker, raceEventError } from "@/components/race-event-picker"
import { CompetitionField } from "@/components/competition-field"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { useLoggedWorkout } from "@/hooks/use-logged-workout"
import type { PlannedStart } from "@/lib/plans"
import { liftPayload, liftValues, type LiftPayload, type EditMode } from "@/lib/edit-session"
import { ArrowDown, ArrowUp, Plus, Trash2, Dumbbell, ClipboardList, CheckCircle2 } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { formatTonnage } from "@/lib/utils"
import { deletedTemplateMessage, templateExercises, templateQuery, type WorkoutTemplate } from "@/lib/workout-templates"


// ─── Form schema ──────────────────────────────────────────────────────────────

const setSchema = z.object({
  weightLbs: z.coerce.number().min(0, "Weight required"),
  reps: z.coerce.number().int().min(1, "Reps required"),
  rpe: z.coerce.number().min(1).max(10).optional().or(z.literal("")),
})

const exerciseSchema = z.object({
  exerciseName: z.string().trim().min(1, "Exercise name required").max(100),
  notes: z.string().optional(),
  sets: z.array(setSchema),
})

const formSchema = z.object({
  date: z.string().min(1, "Date is required"),
  name: z.string().trim().max(120),
  competition: z.boolean(),
  minutes: z.literal("").or(z.coerce.number().int().min(0).max(35791394)),
  seconds: z.literal("").or(z.coerce.number().int().min(0).max(59)),
  notes: z.string().optional(),
  exercises: z.array(exerciseSchema),
})

// Imported strength sessions can have duration and notes but no sets.
const newWorkoutSchema = formSchema.extend({
  exercises: z.array(exerciseSchema.extend({
    sets: z.array(setSchema).min(1, "At least one set required"),
  })).min(1, "Add at least one exercise"),
})

type FormValues = z.infer<typeof formSchema>

// ─── Main component ───────────────────────────────────────────────────────────

export default function LogLiftForm({ planned, edit, race }: { planned?: PlannedStart; edit?: EditMode<LiftSessionDetail, LiftPayload>; race?: RaceEvent }) {
  const [eventId, setEventId] = useState(edit?.session.eventId ?? race?.id ?? null)
  const { clientSessionId, mutation } = useLoggedWorkout(planned, "lift", "Strength workout saved")
  const [, setLocation] = useLocation()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const createLiftSession = useCreateLiftSession({ mutation })
  const { data: commonExerciseNames } = useGetExerciseNames()

  // Template state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("")
  const [loadedTemplate, setLoadedTemplate] = useState<{ id: number; name: string } | null>(null)
  const [showUpdateModal, setShowUpdateModal] = useState(false)
  const [savedSessionId, setSavedSessionId] = useState<number | null>(null)
  const submittedValuesRef = useRef<FormValues | null>(null)

  const templateList = useQuery({ ...templateQuery, enabled: !edit })
  const templates = templateList.data
  const scheduledId = planned?.templateId
  const autoLoadHandled = useRef(false)
  const waiting = !!scheduledId && (templateList.isPending || (!templateList.isFetchedAfterMount && templateList.isFetching))
  const scheduled = templates?.find(t => t.id === scheduledId)

  const form = useForm<FormValues>({
    resolver: zodResolver(edit ? formSchema : newWorkoutSchema),
    defaultValues: edit ? { ...liftValues(edit.session), ...(race && { competition: true }) } : {
      date: race?.date ?? planned?.date ?? localDateInput(),
      name: race?.name ?? planned?.title.slice(0, 120) ?? "",
      competition: !!race || !!planned?.competition,
      minutes: "",
      seconds: "",
      notes: "",
      exercises: [{ exerciseName: "", sets: [{ weightLbs: 0, reps: 0, rpe: "" }] }],
    },
  })

  const { isDirty } = form.formState
  useEffect(() => {
    if (isDirty) edit?.changed()
  }, [isDirty, edit])

  const { fields: exercises, move: moveExercise, append: appendExercise, remove: removeExercise, replace: replaceExercises } = useFieldArray({
    control: form.control,
    name: "exercises",
  })

  // Editing a nested field can preserve the exercises array identity.
  const totalTonnage = liftingVolume(form.watch("exercises"))

  // ─── Load template ─────────────────────────────────────────────────────────

  const loadTemplate = useCallback((tmpl: WorkoutTemplate) => {
    autoLoadHandled.current = true
    setSelectedTemplateId(String(tmpl.id))
    setLoadedTemplate({ id: tmpl.id, name: tmpl.name })

    const newExercises = templateExercises(tmpl)
      .map((ex) => ({
        exerciseName: ex.exerciseName,
        sets: Array.from({ length: ex.defaultSets }, () => ({
          weightLbs: ex.defaultWeightLbs ?? 0,
          reps: ex.defaultReps,
          rpe: "" as const,
        })),
      }))

    if (!planned) form.setValue("name", tmpl.name.slice(0, 120))
    replaceExercises(newExercises)
  }, [form, planned, replaceExercises])

  // A late response or background refresh must never replace an athlete's edits.
  useEffect(() => {
    if (!scheduledId || edit || autoLoadHandled.current) return
    if (isDirty) autoLoadHandled.current = true
    else if (!waiting && templateList.isSuccess) {
      autoLoadHandled.current = true
      if (scheduled) loadTemplate(scheduled)
    }
  }, [scheduledId, edit, isDirty, waiting, templateList.isSuccess, scheduled, loadTemplate])

  // ─── Submit ────────────────────────────────────────────────────────────────

  function onSubmit(values: FormValues) {
    const data = { ...liftPayload(values), eventId: values.competition ? eventId : null }
    if (edit) return edit.save(data)
    submittedValuesRef.current = values
    createLiftSession.mutate(
      { data: { ...data, clientSessionId } },
      {
        onSuccess: (data) => {
          if (loadedTemplate) {
            setSavedSessionId(data.id)
            setShowUpdateModal(true)
          } else {
            setLocation(`/lifts/${data.id}`)
          }
        },
        onError: error => {
          toast({ title: "Error", description: raceEventError(error) ?? "Failed to log session. Please try again.", variant: "destructive" })
        },
      },
    )
  }

  // ─── Template update confirmation ──────────────────────────────────────────

  async function handleTemplateUpdateConfirm() {
    if (!loadedTemplate || !submittedValuesRef.current) return
    const values = submittedValuesRef.current

    const exercises = values.exercises.map((ex, i) => {
      const lastSet = ex.sets[ex.sets.length - 1]
      return {
        exerciseName: ex.exerciseName,
        orderIndex: i,
        defaultSets: ex.sets.length,
        defaultReps: lastSet?.reps ?? 8,
        defaultWeightLbs: lastSet?.weightLbs ?? null,
      }
    })

    try {
      const response = await sessionFetch(`/api/templates/${loadedTemplate.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: loadedTemplate.name, exercises }),
      })
      if (!response.ok) throw new Error("Template update failed")
      queryClient.invalidateQueries({ queryKey: ["templates"] })
      toast({ title: `"${loadedTemplate.name}" updated`, description: "Defaults updated with today's working sets." })
    } catch {
      toast({ title: "Session saved, but template defaults could not be updated", variant: "destructive" })
    }

    setShowUpdateModal(false)
    setLocation(`/lifts/${savedSessionId}`)
  }

  function handleTemplateUpdateDecline() {
    setShowUpdateModal(false)
    setLocation(`/lifts/${savedSessionId}`)
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <>
      <div className="space-y-6 max-w-4xl mx-auto animate-in fade-in duration-300">
        {/* Template loader */}
        {scheduledId && !loadedTemplate && (waiting ? <p role="status">Loading workout…</p>
          : templateList.isError ? <p role="alert">Couldn’t load templates. <Button type="button" variant="outline" onClick={() => templateList.refetch()}>Retry</Button></p>
          : !scheduled && <p role="status">{deletedTemplateMessage}</p>)}
        {!edit && templates && templates.length > 0 && (
          <Card className="border-border/50 bg-muted/20">
            <CardContent className="p-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground shrink-0">
                  <ClipboardList className="size-4" />
                  Load Template
                </div>
                <div className="flex min-w-0 basis-full items-center gap-2 sm:flex-1">
                  <select
                    aria-label="Load template"
                    value={selectedTemplateId}
                    onChange={(e) => { autoLoadHandled.current = true; setSelectedTemplateId(e.target.value) }}
                    className="min-w-0 flex-1 h-9 rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <option value="">Select a template…</option>
                    {templates.map((t) => (
                      <option key={t.id} value={String(t.id)}>{t.name}</option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!selectedTemplateId}
                    onClick={() => {
                      const selected = templates.find(t => String(t.id) === selectedTemplateId)
                      if (selected) loadTemplate(selected)
                    }}
                    className="shrink-0"
                  >
                    Load
                  </Button>
                </div>
                {loadedTemplate && (
                  <div role="status" className="flex min-w-0 items-center gap-1.5 text-xs rounded-md bg-success/15 px-2 py-1 text-success-foreground">
                    <CheckCircle2 className="size-3.5 shrink-0" />
                    <span className="break-words min-w-0">Using "{loadedTemplate.name}"</span>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        <Form {...form}>
          <form onChangeCapture={() => { autoLoadHandled.current = true }} onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
            {/* Session metadata */}
            <Card className="rounded-2xl border-border bg-card">
              <CardContent className="space-y-4 p-4 sm:p-6">
                <FormField control={form.control} name="name" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Workout name</FormLabel>
                    <FormControl><Input {...field} maxLength={120} placeholder="Optional" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <div className="grid grid-cols-1 sm:grid-cols-[2fr_1fr_1fr] gap-4">
                  <FormField
                    control={form.control}
                    name="date"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Date</FormLabel>
                        <FormControl>
                          <Input type="date" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField control={form.control} name="minutes" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Duration (min)</FormLabel>
                      <FormControl><Input {...field} type="number" min="0" placeholder="Optional" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="seconds" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Seconds</FormLabel>
                      <FormControl><Input {...field} type="number" min="0" max="59" placeholder="Optional" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>

                <CompetitionField {...form.register("competition")} />
                {form.watch("competition") ? <RaceEventPicker sport="strength" date={form.watch("date")}
                  eventId={eventId} originalId={edit?.session.eventId} onChange={setEventId}
                  durationSeconds={Number(form.watch("minutes")) * 60 + Number(form.watch("seconds"))}
                  disabled={createLiftSession.isPending || edit?.saving} />
                  : edit?.session.eventId && <p className="text-sm text-muted-foreground">Saving will unlink the race result.</p>}
                <FormField
                  control={form.control}
                  name="notes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Session Notes</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="How was the session overall? Energy levels, etc."
                          className="resize-none min-h-[60px]"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Exercises</h2>
                <p className="text-sm text-muted-foreground">Volume <span className="ml-1 font-mono tabular-nums font-bold text-foreground">{formatTonnage(totalTonnage)}</span></p>
              </div>
              {form.formState.errors.exercises?.message && <p role="alert" className="text-sm text-destructive">{form.formState.errors.exercises.message}</p>}
              {exercises.map((exercise, exIndex) => (
                <ExerciseFieldset
                  key={exercise.id + "-" + exIndex}
                  exIndex={exIndex}
                  form={form}
                  removeExercise={() => removeExercise(exIndex)}
                  edit={!!edit}
                  moveUp={exIndex > 0 ? () => moveExercise(exIndex, exIndex - 1) : undefined}
                  moveDown={exIndex < exercises.length - 1 ? () => moveExercise(exIndex, exIndex + 1) : undefined}
                  commonExerciseNames={commonExerciseNames || []}
                />
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto border-primary/50 text-primary hover:text-action-selected"
                onClick={() => appendExercise({ exerciseName: "", sets: [{ weightLbs: 0, reps: 0, rpe: "" }] })}
              >
                <Plus className="size-4 mr-2" />
                Add Exercise
              </Button>

              <div className="flex gap-4 w-full sm:w-auto">
                <Button type="button" variant="ghost" onClick={edit ? edit.cancel : () => setLocation("/activities/new")} className="flex-1 sm:flex-none">
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={createLiftSession.isPending || edit?.saving}
                  className="flex-1 sm:flex-none font-bold"
                >
                  {createLiftSession.isPending || edit?.saving ? "Saving…" : edit ? "Save changes" : "Save workout"}
                </Button>
              </div>
            </div>
          </form>
        </Form>
      </div>

      {/* Template update modal */}
      {showUpdateModal && loadedTemplate && (
        <div className="fixed inset-0 bg-background/80 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <Card className="max-w-md w-full border-border shadow-2xl">
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-full bg-muted flex items-center justify-center shrink-0">
                  <ClipboardList className="size-5 text-muted-foreground" />
                </div>
                <div>
                  <h3 className="font-bold text-lg">Update template?</h3>
                  <p className="text-sm text-muted-foreground">
                    Save today's working sets as new defaults for "{loadedTemplate.name}"?
                  </p>
                </div>
              </div>

              <p className="text-sm text-muted-foreground border-l-2 border-border pl-3">
                The last set of each exercise will become the new default weight and reps.
                This helps you progressively overload next session.
              </p>

              <div className="flex gap-3 justify-end pt-2">
                <Button variant="ghost" onClick={handleTemplateUpdateDecline}>
                  No, skip
                </Button>
                <Button
                  className="font-semibold"
                  onClick={handleTemplateUpdateConfirm}
                >
                  Yes, update defaults
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  )
}

function MoveButtons({ label, up, down }: { label: string; up?: () => void; down?: () => void }) {
  return <div className="flex shrink-0">
    <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={"Move " + label + " up"} disabled={!up} onClick={up}>
      <ArrowUp className="size-4" />
    </Button>
    <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={"Move " + label + " down"} disabled={!down} onClick={down}>
      <ArrowDown className="size-4" />
    </Button>
  </div>
}

function ExerciseFieldset({
  exIndex,
  edit,
  moveUp,
  moveDown,
  form,
  removeExercise,
  commonExerciseNames,
}: {
  exIndex: number
  edit: boolean
  moveUp?: () => void
  moveDown?: () => void
  form: UseFormReturn<FormValues>
  removeExercise: () => void
  commonExerciseNames: string[]
}) {
  const { fields: sets, move: moveSet, append: appendSet, remove: removeSet } = useFieldArray({
    control: form.control,
    name: `exercises.${exIndex}.sets`,
  })

  const [showSuggestions, setShowSuggestions] = useState(false)
  const currentName = form.watch(`exercises.${exIndex}.exerciseName`) || ""
  const filteredSuggestions = commonExerciseNames
    .filter((n) => n.toLowerCase().includes(currentName.toLowerCase()) && n.toLowerCase() !== currentName.toLowerCase())
    .slice(0, 5)

  return (
    <Card className="border-border/50 bg-card overflow-hidden">
      <div className="bg-muted/30 px-3 py-3 border-b border-border/50 flex items-center justify-between gap-1 sm:gap-3">
        <div className="min-w-0 flex-1 relative">
          <FormField
            control={form.control}
            name={`exercises.${exIndex}.exerciseName`}
            render={({ field }) => (
              <FormItem>
                <FormControl>
                  <div className="relative">
                    <Dumbbell className="absolute left-3 top-3 size-4 text-muted-foreground" />
                    <Input
                      {...field}
                      aria-label={`Exercise ${exIndex + 1} name`}
                      placeholder="Exercise name"
                      className="pl-9 font-bold text-lg bg-background"
                      onFocus={() => setShowSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                    />
                    {showSuggestions && filteredSuggestions.length > 0 && (
                      <div className="absolute z-10 w-full mt-1 bg-popover border border-border rounded-md shadow-md max-h-48 overflow-y-auto">
                        {filteredSuggestions.map((name) => (
                          <div
                            key={name}
                            className="px-3 py-2 text-sm cursor-pointer hover:bg-accent hover:text-accent-foreground"
                            onMouseDown={(e) => {
                              e.preventDefault()
                              form.setValue(`exercises.${exIndex}.exerciseName`, name, { shouldDirty: true })
                              setShowSuggestions(false)
                            }}
                          >
                            {name}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        {edit && (moveUp || moveDown) && <MoveButtons label={"exercise " + (exIndex + 1)} up={moveUp} down={moveDown} />}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Remove exercise ${exIndex + 1}`}
          onClick={removeExercise}
          className="text-muted-foreground hover:text-destructive shrink-0"
        >
          <Trash2 className="size-4" />
        </Button>
      </div>

      <div className="p-2 sm:p-4 space-y-4">
        {edit && <FormField control={form.control} name={`exercises.${exIndex}.notes`} render={({ field }) => (
          <FormItem>
            <FormControl><Input {...field} aria-label={"Exercise " + (exIndex + 1) + " notes"} placeholder="Exercise notes (optional)" /></FormControl>
            <FormMessage />
          </FormItem>
        )} />}
        <div className="grid grid-cols-12 gap-1 sm:gap-2 text-[10px] sm:text-xs font-semibold text-muted-foreground uppercase tracking-wide sm:px-2">
          <div className="col-span-1 text-center">Set</div>
          <div className="col-span-4">Weight (lbs)</div>
          <div className="col-span-3">Reps</div>
          <div className="col-span-3">RPE</div>
          <div className="col-span-1"></div>
        </div>

        {sets.map((set, setIndex) => (
          <div key={set.id} className="grid grid-cols-12 gap-1 sm:gap-2 items-start sm:px-2 group">
            <div className="col-span-1 flex items-center justify-center h-10 font-mono tabular-nums text-muted-foreground">
              {setIndex + 1}
            </div>
            <div className="col-span-4">
              <FormField
                control={form.control}
                name={`exercises.${exIndex}.sets.${setIndex}.weightLbs`}
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <Input aria-label={`Weight, exercise ${exIndex + 1}, set ${setIndex + 1}`} type="number" step="0.01" min="0" placeholder="0" className="px-1 sm:px-3 font-mono tabular-nums text-right bg-background" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <div className="col-span-3">
              <FormField
                control={form.control}
                name={`exercises.${exIndex}.sets.${setIndex}.reps`}
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <Input aria-label={`Reps, exercise ${exIndex + 1}, set ${setIndex + 1}`} type="number" min="1" placeholder="0" className="px-1 sm:px-3 font-mono tabular-nums text-center bg-background" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <div className="col-span-3">
              <FormField
                control={form.control}
                name={`exercises.${exIndex}.sets.${setIndex}.rpe`}
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <Input aria-label={`Effort, exercise ${exIndex + 1}, set ${setIndex + 1}`} type="number" min="1" max="10" placeholder="-" className="px-1 sm:px-3 font-mono tabular-nums text-center bg-background" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <div className="col-span-1 flex items-center justify-center h-10">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => removeSet(setIndex)}
                aria-label={`Remove set ${setIndex + 1}`}
                disabled={!edit && sets.length === 1}
                className="size-8 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3" />
              </Button>
            </div>
            {edit && sets.length > 1 && <div className="col-span-12 flex justify-end">
              <MoveButtons label={`set ${setIndex + 1} in exercise ${exIndex + 1}`}
                up={setIndex > 0 ? () => moveSet(setIndex, setIndex - 1) : undefined}
                down={setIndex < sets.length - 1 ? () => moveSet(setIndex, setIndex + 1) : undefined} />
            </div>}
          </div>
        ))}

        <div className="px-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-xs text-primary hover:text-action-selected"
            onClick={() => {
              const lastSet = form.getValues(`exercises.${exIndex}.sets`).slice(-1)[0]
              appendSet({
                weightLbs: lastSet ? lastSet.weightLbs : 0,
                reps: lastSet ? lastSet.reps : 0,
                rpe: lastSet ? lastSet.rpe : "",
              })
            }}
          >
            <Plus className="size-3 mr-1" /> Add Set
          </Button>
        </div>
      </div>
    </Card>
  )
}
