import { useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowUpRight, FileUp, Loader2 } from "lucide-react"
import {
  createLiftSession, createRun, createTrainingActivity, listLiftSessions, listRuns, listTrainingActivities,
} from "@workspace/api-client-react"
import { DeviceSync } from "@/components/device-sync"
import { DeviceReviewRow } from "@/components/device-review-row"
import { useDeviceSync } from "@/components/device-sync-provider"
import { importWatch } from "@/lib/device-api"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { saveRecording } from "@/lib/recording-api"
import { readDeviceFile, type FileSession } from "@/lib/device-import"
import {
  deviceNames, validSession, canImport, logEntry, possibleMatch, reviewSessions, storedMiles,
  type DeviceProvider, type DeviceSession, type ReviewRow,
} from "@workspace/devices"
import { invalidateTraining } from "@/lib/invalidate-training"
import { checkReached, type SavedEntry } from "@/lib/goal-notice"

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

type Review = { fromWatch: boolean; rows: ReviewRow[]; history: Awaited<ReturnType<typeof getHistory>>; errors: string[] }

export function DeviceCard({ provider }: { provider: DeviceProvider }) {
  const input = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [review, setReview] = useState<Review | null>(null)
  const [problem, setProblem] = useState("")
  const client = useQueryClient()
  const { toast } = useToast()
  const { refresh } = useDeviceSync()
  const label = deviceNames[provider]
  const selected = review?.rows.filter(row => row.selected && canImport(row)) ?? []

  async function preview(sessions: DeviceSession[], errors: string[] = [], fromWatch = false) {
    setReading(true)
    setProblem("")
    try {
      const valid = sessions.filter(validSession)
      if (valid.length < sessions.length) errors.push("Skipped activities with an invalid date, duration or distance.")
      if (!valid.length && !errors.length) errors.push("No activities to review.")
      const history = valid.length ? await getHistory() : []
      const rows = await reviewSessions(provider, valid, history)
      setReview({ rows, history, errors, fromWatch })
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
    let missing = 0
    const saved = new Set<ReviewRow>()
    const importedFiles: SavedEntry[] = []
    const skipped = new Set<ReviewRow>()
    for (const row of selected) {
      try {
        if (review.fromWatch) {
          if (await importWatch(provider, row)) saved.add(row)
          else skipped.add(row)
        } else {
          const entry = logEntry(provider, row)
          const workout = entry.kind === "run" ? await createRun({ ...entry.body, typeSource: "import" })
            : entry.kind === "strength" ? await createLiftSession(entry.body)
            : await createTrainingActivity(entry.body)
          const kind = entry.kind === "strength" ? "lift" : entry.kind
          importedFiles.push({ source: kind, sourceId: workout.id })
          saved.add(row)
          const { recording } = row as FileSession
          if (recording) {
            try { await saveRecording(kind, workout.id, recording) }
            catch { missing++ }
          }
        }
      } catch {
        // A retry uses the same ID even if the server saved before a connection failed.
        break
      }
    }
    if (review.fromWatch) await refresh()
    else if (importedFiles.length) {
      invalidateTraining(client)
      checkReached(client, ...importedFiles)
    }
    const warning = missing ? " Some graphs weren’t added. Open the saved workout to add its activity file." : ""
    if (saved.size + skipped.size === selected.length) {
      setReview(null)
      toast({
        title: label + " import complete",
        description: saved.size + (saved.size === 1 ? " activity" : " activities") + " saved to your log." +
          (skipped.size ? " " + skipped.size + " already handled or disconnected." : "") + warning,
      })
    } else {
      setReview({
        ...review, rows: review.rows.map(row => saved.has(row) ? { ...row, selected: false, saved: true }
          : skipped.has(row) ? { ...row, selected: false, duplicate: "Already handled or disconnected" } : row),
        errors: [saved.size + " saved. Couldn’t finish the import. Retry the remaining activities." + warning],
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
      <DeviceSync provider={provider} onPreview={sessions => preview(sessions, [], true)} />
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
          <Button type="button" variant="outline" className="h-11 w-full gap-2 rounded-lg sm:w-auto"
            disabled={reading || saving} onClick={() => input.current?.click()}>
            {reading ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" />}
            {reading ? "Checking activities…" : "Choose " + label + " files"}
          </Button>
        </div>
        <details className="text-xs leading-relaxed">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">How to export from {label}</summary>
          <p className="mt-1 text-muted-foreground">{guides[provider].instructions} Files are read on this device. Your stats and graphs are saved, but not your GPS route. GPX uses elapsed time and estimates distance from GPS points.</p>
          <a className="mt-1 inline-flex min-h-11 items-center gap-1 font-medium text-primary underline underline-offset-2"
            href={guides[provider].url} target="_blank" rel="noopener noreferrer">
            {label} export guide <ArrowUpRight aria-hidden className="size-3" />
          </a>
        </details>
        {problem && <p role="alert" className="text-destructive">{problem}</p>}
      </div>
    </CardContent>
    <Dialog open={!!review} onOpenChange={open => { if (!open && !saving) setReview(null) }}>
      {review && <DialogContent className="w-[calc(100%-1.5rem)] max-w-xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-2xl p-4 sm:p-6 [&>button.absolute]:min-h-11 [&>button.absolute]:min-w-11">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Review {label} activities</DialogTitle>
          <DialogDescription>Only checked activities will be added to your log.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-3 overflow-y-auto">
          {review.errors.map((message, index) => <p key={index} role="alert" className="break-words rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{message}</p>)}
          {review.rows.map((row, index) => <div key={index} className="rounded-xl border p-3">
            <DeviceReviewRow row={row} disabled={saving} onChange={changes => update(index, changes)}
              batch={{ item: row, possible: possibleMatch(row, review.history), select: selected => update(index, { selected }) }} />
          </div>)}
        </div>
        <DialogFooter className="gap-2 sm:space-x-0 [&>button]:h-11">
          <Button type="button" variant="outline" disabled={saving} onClick={() => setReview(null)}>Close</Button>
          <Button type="button" disabled={!selected.length || saving} onClick={save}>
            {saving ? "Importing…" : "Import selected (" + selected.length + ")"}
          </Button>
        </DialogFooter>
      </DialogContent>}
    </Dialog>
  </Card>
}
