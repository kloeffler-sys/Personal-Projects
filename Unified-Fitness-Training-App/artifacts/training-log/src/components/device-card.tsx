import { useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, ArrowUpRight, FileUp, Loader2 } from "lucide-react"
import {
  createLiftSession, createRun, createTrainingActivity, listLiftSessions, listRuns, listTrainingActivities,
} from "@workspace/api-client-react"
import { DeviceSync } from "@/components/device-sync"
import { ActivityTypePicker } from "@/components/activity-type-picker"
import { SportsFields } from "@/components/sports-fields"
import { activityLabel, detailOptions, formatActivityDistance } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import {
  deviceNames, readDeviceFile, validSession,
  type DeviceProvider, type DeviceSession, type DeviceSport,
} from "@/lib/device-import"
import { canImport, logEntry, possibleMatch, reviewSessions, storedMiles, type ReviewRow } from "@/lib/device-review"
import { invalidateTraining } from "@/lib/invalidate-training"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { sportNames, types } from "@/workout/model"

const guides = {
  garmin: {
    url: "https://support.garmin.com/en-US/?faq=W1TvTPW8JZ6LfJSfK512Q8",
    instructions: "Open an activity on the Garmin Connect website. Use the gear menu to export the original file, TCX or GPX. Unzip archives first.",
  },
  coros: {
    url: "https://support.coros.com/hc/en-us/articles/360043975752-Exporting-Workout-Data-and-Uploading-to-3rd-Party-Apps",
    instructions: "Open a workout in the COROS app. Tap the menu in the top right, choose Export Data and save a FIT or GPX file.",
  },
}

async function getHistory() {
  // An edited workout can be moved to any date. Compare the persistent ID and
  // original start marker across the whole log, even for a one-day import.
  const [runs, lifts, activities] = await Promise.all([listRuns(), listLiftSessions(), listTrainingActivities()])
  return [
    ...runs.map(run => ({ ...run, sport: "run" })),
    ...lifts.map(lift => ({ ...lift, sport: "strength" })),
    ...activities.map(activity => ({ ...activity, sport: activity.activityType,
      durationSeconds: activity.durationSeconds ?? activity.durationMinutes * 60 })),
  ]
}

type Review = { rows: ReviewRow[]; history: Awaited<ReturnType<typeof getHistory>>; errors: string[] }

export function DeviceCard({ provider }: { provider: DeviceProvider }) {
  const input = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [review, setReview] = useState<Review | null>(null)
  const [problem, setProblem] = useState("")
  const client = useQueryClient()
  const { toast } = useToast()
  const label = deviceNames[provider]
  const selected = review?.rows.filter(row => row.selected && canImport(row)) ?? []

  async function preview(sessions: DeviceSession[], errors: string[] = []) {
    setReading(true)
    setProblem("")
    try {
      const valid = sessions.filter(validSession)
      if (valid.length < sessions.length) errors.push("Skipped activities with an invalid date, duration or distance.")
      if (!valid.length && !errors.length) errors.push("No activities to review.")
      const history = valid.length ? await getHistory() : []
      const rows = await reviewSessions(provider, valid, history)
      setReview({ rows, history, errors })
    } catch {
      setProblem("Couldn’t check existing workouts. Check your connection and try again.")
    } finally {
      setReading(false)
    }
  }

  async function readFiles(files: File[]) {
    if (!files.length) return
    if (files.length > 25) {
      setProblem("Choose up to 25 files at a time.")
      return
    }
    setReading(true)
    setProblem("")
    const sessions: DeviceSession[] = []
    const errors: string[] = []
    for (const file of files) {
      try {
        const records = await readDeviceFile(file)
        for (const record of records) sessions.push(record)
      } catch (error) {
        errors.push(file.name + " — " + (error instanceof Error ? error.message : "Couldn’t read this file."))
      }
    }
    await preview(sessions, errors)
  }

  function update(index: number, changes: Partial<ReviewRow>) {
    if (!review) return
    const rows = review.rows.slice()
    const row = { ...rows[index], ...changes }
    if (row.sport !== rows[index].sport || row.sportType !== rows[index].sportType ||
      storedMiles(row) !== storedMiles(rows[index])) {
      row.selected = canImport(row) && !possibleMatch(row, review.history)
    }
    rows[index] = row
    setReview({ ...review, rows })
  }

  async function save() {
    if (!review || !selected.length || saving) return
    setSaving(true)
    const saved = new Set<ReviewRow>()
    for (const row of selected) {
      try {
        const entry = logEntry(provider, row)
        if (entry.kind === "run") await createRun(entry.body)
        else if (entry.kind === "strength") await createLiftSession(entry.body)
        else await createTrainingActivity(entry.body)
        saved.add(row)
      } catch {
        // A retry uses the same ID even if the server saved before a connection failed.
        break
      }
    }
    if (saved.size) invalidateTraining(client)
    if (saved.size === selected.length) {
      setReview(null)
      toast({ title: label + " import complete", description: saved.size + (saved.size === 1 ? " activity" : " activities") + " saved to your log." })
    } else {
      setReview({
        ...review, rows: review.rows.map(row => saved.has(row) ? { ...row, selected: false, saved: true } : row),
        errors: [saved.size + " saved. Couldn’t finish the import. Retry the remaining activities."],
      })
    }
    setSaving(false)
  }

  return <Card className="min-w-0 rounded-2xl border-border/80">
    <CardHeader className="flex-row items-center gap-3 space-y-0 p-4 pb-3 sm:p-5 sm:pb-3">
      <div aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-xl font-extrabold text-foreground">{label[0]}</div>
      <CardTitle className="text-lg">{provider === "garmin" ? "Garmin Connect" : label}</CardTitle>
    </CardHeader>
    <CardContent className="space-y-4 px-4 pb-4 text-sm sm:px-5 sm:pb-5">
      <DeviceSync provider={provider} onPreview={preview} />
      <div className="space-y-3 border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">Import activity files</p>
            <p className="text-xs leading-relaxed text-muted-foreground">FIT, TCX or GPX · Up to 25 files, 16 MB each</p>
          </div>
          <input type="file" hidden multiple ref={input} accept=".fit,.tcx,.gpx"
            id={provider + "-files"} aria-label={label + " activity files"} disabled={reading || saving}
            onChange={event => {
              const files = Array.from(event.currentTarget.files ?? [])
              event.currentTarget.value = ""
              void readFiles(files)
            }} />
          <Button type="button" variant="outline" className="w-full gap-2 rounded-lg sm:w-auto"
            disabled={reading || saving} onClick={() => input.current?.click()}>
            {reading ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" />}
            {reading ? "Checking activities…" : "Choose " + label + " files"}
          </Button>
        </div>
        <details className="text-xs leading-relaxed">
          <summary className="cursor-pointer font-semibold">How to export from {label}</summary>
          <p className="mt-1 text-muted-foreground">{guides[provider].instructions} Files are read on this device. Only the summaries you select go into your log. GPX uses elapsed time and estimates distance from GPS points.</p>
          <a className="mt-1 inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2"
            href={guides[provider].url} target="_blank" rel="noopener noreferrer">
            {label} export guide <ArrowUpRight aria-hidden className="size-3" />
          </a>
        </details>
        {problem && <p role="alert" className="text-destructive">{problem}</p>}
      </div>
    </CardContent>
    <Dialog open={!!review} onOpenChange={open => { if (!open && !saving) setReview(null) }}>
      {review && <DialogContent className="w-[calc(100%-1.5rem)] max-w-xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-2xl p-4 sm:p-6">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Review {label} activities</DialogTitle>
          <DialogDescription>Only checked activities will be added to your log.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-3 overflow-y-auto">
          {review.errors.map((message, index) => <p key={index} role="alert" className="break-words rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{message}</p>)}
          {review.rows.map((row, index) => {
            const disabled = saving || !!row.duplicate || row.saved
            const miles = storedMiles(row)
            const needsDistance = row.sport === "run" && !miles
            const hasTypes = row.sport && detailOptions(row.sport).length > 0
            const title = row.name || (row.sport && (row.sportType || hasTypes) ? activityLabel(row.sport, row) : row.sportLabel)
            return <div key={index} className="space-y-2 rounded-xl border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex min-h-11 min-w-0 flex-1 basis-48 items-center gap-3">
                  <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={row.selected}
                    disabled={saving || !canImport(row)} onChange={event => update(index, { selected: event.target.checked })} />
                  <span className="min-w-0">
                    <span className="block break-words font-semibold">{title}</span>
                    <span className="text-xs text-muted-foreground">
                      {row.date} · {formatWorkoutDuration(row.durationSeconds)}
                      {miles ? " · " + formatActivityDistance(miles, row.sport ?? "", row.activityDetail, String(miles)) : ""}
                    </span>
                  </span>
                </label>
                <select value={row.sport ?? ""} aria-label={"Activity type for " + title} disabled={disabled}
                  className="h-11 min-w-0 rounded-lg border border-input bg-background px-2 text-sm text-foreground"
                  onChange={event => update(index, { sport: event.target.value as DeviceSport || null,
                    activityDetail: null, sportType: null, sportName: null, sportSession: null })}>
                  <option value="">Choose activity</option>
                  {types.filter(type => type !== "sauna").map(type => <option key={type} value={type}>{sportNames[type]}</option>)}
                </select>
              </div>
              {row.saved || row.duplicate ? <p className="text-xs text-muted-foreground">{row.saved ? "Saved" : row.duplicate}</p> :
                <>
                  {!row.sport && <p className="text-xs text-muted-foreground">Choose the correct activity to include this workout.</p>}
                  {row.sport && hasTypes && <fieldset disabled={saving} className="min-w-0" aria-label={"Type for " + title}>
                    <ActivityTypePicker sport={row.sport} value={row.activityDetail}
                      onChange={activityDetail => update(index, { activityDetail })} />
                  </fieldset>}
                  {row.sport === "sports" && <fieldset disabled={saving} className="min-w-0" aria-label={"Sport details for " + title}>
                    <SportsFields value={row} onChange={details => update(index, details)} />
                  </fieldset>}
                  {row.sport === "strength" && <p className="text-xs text-muted-foreground">Strength imports include duration only. Sets and weights stay blank.</p>}
                  {needsDistance && <p className="text-xs text-muted-foreground">A run needs a recorded distance that rounds to at least 0.01 mi.</p>}
                  {possibleMatch(row, review.history) && <p className="rounded-lg border p-2 text-xs text-foreground"><AlertTriangle aria-hidden className="mr-1.5 inline size-4" />A matching workout is already logged. Check this box only if it’s a separate activity.</p>}
                </>}
            </div>
          })}
        </div>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" disabled={saving} onClick={() => setReview(null)}>Close</Button>
          <Button type="button" disabled={!selected.length || saving} onClick={save}>
            {saving ? "Importing…" : "Import selected (" + selected.length + ")"}
          </Button>
        </DialogFooter>
      </DialogContent>}
    </Dialog>
  </Card>
}
