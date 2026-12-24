import { activityHref } from "@/workout/history"
import { localDateInput, runTypes } from "@/lib/training"
import { useState } from "react"
import { useLocation } from "wouter"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useCreateRun, type RaceEvent, type Run, type RunInput } from "@workspace/api-client-react"
import { RaceEventPicker, raceEventError } from "@/components/race-event-picker"
import { useLoggedWorkout } from "@/hooks/use-logged-workout"
import type { PlannedStart } from "@/lib/plans"
import { plannedRunSettings } from "@/workout/model"
import { type EditMode, runPayload, runValues } from "@/lib/edit-session"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Activity } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { formatPace } from "@/lib/utils"


const formSchema = z.object({
  date: z.string().min(1, "Date is required"),
  distanceMiles: z.coerce.number().positive("Distance must be positive"),
  durationMinutes: z.coerce.number().int().nonnegative(),
  durationSecondsPart: z.coerce.number().int().min(0).max(59).default(0),
  type: z.string().min(1, "Type is required"),
  avgHr: z.literal("").or(z.coerce.number().int().min(0)).optional(),
  maxHr: z.literal("").or(z.coerce.number().int().min(0)).optional(),
  elevationGainFeet: z.literal("").or(z.coerce.number().int().min(0)).optional(),
  rpe: z.coerce.number().min(1).max(10).optional().or(z.literal('')),
  treadmill: z.boolean().default(false),
  inclinePercent: z.literal("").or(z.coerce.number().min(0).max(30)),
  notes: z.string().optional(),
}).refine(values => values.durationMinutes > 0 || values.durationSecondsPart > 0, {
  path: ["durationMinutes"], message: "Enter a duration of at least one second.",
})

export default function LogRunForm({ planned, edit, race }: { planned?: PlannedStart; edit?: EditMode<Run, RunInput & { typePicked?: boolean }>; race?: RaceEvent }) {
  const [typePicked, setTypePicked] = useState(false)
  const [eventId, setEventId] = useState(edit?.session.eventId ?? race?.id ?? null)
  const { clientSessionId, mutation } = useLoggedWorkout(planned, "run", "Run saved")
  const [, setLocation] = useLocation()
  const { toast } = useToast()
  const createRun = useCreateRun({ mutation })

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: edit ? { ...runValues(edit.session), ...(race && { type: "Race" }) } : {
      date: race?.date ?? planned?.date ?? localDateInput(),
      distanceMiles: planned || race ? undefined : 0,
      durationMinutes: 0,
      durationSecondsPart: 0,
      ...plannedRunSettings(planned),
      ...(race && { type: "Race" }),
      avgHr: "",
      maxHr: "",
      elevationGainFeet: "",
      rpe: "",
      notes: "",
    },
  })

  const distance = form.watch("distanceMiles")
  const durationMinutes = form.watch("durationMinutes")
  const durationSecondsPart = form.watch("durationSecondsPart")
  const treadmill = form.watch("treadmill")

  const totalSeconds = (Number(durationMinutes) || 0) * 60 + (Number(durationSecondsPart) || 0)
  const pace = distance > 0 && totalSeconds > 0 ? (totalSeconds / 60) / distance : null

  function onSubmit(values: z.infer<typeof formSchema>) {
    const data = { ...runPayload(values), eventId: values.type === "Race" ? eventId : null }
    if (edit) return edit.save({ ...data, typePicked })
    createRun.mutate({ data: { ...data, clientSessionId, typeSource: planned && !typePicked && !race ? "plan" : "athlete" } }, {
      onSuccess: saved => {
        setLocation(activityHref("run", saved.id), { replace: true })
      },
      onError: error => {
        toast({ title: "Error", description: raceEventError(error) ?? "Failed to log run. Please try again.", variant: "destructive" })
      }
    })
  }

  return (
    <div className="space-y-6 max-w-3xl mx-auto animate-in fade-in duration-300">
      <Card className="rounded-2xl border-border bg-card">
        <CardContent className="p-4 sm:p-6">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              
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
                
                <FormField
                  control={form.control}
                  name="type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Run Type</FormLabel>
                      <Select onValueChange={value => { setTypePicked(true); field.onChange(value); edit?.changed() }} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select type" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {Array.from(new Set([...runTypes, field.value])).map(t => (
                            <SelectItem key={t} value={t} onPointerUp={() => setTypePicked(true)}
                              onKeyDown={e => { if (e.key === "Enter" || e.key === " ") setTypePicked(true) }}>{t}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="rounded-lg border border-border/60 bg-muted/20 p-4 space-y-4">
                <label className="flex items-center gap-3 text-sm font-semibold cursor-pointer">
                  <input
                    data-testid="input-run-treadmill"
                    type="checkbox"
                    checked={treadmill}
                    onChange={(event) => {
                      form.setValue("treadmill", event.target.checked)
                      if (!event.target.checked) form.setValue("inclinePercent", "")
                    }}
                    className="size-4 accent-primary"
                  />
                  This was a treadmill run
                </label>
                {treadmill && (
                  <FormField
                    control={form.control}
                    name="inclinePercent"
                    render={({ field }) => (
                      <FormItem className="max-w-xs">
                        <FormLabel>Incline (%)</FormLabel>
                        <FormControl>
                          <Input data-testid="input-run-incline" type="number" min="0" max="30" step="0.1" placeholder="1.0" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 p-4 bg-muted/30 rounded-lg border border-border/50">
                <div className="lg:col-span-4">
                  <FormField
                    control={form.control}
                    name="distanceMiles"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Distance (miles)</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.001" min="0" placeholder="0.00" {...field} value={field.value ?? ""} className="font-mono tabular-nums text-lg" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="lg:col-span-5 grid grid-cols-2 gap-2">
                  <FormField
                    control={form.control}
                    name="durationMinutes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Duration (min)</FormLabel>
                        <FormControl>
                          <Input type="number" min="0" placeholder="MM" {...field} className="font-mono tabular-nums text-lg" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="durationSecondsPart"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Seconds</FormLabel>
                        <FormControl>
                          <Input type="number" min="0" max="59" placeholder="SS" {...field} className="font-mono tabular-nums text-lg" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="lg:col-span-3 flex flex-col justify-center">
                  <FormLabel className="mb-2">Avg Pace</FormLabel>
                  <div className="flex items-center gap-2 h-10 px-3 rounded-md bg-muted text-foreground border font-mono tabular-nums font-bold">
                    <Activity className="size-4 shrink-0" />
                    {pace ? formatPace(pace) : "-- /mi"}
                  </div>
                </div>
              </div>

              {form.watch("type") === "Race" ? <RaceEventPicker sport="run" date={form.watch("date")}
                eventId={eventId} originalId={edit?.session.eventId} onChange={setEventId}
                durationSeconds={totalSeconds} distanceMiles={Number(distance)} disabled={createRun.isPending || edit?.saving} />
                : edit?.session.eventId && <p className="text-sm text-muted-foreground">Changing the run type will unlink the race result.</p>}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <FormField
                  control={form.control}
                  name="avgHr"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Avg HR (bpm)</FormLabel>
                      <FormControl>
                        <Input type="number" placeholder="Optional" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="maxHr"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Max HR (bpm)</FormLabel>
                      <FormControl>
                        <Input type="number" placeholder="Optional" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="elevationGainFeet"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Elevation (ft)</FormLabel>
                      <FormControl>
                        <Input type="number" placeholder="Optional" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="rpe"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>RPE (1-10)</FormLabel>
                      <FormControl>
                        <Input type="number" min="1" max="10" placeholder="Optional" {...field} />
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
                    <FormLabel>Notes</FormLabel>
                    <FormControl>
                      <Textarea placeholder="How did it feel? Any weather notes or route details?" className="resize-none" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex justify-end gap-4 pt-4 border-t border-border/50">
                <Button type="button" variant="ghost" onClick={edit ? edit.cancel : () => setLocation("/activities/new")}>Cancel</Button>
                <Button type="submit" disabled={createRun.isPending || edit?.saving} className="font-bold">
                  {createRun.isPending || edit?.saving ? "Saving…" : edit ? "Save changes" : "Save run"}
                </Button>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  )
}
