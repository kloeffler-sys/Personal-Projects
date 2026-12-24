import { useEffect, useRef, useState } from "react"
import { Link, useSearch } from "wouter"
import { Activity, ArrowLeft, Check, Compass, Dumbbell, Heart, LoaderCircle, Save } from "lucide-react"
import { trainingDate } from "@/lib/training"
import { invalidateTraining } from "@/lib/invalidate-training"
import { useGetHighestHeartRate, useGetTrainingProfile, useUpdateTrainingProfile, getGetTrainingProfileQueryKey } from "@workspace/api-client-react"
import type { TrainingProfile, TrainingProfileInput } from "@workspace/api-client-react"
import { useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { useTipPreferences } from "@/hooks/use-tip-preferences"
import { useToday } from "@/hooks/use-today"
import { useToast } from "@/hooks/use-toast"
import { ProfileIcon } from "@/components/dashboard-settings"
import { profileModality, sportNames, types } from "@/workout/model"

const focusOptions: TrainingProfileInput["focusAreas"] = ["Endurance", "Strength", "Speed", "Power", "Hypertrophy"]
const modalities = types.map(sport => ({ value: profileModality(sport), label: sportNames[sport] }))

export default function Profile() {
  const { data: profile, isLoading, isError, refetch } = useGetTrainingProfile()
  if (isLoading) return <div className="max-w-3xl space-y-5"><Skeleton className="h-16 w-64" /><Skeleton className="h-72" /><Skeleton className="h-48" /></div>
  if (isError || !profile) return <Card><CardContent className="p-8 text-center space-y-3"><p className="font-semibold text-destructive">Profile preferences couldn't load.</p><Button onClick={() => refetch()}>Try again</Button></CardContent></Card>

  return <ProfileForm profile={profile} />
}

function ProfileForm({ profile }: { profile: TrainingProfile }) {
  const update = useUpdateTrainingProfile()
  const today = useToday()
  const [tips, setTips] = useTipPreferences(profile.id, today)
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [displayName, setDisplayName] = useState(profile.displayName ?? "")
  const [primarySport, setPrimarySport] = useState(profile.primarySport)
  const [focusAreas, setFocusAreas] = useState(profile.focusAreas)
  const [favoriteModalities, setFavoriteModalities] = useState(profile.favoriteModalities)
  const [days, setDays] = useState(String(profile.trainingDaysPerWeek))
  const [goal, setGoal] = useState(profile.goalDescription ?? "")

  const [maximum, setMaximum] = useState(String(profile.maxHeartRate ?? ""))
  const invalid = !!maximum && (!/^\d+$/.test(maximum) || Number(maximum) < 120 || Number(maximum) > 230)
  const { data: highest } = useGetHighestHeartRate({ today })
  const field = useRef<HTMLInputElement>(null)
  const search = useSearch()
  useEffect(() => {
    if (new URLSearchParams(search).get("focus") === "heart-rate") {
      field.current?.focus()
      field.current?.scrollIntoView({ block: "center" })
    }
  }, [search])

  function toggle<T extends string>(items: T[], value: T, setter: (next: T[]) => void) {
    setter(items.includes(value) ? items.filter((item) => item !== value) : [...items, value])
  }

  function save() {
    update.mutate({ data: { maxHeartRate: maximum ? Number(maximum) : null, displayName: displayName.trim() || null, primarySport, focusAreas, favoriteModalities, trainingDaysPerWeek: Number(days), goalDescription: goal || null } }, {
      onSuccess: updated => {
        queryClient.setQueryData(getGetTrainingProfileQueryKey(), updated)
        if (updated.maxHeartRate !== profile.maxHeartRate) {
          invalidateTraining(queryClient)
          void queryClient.invalidateQueries({ queryKey: ["recording"] })
        }
        setDisplayName(updated.displayName ?? "")
        toast({ duration: 2500, title: "Training profile saved.", description: tips.enabled ? "Your training tips will use these preferences." : undefined })
      },
      onError: () => toast({ title: "Could not save profile", description: "Try again in a moment.", variant: "destructive" }),
    })
  }

  return <div className="mx-auto max-w-3xl space-y-7 animate-in fade-in duration-300">
    <div className="flex items-center gap-4">
      <Link href="/" aria-label="Back to dashboard" data-testid="link-profile-back" className="rounded-full border border-border p-2 text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /></Link>
      <div><p className="text-xs uppercase tracking-[0.22em] text-muted-foreground font-bold">Athlete settings</p><h1 className="text-3xl font-bold tracking-tight">Your training profile</h1></div>
    </div>
    <Card className="border-border/70">
      <CardContent className="flex items-center gap-4 p-4 sm:gap-5 sm:p-6">
        <ProfileIcon name={displayName} className="size-14 text-xl sm:size-16" />
        <div className="min-w-0 flex-1">
          <label className="space-y-2 text-sm font-semibold">Display name
            <Input autoComplete="nickname" maxLength={60} value={displayName} onChange={e => setDisplayName(e.target.value)}
              className="mt-2 h-11 bg-background/70 text-base" placeholder="Your name" />
          </label>
          <p className="mt-2 text-xs text-muted-foreground">Shown on your dashboard and profile button.</p>
        </div>
      </CardContent>
    </Card>
    <Card className="border-border/70">
      <CardHeader><CardTitle className="flex items-center gap-2"><Activity className="size-4 text-muted-foreground" /> Primary sport</CardTitle></CardHeader>
      <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(["running", "strength", "hybrid", "general"] as const).map((sport) => <button key={sport} type="button" data-testid={`select-sport-${sport}`} aria-pressed={primarySport === sport} onClick={() => setPrimarySport(sport)} className={`rounded-xl border px-3 py-4 text-sm font-semibold capitalize transition-colors ${primarySport === sport ? "border-primary/60 bg-primary/10 text-action-selected" : "border-border/60 bg-background/40 text-muted-foreground hover:text-foreground"}`}>{sport}</button>)}
      </CardContent>
    </Card>
    <Card className="border-border/70">
      <CardHeader><CardTitle className="flex items-center gap-2"><Dumbbell className="size-4 text-muted-foreground" /> Focus areas</CardTitle></CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {focusOptions.map((focus) => { const active = focusAreas.includes(focus); return <button key={focus} type="button" data-testid={`toggle-focus-${focus.toLowerCase()}`} aria-pressed={active} onClick={() => toggle(focusAreas, focus, setFocusAreas)} className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm transition ${active ? "border-primary/50 bg-primary/10 text-action-selected" : "border-border/60 text-muted-foreground hover:border-primary/40"}`}>{active && <Check className="size-3.5" />}{focus}</button> })}
      </CardContent>
    </Card>
    <Card className="border-border/70">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Heart className="size-4 text-muted-foreground" /> Favorite modalities</CardTitle>
        <p className="text-sm text-muted-foreground">Quick start shows up to seven favorites in the order below.</p>
      </CardHeader>
      <CardContent className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {modalities.map(({ value, label }) => <button key={value} type="button" data-testid={`toggle-modality-${value}`} aria-pressed={favoriteModalities.includes(value)} onClick={() => toggle(favoriteModalities, value, setFavoriteModalities)} className={`flex items-center justify-between rounded-xl border px-3 py-3 text-sm transition ${favoriteModalities.includes(value) ? "border-primary/50 bg-primary/10 text-action-selected" : "border-border/60 text-muted-foreground hover:text-foreground"}`}><span>{label}</span>{favoriteModalities.includes(value) && <Check className="size-4 text-primary" />}</button>)}
      </CardContent>
    </Card>
    <Card className="border-border/70">
      <CardHeader><CardTitle>Training rhythm & goal</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        <label className="block space-y-2 text-sm font-medium">Training days per week <span className="text-muted-foreground">(1–7)</span><Input data-testid="input-training-days" type="number" min="1" max="7" value={days} onChange={(e) => setDays(e.target.value)} className="max-w-32 font-mono tabular-nums" /></label>
        <label className="block space-y-2 text-sm font-medium">What are you working toward?<Textarea data-testid="input-goal-description" value={goal} onChange={(e) => setGoal(e.target.value)} rows={4} maxLength={500} placeholder="A first half marathon, stronger lifts, feeling good year-round…" className="resize-none" /></label>
        <div className="space-y-2">
          <label htmlFor="max-heart-rate" className="text-sm font-medium">Max heart rate <span className="text-muted-foreground">(optional)</span></label>
          <div className="flex items-center gap-2 text-sm">
            <Input id="max-heart-rate" ref={field} type="number" inputMode="numeric" className="h-11 max-w-32 font-mono text-base"
              min={120} max={230} step={1} value={maximum} placeholder="120–230" onChange={e => setMaximum(e.target.value)}
              aria-invalid={invalid} aria-describedby="max-help" />
            bpm
          </div>
          <p className="text-sm text-muted-foreground" id="max-help">Used to tell easy runs from tempo runs.</p>
          {invalid && <p role="alert" className="text-sm">Enter a whole number from 120 to 230.</p>}
          {highest?.bpm && highest.date && <p className="flex flex-wrap items-center gap-x-2 text-sm">
            Highest in your recordings: {highest.bpm}, on {trainingDate(highest.date).toLocaleDateString("en-US",{month:"short",day:"numeric"})}.
            {highest.bpm >= 120 && highest.bpm <= 230 && <button type="button" className="min-h-11 font-semibold text-action-selected hover:underline"
              onClick={() => setMaximum(String(highest.bpm))}>Use {highest.bpm}</button>}
          </p>}
        </div>
        <div className="flex justify-end border-t border-border/50 pt-4"><Button data-testid="button-save-profile" onClick={save} disabled={invalid || update.isPending || !Number.isInteger(Number(days)) || Number(days) < 1 || Number(days) > 7} className="gap-2 font-bold">{update.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}Save preferences</Button></div>
      </CardContent>
    </Card>
    <Card className="border-border/70">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2"><Compass className="size-4 text-muted-foreground" aria-hidden /> Training buddy</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1.5">
        <label htmlFor="show-training-tips" className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-sm font-medium">
          Show training tips
          <Switch id="show-training-tips" checked={tips.enabled} aria-describedby="training-tips-privacy"
            onCheckedChange={enabled => setTips({ ...tips, enabled })} />
        </label>
        <p id="training-tips-privacy" className="text-sm leading-relaxed text-muted-foreground">Tips use your workouts, schedule and profile. Nothing is sent to an AI service.</p>
      </CardContent>
    </Card>
  </div>
}
