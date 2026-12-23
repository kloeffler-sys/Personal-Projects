import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, Check, LoaderCircle, SlidersHorizontal, UserRound } from "lucide-react"
import { getGetTrainingProfileQueryKey, useGetTrainingProfile, useUpdateDashboardSettings } from "@workspace/api-client-react"
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import { chartLabels, dashboardCharts, defaultCharts, initials, statHint, type DashboardModality } from "@/lib/dashboard-settings"
import { SportIcon } from "@/workout/shared"

export function ProfileIcon({ name, className }: { name?: string | null; className?: string }) {
  const letters = initials(name)
  return <span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-full border bg-muted text-xs font-bold text-foreground", className)}>
    {letters || <UserRound className="size-4" />}
  </span>
}

export function DashboardSettings() {
  const [open, setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <button type="button" aria-label="Customize At a glance" title="Customize At a glance"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary">
        <SlidersHorizontal className="size-4" />Customize
      </button>
    </DialogTrigger>
    <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md gap-4 rounded-2xl bg-card p-4 sm:rounded-2xl sm:p-6">
      <div className="space-y-1 pr-6">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Dashboard settings</p>
        <DialogTitle className="text-2xl">At a glance</DialogTitle>
        <DialogDescription>Choose which activities appear in your summary and charts for the last seven days. Your training history stays the same.</DialogDescription>
      </div>
      <DashboardPreferences close={() => setOpen(false)} />
    </DialogContent>
  </Dialog>
}

// Both entry points read and update the same profile field. Only the selection in progress is local.
export function DashboardPreferences({ close }: { close?: () => void }) {
  const key = getGetTrainingProfileQueryKey()
  const profile = useGetTrainingProfile({ query: { queryKey: key, staleTime: 60_000 } })
  const client = useQueryClient()
  const { toast } = useToast()
  const [choices, setChoices] = useState<DashboardModality[] | null>(null)
  const saved = dashboardCharts(profile.data?.dashboardModalities)
  const selected = choices ?? saved
  const changed = saved.join() !== selected.join()
  const mutation = useUpdateDashboardSettings({
    mutation: {
      onSuccess(updated) {
        client.setQueryData(key, updated)
        setChoices(null)
        close?.()
        toast({ duration: 2500, title: "Dashboard updated", description: updated.dashboardModalities.map(value => chartLabels[value]).join(" · ") })
      },
    },
  })

  function change(next: DashboardModality[]) {
    if (mutation.isError) mutation.reset()
    setChoices(next)
  }

  if (profile.isError) return <div role="alert" className="space-y-3 text-sm">
    <p>Couldn’t load your dashboard settings.</p>
    <Button variant="outline" onClick={() => profile.refetch()}>Try again</Button>
  </div>
  if (profile.isLoading) return <p role="status">Loading settings…</p>

  return <div className="space-y-4">
    <fieldset disabled={mutation.isPending} className={cn("grid gap-1.5", !close && "gap-2 lg:grid-cols-2")}>
      <legend className="sr-only">Choose one or more activities</legend>
      {(Object.keys(chartLabels) as DashboardModality[]).map(value => {
        const active = selected.includes(value)
        return <button key={value} role="checkbox" aria-checked={active} aria-label={chartLabels[value]}
          onClick={() => change(active ? selected.filter(item => item !== value) : [...selected, value])}
          className={cn("flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-primary",
            !close && "lg:p-3", active ? "border-primary/55 bg-primary/[.07]" : "border-border hover:bg-muted/40")}>
          <SportIcon sport={value === "running" ? "run" : value} className="size-8 rounded-lg" />
          <span className="flex-1 text-sm font-semibold">{chartLabels[value]}</span>
          <span className="text-right text-xs text-muted-foreground">{statHint(value)}</span>
          <span className={cn("grid size-5 place-items-center rounded-md border", active ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground")}>
            {active && <Check className="size-4" />}
          </span>
        </button>
      })}
    </fieldset>
    <div className={cn("flex flex-wrap justify-between gap-x-3 text-xs", !close && "sm:text-sm")}>
      <button disabled={mutation.isPending} className="py-1 font-semibold text-primary hover:underline" onClick={() => change([...defaultCharts])}>Reset to defaults</button>
      {!!profile.data?.favoriteModalities.length && <button disabled={mutation.isPending} className="py-1 font-semibold text-primary hover:underline"
        onClick={() => change(dashboardCharts(profile.data?.favoriteModalities))}>Use profile favorites</button>}
    </div>
    {!selected.length && <p role="alert" className="rounded-lg border p-3 text-sm text-foreground"><AlertTriangle aria-hidden className="mr-1.5 inline size-4" />Choose at least one activity.</p>}
    {mutation.isError && <p role="alert" className="text-sm text-destructive">Couldn’t save your choices. Check your connection and try again.</p>}
    <div className={cn("flex flex-wrap justify-end gap-2 border-t pt-4", close && "sticky -bottom-4 bg-card py-3 sm:-bottom-6")}>
      {(close || changed) && <Button variant="outline" disabled={mutation.isPending}
        onClick={() => close ? close() : change(saved)}>{close ? "Cancel" : "Discard changes"}</Button>}
      <Button disabled={!selected.length || mutation.isPending || (!close && !changed)}
        onClick={() => mutation.mutate({ data: { dashboardModalities: selected } })} className="gap-2">
        {mutation.isPending && <LoaderCircle className="size-4 animate-spin" />}Save changes
      </Button>
    </div>
  </div>
}
