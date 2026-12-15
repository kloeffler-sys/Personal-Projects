import { localDateInput } from "@/lib/training"
import { useState } from "react"
import { useLocation } from "wouter"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useCreateRun } from "@workspace/api-client-react"
import { getGetDashboardQueryKey, getGetRunStatsQueryKey, getListRunsQueryKey } from "@workspace/api-client-react"
import { useQueryClient } from "@tanstack/react-query"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { ArrowLeft, Activity, Info } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { formatPace } from "@/lib/utils"

const runTypes = ["Easy", "Tempo", "Interval", "Long Run", "Race", "Trail", "Other"]

const formSchema = z.object({
  date: z.string().min(1, "Date is required"),
  distanceMiles: z.coerce.number().positive("Distance must be positive"),
  durationMinutes: z.coerce.number().positive("Duration must be positive"),
  durationSecondsPart: z.coerce.number().min(0).max(59).default(0),
  type: z.string().min(1, "Type is required"),
  avgHr: z.coerce.number().min(30).max(250).optional().or(z.literal('')),
  maxHr: z.coerce.number().min(30).max(250).optional().or(z.literal('')),
  elevationGainFeet: z.coerce.number().min(0).optional().or(z.literal('')),
  rpe: z.coerce.number().min(1).max(10).optional().or(z.literal('')),
  treadmill: z.boolean().default(false),
  inclinePercent: z.coerce.number().min(0).max(30).optional().or(z.literal('')),
  notes: z.string().optional(),
})

export default function LogRunForm() {
  const [, setLocation] = useLocation()
  const { toast } = useToast()
  const createRun = useCreateRun()
  const queryClient = useQueryClient()

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      date: localDateInput(),
      distanceMiles: 0,
      durationMinutes: 0,
      durationSecondsPart: 0,
      type: "Easy",
      avgHr: "",
      maxHr: "",
      elevationGainFeet: "",
      rpe: "",
      treadmill: false,
      inclinePercent: "",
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
    const totalSecs = (values.durationMinutes * 60) + values.durationSecondsPart

    createRun.mutate({
      data: {
        date: values.date,
        distanceMiles: values.distanceMiles,
        durationSeconds: totalSecs,
        type: values.type,
        treadmill: values.treadmill,
        inclinePercent: values.treadmill && values.inclinePercent !== "" ? Number(values.inclinePercent) : null,
        avgHr: values.avgHr ? Number(values.avgHr) : undefined,
        maxHr: values.maxHr ? Number(values.maxHr) : undefined,
        elevationGainFeet: values.elevationGainFeet ? Number(values.elevationGainFeet) : undefined,
        rpe: values.rpe ? Number(values.rpe) : undefined,
        notes: values.notes || undefined,
      }
    }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListRunsQueryKey() })
        queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() })
        queryClient.invalidateQueries({ queryKey: getGetRunStatsQueryKey() })
        queryClient.invalidateQueries({ queryKey: ["calendar"] })
        toast({ title: "Run logged successfully", description: "Your training log has been updated." })
        setLocation("/runs")
      },
      onError: () => {
        toast({ title: "Error", description: "Failed to log run. Please try again.", variant: "destructive" })
      }
    })
  }

  return (
    <div className="space-y-6 max-w-3xl mx-auto animate-in fade-in duration-300">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/runs")} className="shrink-0">
          <ArrowLeft className="size-5" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold tracking-tight font-sans">Log a Run</h1>
          <p className="text-muted-foreground mt-1">Record your mileage and metrics.</p>
        </div>
      </div>

      <Card className="border-border bg-card">
        <CardContent className="p-6">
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
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select type" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {runTypes.map(t => (
                            <SelectItem key={t} value={t}>{t}</SelectItem>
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

              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 p-4 bg-muted/30 rounded-lg border border-border/50">
                <div className="md:col-span-4">
                  <FormField
                    control={form.control}
                    name="distanceMiles"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Distance (miles)</FormLabel>
                        <FormControl>
                          <Input type="number" step="0.01" min="0" placeholder="0.00" {...field} className="font-mono text-lg" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="md:col-span-5 grid grid-cols-2 gap-2">
                  <FormField
                    control={form.control}
                    name="durationMinutes"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Duration (min)</FormLabel>
                        <FormControl>
                          <Input type="number" min="0" placeholder="MM" {...field} className="font-mono text-lg" />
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
                        <FormLabel>(sec)</FormLabel>
                        <FormControl>
                          <Input type="number" min="0" max="59" placeholder="SS" {...field} className="font-mono text-lg" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="md:col-span-3 flex flex-col justify-center">
                  <FormLabel className="mb-2">Avg Pace</FormLabel>
                  <div className="flex items-center gap-2 h-10 px-3 rounded-md bg-primary/10 text-primary border border-primary/20 font-mono font-bold">
                    <Activity className="size-4 shrink-0" />
                    {pace ? formatPace(pace) : "-- /mi"}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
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
                <Button type="button" variant="ghost" onClick={() => setLocation("/runs")}>Cancel</Button>
                <Button type="submit" disabled={createRun.isPending} className="font-bold">
                  {createRun.isPending ? "Saving..." : "Save Run"}
                </Button>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  )
}
