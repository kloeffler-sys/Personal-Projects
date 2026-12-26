import { Link } from "wouter"
import { ChevronRight } from "lucide-react"
import { useQueryClient } from "@tanstack/react-query"
import {
  getGetTrainingProfileQueryKey, useGetTrainingProfile, useUpdateCalendarSettings, type TrainingProfile,
} from "@workspace/api-client-react"
import { invalidateTraining } from "@/lib/invalidate-training"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

const days = [
  { value: 1, label: "Monday" },
  { value: 0, label: "Sunday" },
  { value: 6, label: "Saturday" },
] as const

export function CalendarSettings() {
  const client = useQueryClient()
  const key = getGetTrainingProfileQueryKey()
  const profile = useGetTrainingProfile({ query: { queryKey: key, staleTime: 60_000 } })
  const save = useUpdateCalendarSettings({
    mutation: {
      networkMode: "always",
      async onSuccess(updated) {
        await client.cancelQueries({ queryKey: key })
        client.setQueryData<TrainingProfile>(key, current =>
          current?.id === updated.id ? { ...current, weekStartsOn: updated.weekStartsOn, updatedAt: updated.updatedAt } : current)
        invalidateTraining(client)
      },
    },
  })
  // Preview the pending tap without changing the saved choice. A failed
  // request automatically restores the last confirmed value.
  const selected = save.isPending ? save.variables.data.weekStartsOn : profile.data?.weekStartsOn

  return <section className="space-y-5" aria-labelledby="calendar-settings">
    <h2 id="calendar-settings" className="text-xl font-bold tracking-tight">Calendar</h2>
    {profile.isLoading ? <p role="status" className="text-sm">Loading settings…</p> :
      !profile.data || profile.isError ? <div role="alert" className="space-y-3 text-sm">
        <p>Couldn’t load your calendar settings.</p>
        <Button variant="outline" className="min-h-11" onClick={() => profile.refetch()}>Try again</Button>
      </div> :
      <fieldset aria-describedby="week-start-help" className="space-y-3">
        <legend className="font-semibold">Start week on</legend>
        <div className="grid max-w-lg grid-cols-3 gap-2">
          {days.map(({ label, value }) => <label key={value}
            className={cn("flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border px-1 text-xs font-semibold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary sm:text-sm max-[370px]:flex-col max-[370px]:gap-1 max-[370px]:py-2",
              selected === value ? "border-primary bg-primary/10 text-action-selected" : "hover:bg-muted")}>
            <input type="radio" name="weekStartsOn" className="size-4 accent-primary" value={value}
              checked={selected === value} aria-disabled={save.isPending}
              onChange={() => { if (!save.isPending) save.mutate({ data: { weekStartsOn: value } }) }} />
            {label}
          </label>)}
        </div>
        <p id="week-start-help" className="text-sm text-muted-foreground">
          Applies to Calendar, plan scheduling, weekly targets and Progress. Workout dates stay the same.
        </p>
        {save.isError && <p role="alert" className="text-sm text-destructive">
          Couldn’t save that change. Your week still starts on {days.find(day => day.value === selected)?.label}. Try again.
        </p>}
        <span role="status" className="sr-only">{save.isPending ? "Saving…" : save.isSuccess ? "Calendar setting saved." : ""}</span>
      </fieldset>}
    <div className="border-t pt-2">
      <Link href="/settings/connected-apps#google-calendar"
        className="flex min-h-11 items-center justify-between gap-2 text-sm font-semibold text-action-selected hover:underline">
        Send planned workouts to Google Calendar <ChevronRight aria-hidden className="size-4 shrink-0" />
      </Link>
    </div>
  </section>
}
