import { useEffect, useState } from "react"
import { Link } from "wouter"
import { Activity, ArrowLeft, Check, Dumbbell, Heart, LoaderCircle, Save, UserRound } from "lucide-react"
import { useGetTrainingProfile, useUpdateTrainingProfile, getGetTrainingProfileQueryKey } from "@workspace/api-client-react"
import type { TrainingProfileInput } from "@workspace/api-client-react"
import { useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/hooks/use-toast"
import { StravaCard } from "@/components/strava-card"

const focusOptions: TrainingProfileInput["focusAreas"] = ["Endurance", "Strength", "Speed", "Power", "Hypertrophy"]
const modalities: { value: TrainingProfileInput["favoriteModalities"][number]; label: string }[] = [
  { value: "running", label: "Running" }, { value: "strength", label: "Strength" },
  { value: "swimming", label: "Swimming" }, { value: "cycling", label: "Cycling" },
  { value: "elliptical", label: "Elliptical" }, { value: "stairmaster", label: "StairMaster" },
  { value: "sauna", label: "Sauna / heat" },
]

export default function Profile() {
  const { data: profile, isLoading, isError, refetch } = useGetTrainingProfile()
  const update = useUpdateTrainingProfile()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [primarySport, setPrimarySport] = useState<TrainingProfileInput["primarySport"]>("running")
  const [focusAreas, setFocusAreas] = useState<TrainingProfileInput["focusAreas"]>([])
  const [favoriteModalities, setFavoriteModalities] = useState<TrainingProfileInput["favoriteModalities"]>([])
  const [days, setDays] = useState("4")
  const [goal, setGoal] = useState("")

  useEffect(() => {
    if (!profile) return
    setPrimarySport(profile.primarySport)
    setFocusAreas(profile.focusAreas)
    setFavoriteModalities(profile.favoriteModalities)
    setDays(String(profile.trainingDaysPerWeek))
    setGoal(profile.goalDescription ?? "")
  }, [profile])

  function toggle<T extends string>(items: T[], value: T, setter: (next: T[]) => void) {
    setter(items.includes(value) ? items.filter((item) => item !== value) : [...items, value])
  }

  function save() {
    update.mutate({ data: { primarySport, focusAreas, favoriteModalities, trainingDaysPerWeek: Number(days), goalDescription: goal || null } }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetTrainingProfileQueryKey() })
        toast({ title: "Training profile saved", description: "Your recommendations will reflect these preferences." })
      },
      onError: () => toast({ title: "Could not save profile", description: "Try again in a moment.", variant: "destructive" }),
    })
  }

  if (isLoading) return <div className="max-w-3xl space-y-5"><Skeleton className="h-16 w-64" /><Skeleton className="h-72" /><Skeleton className="h-48" /></div>
  if (isError) return <Card><CardContent className="p-8 text-center space-y-3"><p className="font-semibold">Profile preferences couldn't load.</p><Button onClick={() => refetch()}>Try again</Button></CardContent></Card>

  return <div className="mx-auto max-w-3xl space-y-7 animate-in fade-in duration-300">
    <div className="flex items-center gap-4">
      <Link href="/" data-testid="link-profile-back" className="rounded-full border border-border p-2 text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /></Link>
      <div className="size-11 rounded-2xl bg-primary/15 text-primary grid place-items-center"><UserRound className="size-5" /></div>
      <div><p className="text-xs uppercase tracking-[0.22em] text-primary font-bold">Athlete settings</p><h1 className="text-3xl font-bold tracking-tight">Your training profile</h1></div>
    </div>
    <p className="text-muted-foreground -mt-3">A few useful details help shape plans around the way you train.</p>
    <Card className="border-border/70">
      <CardHeader><CardTitle className="flex items-center gap-2"><Activity className="size-4 text-primary" /> Primary sport</CardTitle></CardHeader>
      <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(["running", "strength", "hybrid", "general"] as const).map((sport) => <button key={sport} type="button" data-testid={`select-sport-${sport}`} onClick={() => setPrimarySport(sport)} className={`rounded-xl border px-3 py-4 text-sm font-semibold capitalize transition-colors ${primarySport === sport ? "border-primary/60 bg-primary/10 text-primary" : "border-border/60 bg-background/40 text-muted-foreground hover:text-foreground"}`}>{sport}</button>)}
      </CardContent>
    </Card>
    <Card className="border-border/70">
      <CardHeader><CardTitle className="flex items-center gap-2"><Dumbbell className="size-4 text-accent" /> Focus areas</CardTitle></CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {focusOptions.map((focus) => { const active = focusAreas.includes(focus); return <button key={focus} type="button" data-testid={`toggle-focus-${focus.toLowerCase()}`} onClick={() => toggle(focusAreas, focus, setFocusAreas)} className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm transition ${active ? "border-primary/50 bg-primary/10 text-primary" : "border-border/60 text-muted-foreground hover:border-primary/40"}`}>{active && <Check className="size-3.5" />}{focus}</button> })}
      </CardContent>
    </Card>
    <Card className="border-border/70">
      <CardHeader><CardTitle className="flex items-center gap-2"><Heart className="size-4 text-rose-400" /> Favorite modalities</CardTitle></CardHeader>
      <CardContent className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {modalities.map(({ value, label }) => <button key={value} type="button" data-testid={`toggle-modality-${value}`} onClick={() => toggle(favoriteModalities, value, setFavoriteModalities)} className={`flex items-center justify-between rounded-xl border px-3 py-3 text-sm transition ${favoriteModalities.includes(value) ? "border-primary/50 bg-primary/10 text-foreground" : "border-border/60 text-muted-foreground hover:text-foreground"}`}><span>{label}</span>{favoriteModalities.includes(value) && <Check className="size-4 text-primary" />}</button>)}
      </CardContent>
    </Card>
    <Card className="border-border/70">
      <CardHeader><CardTitle>Training rhythm & goal</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        <label className="block space-y-2 text-sm font-medium">Training days per week <span className="text-muted-foreground">(1–7)</span><Input data-testid="input-training-days" type="number" min="1" max="7" value={days} onChange={(e) => setDays(e.target.value)} className="max-w-32 font-mono" /></label>
        <label className="block space-y-2 text-sm font-medium">What are you working toward?<Textarea data-testid="input-goal-description" value={goal} onChange={(e) => setGoal(e.target.value)} rows={4} maxLength={500} placeholder="A first half marathon, stronger lifts, feeling good year-round…" className="resize-none" /></label>
        <div className="flex justify-end border-t border-border/50 pt-4"><Button data-testid="button-save-profile" onClick={save} disabled={update.isPending || Number(days) < 1 || Number(days) > 7} className="gap-2 font-bold">{update.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}Save preferences</Button></div>
      </CardContent>
    </Card>
    <section aria-label="Connected services" data-testid="profile-connected-services" className="space-y-2">
      <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Connected services</p>
      <StravaCard />
    </section>
  </div>
}
