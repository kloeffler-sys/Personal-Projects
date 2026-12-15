import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { CalendarClock, ChartColumn, CloudDownload, LoaderCircle, Smartphone } from "lucide-react"
import {
  getGetTrainingProfileQueryKey, useGetTrainingProfile, useUpdateNotificationPreferences,
  type NotificationPreferences,
} from "@workspace/api-client-react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { useToast } from "@/hooks/use-toast"

const options = [
  { id: "workoutReminders", label: "Workout reminders", description: "Before a scheduled training session.", icon: CalendarClock },
  { id: "activityImports", label: "Activity imports", description: "When a connected app adds a new activity.", icon: CloudDownload },
  { id: "weeklySummary", label: "Weekly summary", description: "A recap of your training and progress each week.", icon: ChartColumn },
] as const

export function NotificationSettings() {
  const { toast } = useToast()
  const client = useQueryClient()
  const key = getGetTrainingProfileQueryKey()
  const profile = useGetTrainingProfile({ query: { queryKey: key, staleTime: 60_000 } })
  const [draft, setDraft] = useState<NotificationPreferences | null>(null)
  const saved = profile.data?.notificationPreferences
  const selected = draft ?? saved
  const changed = options.some(({ id }) => saved?.[id] !== selected?.[id])
  const mutation = useUpdateNotificationPreferences({
    mutation: {
      onSuccess(updated) {
        client.setQueryData(key, updated)
        setDraft(null)
        toast({ title: "Notification preferences saved", duration: 2500 })
      },
    },
  })

  return <section className="space-y-4" aria-labelledby="mobile-alerts">
    <h2 id="mobile-alerts" className="text-xl font-bold tracking-tight">Mobile notifications</h2>
    <div className="flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/[.05] p-3.5 text-sm">
      <Smartphone className="mt-0.5 size-5 shrink-0 text-primary" />
      <p>Save your preferences for the future mobile app. No notifications are sent yet.</p>
    </div>
    {profile.isLoading ? <p role="status" className="text-sm">Loading preferences…</p> :
      !selected || profile.isError ? <div role="alert" className="space-y-3 text-sm">
        <p>Couldn’t load notification preferences.</p>
        <Button variant="outline" onClick={() => profile.refetch()}>Try again</Button>
      </div> : <>
        <div className="divide-y">
          {options.map(({ id, label, description, icon: Icon }) => (
            <div key={id} className="flex items-center gap-3 py-4 sm:gap-4">
              <Icon className="hidden size-5 shrink-0 text-muted-foreground sm:block" />
              <div className="flex-1">
                <label htmlFor={id} className="cursor-pointer font-semibold">{label}</label>
                <p id={`${id}-help`} className="mt-0.5 text-sm text-muted-foreground">{description}</p>
              </div>
              <Switch id={id} aria-describedby={`${id}-help`} checked={selected[id]} disabled={mutation.isPending}
                onCheckedChange={checked => {
                  if (mutation.isError) mutation.reset()
                  setDraft({ ...selected, [id]: checked })
                }} />
            </div>
          ))}
        </div>
        {mutation.isError && <p role="alert" className="text-sm text-amber-800 dark:text-amber-300">Couldn’t save your preferences. Try again.</p>}
        <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
          {changed && <Button variant="outline" disabled={mutation.isPending} onClick={() => {
            mutation.reset()
            setDraft(null)
          }}>Discard changes</Button>}
          <Button className="gap-2" disabled={!changed || mutation.isPending} onClick={() => mutation.mutate({ data: selected })}>
            {mutation.isPending && <LoaderCircle className="size-4 animate-spin" />}Save preferences
          </Button>
        </div>
      </>}
  </section>
}
