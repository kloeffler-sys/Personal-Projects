import type { QueryClient } from "@tanstack/react-query"
import { getGetTrainingProfileQueryKey, updateTrainingProfile, type TrainingProfile } from "@workspace/api-client-react"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export async function saveDisplayName(client: QueryClient, profile: TrainingProfile, displayName: string) {
  if (profile.displayName?.trim() && !profile.displayName.includes("@")) return
  const { primarySport, focusAreas, favoriteModalities, trainingDaysPerWeek, goalDescription } = profile
  const updated = await updateTrainingProfile({
    displayName: displayName.trim(), primarySport, focusAreas, favoriteModalities, trainingDaysPerWeek, goalDescription,
  })
  client.setQueryData(getGetTrainingProfileQueryKey(), updated)
}

export function DisplayName({ value, onChange, hint, disabled }: {
  value: string; onChange: (value: string) => void; hint: string; disabled?: boolean
}) {
  return <label className="block space-y-1.5 text-sm font-medium">
    Display name
    <Input autoComplete="nickname" required aria-label="Display name" className="h-11 text-base" maxLength={60}
      value={value} onChange={e => onChange(e.target.value)} disabled={disabled} />
    <span className="block text-xs font-normal text-muted-foreground">{value.includes("@") ? "Use a name without @ to keep your email private." : hint}</span>
  </label>
}

export function SharingChoice({ creatorName, value, onChange, disabled }: {
  creatorName: string; value: boolean | null; onChange: (next: boolean) => void; disabled?: boolean
}) {
  return <fieldset className="grid min-w-0 gap-2" disabled={disabled}>
    <legend className="mb-2 text-sm font-semibold">Progress sharing</legend>
    {[true,false].map(share => <label key={String(share)} className={cn(
      "flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-sm [overflow-wrap:anywhere]",
      value === share ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50")}>
      <input type="radio" name="shareProgress" value={String(share)} checked={value === share} required
        className="mt-0.5 size-4 shrink-0 accent-primary" onChange={() => onChange(share)} />
      <span>
        <span className="block font-semibold">{share ? "Share my progress" : "Keep it private"}</span>
        <span className="mt-1 block text-muted-foreground">{creatorName} {share
          ? "can see whether you did, skipped or haven't logged each session in this plan. Not your times, distances, notes or other workouts."
          : "will only see that you joined."}</span>
      </span>
    </label>)}
  </fieldset>
}
