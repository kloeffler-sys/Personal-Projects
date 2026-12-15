import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Check, LoaderCircle, Settings, SlidersHorizontal, UserRound } from "lucide-react"
import { getGetTrainingProfileQueryKey, useGetTrainingProfile, useUpdateDashboardSettings } from "@workspace/api-client-react"
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import { chartLabels, dashboardCharts, defaultCharts, initials, type DashboardModality } from "@/lib/dashboard-settings"
import { SportIcon } from "@/workout/shared"

export function ProfileIcon({ name, className }: { name?: string | null; className?: string }) {
  const letters = initials(name)
  return <span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-full border border-primary/30 bg-primary/15 text-xs font-bold text-blue-300", className)}>
    {letters || <UserRound className="size-4" />}
  </span>
}

export function DashboardSettings({ location }: { location: "sidebar" | "header" | "chart" }) {
  const profile = useGetTrainingProfile({ query: { queryKey: getGetTrainingProfileQueryKey(), staleTime: 60_000 } })
  const mutation = useUpdateDashboardSettings()
  const client = useQueryClient()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [choices, setDraft] = useState<DashboardModality[] | null>(null)
  const draft = choices ?? dashboardCharts(profile.data?.dashboardModalities)
  const inChart = location === "chart"
  const inSidebar = location === "sidebar"

  function toggle(value: DashboardModality) {
    setDraft(draft.includes(value) ? draft.filter(v => v !== value) : [...draft, value])
  }

  function save() {
    if (!draft.length || mutation.isPending) return
    mutation.mutate({ data: { dashboardModalities: draft } }, {
      onSuccess(updated) {
        client.setQueryData(getGetTrainingProfileQueryKey(), updated)
        setOpen(false)
        toast({ duration: 2500, title: "Dashboard updated", description: draft.map(value => chartLabels[value]).join(" · ") })
      },
    })
  }

  return <Dialog open={open} onOpenChange={next => {
    if (mutation.isPending) return
    if (next) {
      mutation.reset()
      setDraft(null)
    }
    setOpen(next)
  }}>
    <DialogTrigger asChild>
      <button type="button" aria-label={inChart ? "Customize At a glance" : "Settings"}
        title={inChart ? "Customize At a glance" : "Settings"}
        className={cn("inline-flex items-center rounded-lg font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary",
          inSidebar ? "w-full gap-3 px-2 py-2" : inChart ? "min-h-9 gap-1.5 border border-border bg-card px-3 text-xs" : "size-10 justify-center border border-border/70 bg-card")}>
        {inChart ? <SlidersHorizontal className="size-4" /> : <Settings className="size-5 shrink-0" />}
        {inSidebar && <span className="hidden md:block">Settings</span>}
        {inChart && "Customize"}
      </button>
    </DialogTrigger>
    <DialogContent className="w-[calc(100%-2rem)] max-w-md gap-4 rounded-2xl bg-card p-4 sm:rounded-2xl sm:p-6">
      <div className="space-y-1 pr-6">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary">Dashboard settings</p>
        <DialogTitle className="text-2xl">At a glance</DialogTitle>
        <DialogDescription>Choose which activities appear in your summary and weekly charts. Your training history stays the same.</DialogDescription>
      </div>
      {profile.isError ? <div role="alert" className="space-y-3 text-sm">
        <p>Couldn’t load your dashboard settings.</p>
        <Button variant="outline" onClick={() => profile.refetch()}>Try again</Button>
      </div> : profile.isLoading ? <p role="status">Loading settings…</p> : <>
        <fieldset disabled={mutation.isPending} className="grid gap-1.5">
          <legend className="sr-only">Choose one or more activities</legend>
          {(Object.keys(chartLabels) as DashboardModality[]).map(key => {
            const selected = draft.includes(key)
            return <button key={key} role="checkbox" aria-checked={selected} aria-label={chartLabels[key]} onClick={() => toggle(key)}
              className={cn("flex min-h-12 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-primary",
                selected ? "border-primary/55 bg-primary/[.07]" : "border-border/70 hover:bg-muted/40")}>
              <SportIcon sport={key === "running" ? "run" : key} className="size-8 rounded-lg" />
              <span className="flex-1 text-sm font-semibold">{chartLabels[key]}</span>
              <span className="text-xs text-muted-foreground">{key === "running" ? "Miles" : key === "strength" ? "Volume" : "Time"}</span>
              <span className={cn("grid size-5 place-items-center rounded-md border", selected ? "border-primary bg-primary text-white" : "border-slate-500")}>
                {selected && <Check className="size-4" />}
              </span>
            </button>
          })}
        </fieldset>
        <div className="flex flex-wrap justify-between gap-2 text-xs">
          <button disabled={mutation.isPending} className="py-1 font-semibold text-blue-400 hover:underline" onClick={() => setDraft([...defaultCharts])}>Reset to defaults</button>
          {!!profile.data?.favoriteModalities.length && <button disabled={mutation.isPending} className="py-1 font-semibold text-blue-400 hover:underline"
            onClick={() => setDraft(dashboardCharts(profile.data?.favoriteModalities))}>Use profile favorites</button>}
        </div>
        {!draft.length && <p role="alert" className="text-sm text-amber-300">Choose at least one activity.</p>}
        {mutation.isError && <p role="alert" className="text-sm text-amber-300">Couldn’t save your choices. Check your connection and try again.</p>}
        <div className="flex justify-end gap-2 border-t pt-4">
          <Button variant="outline" disabled={mutation.isPending} onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={!draft.length || mutation.isPending} onClick={save} className="gap-2">
            {mutation.isPending && <LoaderCircle className="size-4 animate-spin" />}Save changes
          </Button>
        </div>
      </>}
    </DialogContent>
  </Dialog>
}
