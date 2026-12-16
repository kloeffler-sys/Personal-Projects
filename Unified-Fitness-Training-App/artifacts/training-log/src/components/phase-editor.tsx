import { useState } from "react"
import { defaultMetric, volumeTargetsSchema } from "@workspace/planning"
import { AddTargetSport, VolumeFields } from "@/components/volume-fields"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { enteredTargets, setTarget, type TargetDraft } from "@/lib/volume-draft"
import type { PlanPhase } from "@/lib/plans"

export function PhaseEditor({ phase, save, cancel }: {
  phase: PlanPhase; save: (patch: Partial<PlanPhase>) => Promise<boolean>; cancel: () => void
}) {
  const [notes, setNotes] = useState(phase.notes ?? "")
  const [rows, setRows] = useState<TargetDraft[]>(phase.volumeTargets)
  const [speed, setSpeed] = useState(phase.weeklySpeedSessions)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function update() {
    const volumeTargets = enteredTargets(rows)
    if (!volumeTargetsSchema.safeParse(volumeTargets).success) return setError("Check the highlighted weekly targets.")
    if (speed != null && (!Number.isInteger(speed) || speed < 0 || speed > 100)) {
      return setError("Use a whole number from 0 to 100 for speed sessions.")
    }
    setBusy(true)
    const saved = await save({ volumeTargets, weeklySpeedSessions: speed, notes: notes.trim() || null })
    if (!saved) {
      setBusy(false)
      setError("Couldn’t update this phase. Check your connection and try again.")
    }
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-3 border-t border-border/50 pt-3">
    <VolumeFields rows={rows} onChange={row => setRows(rows.map(t => t.sport === row.sport ? row : t))}
      speed={speed} onSpeed={setSpeed} />
    <div className="flex flex-wrap items-center gap-2">
      <AddTargetSport selected={rows.map(t => t.sport)}
        onAdd={sport => setRows(setTarget(rows, { sport, metric: defaultMetric(sport), value: null }))} />
      <p className="text-xs text-muted-foreground">Clear a value to remove its target.</p>
    </div>
    <Textarea value={notes} onChange={e => setNotes(e.target.value)} aria-label="Phase notes" placeholder="Phase notes…" rows={2} />
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex justify-end gap-2">
      <Button variant="ghost" size="sm" onClick={cancel}>Cancel</Button>
      <Button size="sm" onClick={update}>{busy ? "Saving…" : "Save"}</Button>
    </div>
  </fieldset>
}
