import { localDateInput } from "@/lib/training"
import { useState, type FormEvent } from "react"
import { Link, useLocation } from "wouter"
import { ArrowLeft, Bike, Check, Waves } from "lucide-react"
import { useCreateTrainingActivity } from "@workspace/api-client-react"
import { getGetDashboardQueryKey, getListTrainingActivitiesQueryKey } from "@workspace/api-client-react"
import { useQueryClient } from "@tanstack/react-query"
import type { TrainingActivityInput } from "@workspace/api-client-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"

const kinds: { value: TrainingActivityInput["activityType"]; title: string; hint: string }[] = [
  { value: "swimming", title: "Swimming", hint: "Pool or open water" }, { value: "cycling", title: "Cycling", hint: "Road, trail, or spin" },
  { value: "elliptical", title: "Elliptical", hint: "Low-impact cardio" }, { value: "stairmaster", title: "StairMaster", hint: "Climbing session" },
  { value: "sauna", title: "Sauna / heat", hint: "Recovery exposure" },
]
export default function NewActivity() {
  const [, setLocation] = useLocation()
  const { toast } = useToast()
  const create = useCreateTrainingActivity()
  const queryClient = useQueryClient()
  const [activityType, setActivityType] = useState<TrainingActivityInput["activityType"]>("cycling")
  const [date, setDate] = useState(localDateInput())
  const [duration, setDuration] = useState("")
  const [distance, setDistance] = useState("")
  const [rpe, setRpe] = useState("")
  const [notes, setNotes] = useState("")
  const [error, setError] = useState("")

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!duration || Number(duration) < 1) { setError("Add a duration of at least one minute."); return }
    setError("")
    create.mutate({ data: { date, activityType, durationMinutes: Number(duration), distanceMiles: activityType !== "sauna" && distance ? Number(distance) : null, rpe: rpe ? Number(rpe) : null, notes: notes || null } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListTrainingActivitiesQueryKey() })
        queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() })
        queryClient.invalidateQueries({ queryKey: ["calendar"] })
        toast({ title: "Session added", description: "Your training history is up to date." })
        setLocation("/runs")
      },
      onError: () => setError("Your session could not be saved. Check your connection and try again."),
    })
  }
  return <div className="max-w-3xl mx-auto space-y-6 animate-in fade-in duration-300">
    <div className="flex items-center gap-4"><Link href="/runs" data-testid="link-activity-back" className="p-2 rounded-full border border-border text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /></Link><div><p className="text-xs font-bold uppercase tracking-[0.2em] text-primary">Training log</p><h1 className="text-3xl font-bold tracking-tight">Log a session</h1></div></div>
    <p className="text-muted-foreground -mt-3">Every kind of work counts. Capture the effort, then get on with your day.</p>
    <form onSubmit={submit} className="space-y-5">
      <Card><CardHeader><CardTitle>Choose a modality</CardTitle></CardHeader><CardContent className="grid grid-cols-2 sm:grid-cols-3 gap-3">{kinds.map((item, index) => <button type="button" key={item.value} data-testid={`activity-type-${item.value}`} onClick={() => setActivityType(item.value)} className={`relative min-h-24 rounded-xl border p-3 text-left transition ${activityType === item.value ? "border-primary/60 bg-primary/10" : "border-border/60 bg-background/30 hover:border-primary/40"}`}><span className={`mb-3 grid size-8 place-items-center rounded-lg ${activityType === item.value ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{index === 0 ? <Waves className="size-4" /> : index === 1 ? <Bike className="size-4" /> : <span className="text-xs font-bold">{index === 4 ? "H" : index + 1}</span>}</span><span className="block font-semibold">{item.title}</span><span className="text-xs text-muted-foreground">{item.hint}</span>{activityType === item.value && <Check className="absolute right-3 top-3 size-4 text-primary" />}</button>)}</CardContent></Card>
      <Card><CardHeader><CardTitle>Session details</CardTitle></CardHeader><CardContent className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-2 text-sm font-medium block">Date<Input data-testid="input-activity-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="space-y-2 text-sm font-medium block">Duration (minutes)<Input data-testid="input-activity-duration" type="number" min="1" required value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="45" /></label>
          {activityType !== "sauna" && <label className="space-y-2 text-sm font-medium block">Distance (miles) <span className="text-muted-foreground font-normal">optional</span><Input data-testid="input-activity-distance" type="number" min="0" step="0.01" value={distance} onChange={(e) => setDistance(e.target.value)} placeholder="0.00" /></label>}
          <label className="space-y-2 text-sm font-medium block">Effort (RPE 1–10) <span className="text-muted-foreground font-normal">optional</span><Input data-testid="input-activity-rpe" type="number" min="1" max="10" value={rpe} onChange={(e) => setRpe(e.target.value)} placeholder="Easy to all-out" /></label>
        </div>
        <label className="space-y-2 text-sm font-medium block">Notes <span className="text-muted-foreground font-normal">optional</span><Textarea data-testid="input-activity-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="How did it feel?" className="resize-none" /></label>
        {error && <p data-testid="status-activity-error" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-border/50 pt-4"><Button type="button" variant="ghost" onClick={() => setLocation("/runs")}>Cancel</Button><Button type="submit" disabled={create.isPending} data-testid="button-save-activity">{create.isPending ? "Saving…" : "Save session"}</Button></div>
      </CardContent></Card>
    </form>
  </div>
}
