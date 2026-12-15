import { useState, useMemo, useRef } from "react"
import { useLocation } from "wouter"
import { useForm, useFieldArray } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { getGetDashboardQueryKey, getGetLiftStatsQueryKey, useCreateLiftSession, useGetExerciseNames } from "@workspace/api-client-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { ArrowLeft, Plus, Trash2, Dumbbell, ClipboardList, CheckCircle2 } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { formatTonnage } from "@/lib/utils"
import type { WorkoutTemplate } from "./templates"
import { fetchTemplates } from "./templates"

const API = import.meta.env.BASE_URL.replace(/\/$/, "")

// ─── Form schema ──────────────────────────────────────────────────────────────

const setSchema = z.object({
  weightLbs: z.coerce.number().min(0, "Weight required"),
  reps: z.coerce.number().min(1, "Reps required"),
  rpe: z.coerce.number().min(1).max(10).optional().or(z.literal("")),
})

const exerciseSchema = z.object({
  exerciseName: z.string().min(1, "Exercise name required"),
  sets: z.array(setSchema).min(1, "At least one set required"),
})

const formSchema = z.object({
  date: z.string().min(1, "Date is required"),
  notes: z.string().optional(),
  exercises: z.array(exerciseSchema).min(1, "Add at least one exercise"),
})

type FormValues = z.infer<typeof formSchema>

// ─── Main component ───────────────────────────────────────────────────────────

export default function LogLiftForm() {
  const [, setLocation] = useLocation()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const createLiftSession = useCreateLiftSession()
  const { data: commonExerciseNames } = useGetExerciseNames()

  // Template state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("")
  const [loadedTemplate, setLoadedTemplate] = useState<{ id: number; name: string } | null>(null)
  const [showUpdateModal, setShowUpdateModal] = useState(false)
  const [savedSessionId, setSavedSessionId] = useState<number | null>(null)
  const submittedValuesRef = useRef<FormValues | null>(null)

  const { data: templates } = useQuery({
    queryKey: ["templates"],
    queryFn: fetchTemplates,
    staleTime: 30_000,
  })

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      date: new Date().toISOString().split("T")[0],
      notes: "",
      exercises: [{ exerciseName: "", sets: [{ weightLbs: 0, reps: 0, rpe: "" }] }],
    },
  })

  const { fields: exercises, append: appendExercise, remove: removeExercise, replace: replaceExercises } = useFieldArray({
    control: form.control,
    name: "exercises",
  })

  const watchExercises = form.watch("exercises")

  const totalTonnage = useMemo(() => {
    return watchExercises.reduce((total, ex) => {
      return total + (ex.sets?.reduce((setTotal, set) => {
        return setTotal + ((Number(set.weightLbs) || 0) * (Number(set.reps) || 0))
      }, 0) || 0)
    }, 0)
  }, [watchExercises])

  // ─── Load template ─────────────────────────────────────────────────────────

  function handleLoadTemplate() {
    const tmpl = templates?.find((t) => String(t.id) === selectedTemplateId)
    if (!tmpl) return
    setLoadedTemplate({ id: tmpl.id, name: tmpl.name })

    const newExercises = tmpl.exercises
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((ex) => ({
        exerciseName: ex.exerciseName,
        sets: Array.from({ length: ex.defaultSets }, () => ({
          weightLbs: ex.defaultWeightLbs ?? 0,
          reps: ex.defaultReps,
          rpe: "" as const,
        })),
      }))

    replaceExercises(newExercises)
    toast({ title: `Loaded "${tmpl.name}"`, description: `${tmpl.exercises.length} exercises pre-filled.` })
  }

  // ─── Submit ────────────────────────────────────────────────────────────────

  function onSubmit(values: FormValues) {
    submittedValuesRef.current = values
    createLiftSession.mutate(
      {
        data: {
          date: values.date,
          notes: values.notes || undefined,
          exercises: values.exercises.map((ex, exIdx) => ({
            exerciseName: ex.exerciseName,
            orderIndex: exIdx,
            sets: ex.sets.map((set, setIdx) => ({
              weightLbs: set.weightLbs,
              reps: set.reps,
              rpe: set.rpe ? Number(set.rpe) : undefined,
              setNumber: setIdx + 1,
            })),
          })),
        },
      },
      {
        onSuccess: (data) => {
          queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() })
          queryClient.invalidateQueries({ queryKey: getGetLiftStatsQueryKey() })
          queryClient.invalidateQueries({ queryKey: ["calendar"] })
          if (loadedTemplate) {
            setSavedSessionId(data.id)
            setShowUpdateModal(true)
          } else {
            toast({ title: "Session logged successfully" })
            setLocation(`/lifts/${data.id}`)
          }
        },
        onError: () => {
          toast({ title: "Error", description: "Failed to log session. Please try again.", variant: "destructive" })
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
      await fetch(`${API}/api/templates/${loadedTemplate.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: loadedTemplate.name, exercises }),
      })
      queryClient.invalidateQueries({ queryKey: ["templates"] })
      toast({ title: `"${loadedTemplate.name}" updated`, description: "Defaults updated with today's working sets." })
    } catch {
      toast({ title: "Couldn't update template", variant: "destructive" })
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
        {/* Page header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Button type="button" variant="ghost" size="icon" onClick={() => setLocation("/lifts")} className="shrink-0">
              <ArrowLeft className="size-5" />
            </Button>
            <div>
              <h1 className="text-3xl font-bold tracking-tight font-sans text-accent">Log a Lift</h1>
              <p className="text-muted-foreground mt-1">Record your strength session.</p>
            </div>
          </div>
          <div className="px-4 py-2 bg-accent/10 border border-accent/20 rounded-md flex flex-col items-end">
            <span className="text-[10px] uppercase font-bold text-accent tracking-wider">Session Volume</span>
            <span className="font-mono text-xl font-bold text-accent">{formatTonnage(totalTonnage)}</span>
          </div>
        </div>

        {/* Template loader */}
        {templates && templates.length > 0 && (
          <Card className="border-border/50 bg-muted/20">
            <CardContent className="p-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground shrink-0">
                  <ClipboardList className="size-4" />
                  Load Template
                </div>
                <div className="flex flex-1 items-center gap-2 w-full sm:w-auto">
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => setSelectedTemplateId(e.target.value)}
                    className="flex-1 h-9 rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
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
                    onClick={handleLoadTemplate}
                    className="shrink-0"
                  >
                    Load
                  </Button>
                </div>
                {loadedTemplate && (
                  <div className="flex items-center gap-1.5 text-xs text-emerald-400 shrink-0">
                    <CheckCircle2 className="size-3.5" />
                    Using "{loadedTemplate.name}"
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
            {/* Session metadata */}
            <Card className="border-border bg-card">
              <CardContent className="p-6 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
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
                </div>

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

            {/* Exercises */}
            <div className="space-y-6">
              {exercises.map((exercise, exIndex) => (
                <ExerciseFieldset
                  key={exercise.id}
                  exIndex={exIndex}
                  form={form}
                  removeExercise={() => removeExercise(exIndex)}
                  commonExerciseNames={commonExerciseNames || []}
                />
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto border-accent/50 text-accent hover:bg-accent hover:text-accent-foreground"
                onClick={() => appendExercise({ exerciseName: "", sets: [{ weightLbs: 0, reps: 0, rpe: "" }] })}
              >
                <Plus className="size-4 mr-2" />
                Add Exercise
              </Button>

              <div className="flex gap-4 w-full sm:w-auto">
                <Button type="button" variant="ghost" onClick={() => setLocation("/lifts")} className="flex-1 sm:flex-none">
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={createLiftSession.isPending}
                  className="flex-1 sm:flex-none font-bold bg-accent text-accent-foreground hover:bg-accent/90"
                >
                  {createLiftSession.isPending ? "Saving…" : "Save Session"}
                </Button>
              </div>
            </div>
          </form>
        </Form>
      </div>

      {/* Template update modal */}
      {showUpdateModal && loadedTemplate && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <Card className="max-w-md w-full border-border shadow-2xl">
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="size-10 rounded-full bg-accent/10 flex items-center justify-center shrink-0">
                  <ClipboardList className="size-5 text-accent" />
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
                  className="bg-accent text-accent-foreground hover:bg-accent/90 font-semibold"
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

// ─── ExerciseFieldset (unchanged) ─────────────────────────────────────────────

function ExerciseFieldset({
  exIndex,
  form,
  removeExercise,
  commonExerciseNames,
}: {
  exIndex: number
  form: any
  removeExercise: () => void
  commonExerciseNames: string[]
}) {
  const { fields: sets, append: appendSet, remove: removeSet } = useFieldArray({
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
      <div className="bg-muted/30 p-4 border-b border-border/50 flex items-start justify-between gap-4">
        <div className="flex-1 relative">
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
                      placeholder="Exercise Name (e.g. Back Squat)"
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
                              form.setValue(`exercises.${exIndex}.exerciseName`, name)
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
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={removeExercise}
          className="text-muted-foreground hover:text-destructive shrink-0"
        >
          <Trash2 className="size-4" />
        </Button>
      </div>

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-12 gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider px-2">
          <div className="col-span-1 text-center">Set</div>
          <div className="col-span-4">Weight (lbs)</div>
          <div className="col-span-3">Reps</div>
          <div className="col-span-3">RPE</div>
          <div className="col-span-1"></div>
        </div>

        {sets.map((set, setIndex) => (
          <div key={set.id} className="grid grid-cols-12 gap-2 items-start px-2 group">
            <div className="col-span-1 flex items-center justify-center h-10 font-mono text-muted-foreground">
              {setIndex + 1}
            </div>
            <div className="col-span-4">
              <FormField
                control={form.control}
                name={`exercises.${exIndex}.sets.${setIndex}.weightLbs`}
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <Input type="number" step="0.5" min="0" placeholder="0" className="font-mono text-right bg-background" {...field} />
                    </FormControl>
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
                      <Input type="number" min="0" placeholder="0" className="font-mono text-center bg-background" {...field} />
                    </FormControl>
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
                      <Input type="number" min="1" max="10" placeholder="-" className="font-mono text-center bg-background" {...field} />
                    </FormControl>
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
                className="size-8 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity hover:text-destructive"
              >
                <Trash2 className="size-3" />
              </Button>
            </div>
          </div>
        ))}

        <div className="px-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-xs text-muted-foreground hover:text-foreground"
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
