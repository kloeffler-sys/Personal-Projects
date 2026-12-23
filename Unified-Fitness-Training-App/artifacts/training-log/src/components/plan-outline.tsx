import { quickFill } from "@workspace/planning"
import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { PlanPhase } from "@/lib/plans"
import { enteredTargets, setTarget, targetRows, targetSummary, type TargetDraft } from "@/lib/volume-draft"
import { sportNames, type Sport } from "@/workout/model"
import { AddTargetSport, QuickFill, VolumeFields } from "@/components/volume-fields"

export type Phase = Omit<PlanPhase, "id" | "planId" | "volumeTargets"> & { volumeTargets: TargetDraft[] }

export function newPhase(weekEnd: number, phaseName = "Base"): Phase {
  return { phaseName, weekStart: 1, weekEnd, weeklyMileageTarget: null, weeklyStrengthSessions: null,
    weeklySpeedSessions: null, notes: null, volumeTargets: [] }
}

export function alignPhases(phases: Phase[], total: number): Phase[] {
  return phases.map((phase, index) => ({
    ...phase,
    weekStart: index ? phases[index - 1]!.weekEnd + 1 : 1,
    weekEnd: index === phases.length - 1 ? total : phase.weekEnd,
  }))
}

const names = ["Base", "Build", "Peak", "Taper"]

export function PlanOutline({ phases, weeks, sports, onSports, onChange }: {
  phases: Phase[]; weeks: number; sports: Sport[]; onSports: (sports: Sport[]) => void; onChange: (phases: Phase[]) => void
}) {
  const summary = sports.flatMap(sport => {
    const values = phases.flatMap(phase => enteredTargets(phase.volumeTargets).filter(t => t.sport === sport))
    return values.length ? [sportNames[sport] + " " + targetSummary(values)] : []
  })
  function update(index: number, patch: Partial<Phase>) {
    onChange(alignPhases(phases.map((phase, i) => i === index ? { ...phase, ...patch } : phase), weeks))
  }
  function split(index: number) {
    const phase = phases[index]!
    const next = [...phases]
    next.splice(index, 1, { ...phase, weekEnd: Math.floor((phase.weekStart + phase.weekEnd) / 2) },
      newPhase(phase.weekEnd, names[index + 1] ?? "New phase"))
    onChange(alignPhases(next, weeks))
  }
  return <div className="space-y-4">
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Outline your {weeks}-week plan</h3>
        <AddTargetSport selected={sports} onAdd={sport => onSports([...sports, sport])} />
      </div>
      <p className="text-sm text-muted-foreground">Name each phase and choose its final week. You can estimate volume for the full plan now and schedule individual workouts later.</p>
      {phases.length === 1 && weeks >= 4 &&
        <Button size="sm" variant="outline" className="h-auto whitespace-normal py-2" onClick={() => {
          const next = names.map((name, i) => {
            const end = Math.round(weeks * (i + 1) / 4)
            return i === 0 ? { ...phases[0]!, weekEnd: end } : newPhase(end, name)
          })
          onChange(alignPhases(next, weeks))
        }}>Use four phases</Button>}
    </div>
    <div className="flex gap-1" aria-hidden>
      {phases.map((phase, i) => <span key={i} className="h-2 rounded-full bg-primary"
        style={{ flex: Math.max(1, phase.weekEnd - phase.weekStart + 1), opacity: 1 - (i % 4) * 0.18 }} />)}
    </div>
    <p aria-live="polite" className="break-words text-sm font-medium tabular-nums text-foreground">
      {summary.length ? summary.join(" · ") : <span className="text-muted-foreground">Weekly targets are optional. Add a value to see a target line in Progress.</span>}
    </p>
    {sports.length > 0 && <div className="space-y-3 rounded-xl border bg-muted/20 p-3 sm:p-4">
      <div>
        <h4 className="font-semibold">Quick fill</h4>
        <p className="text-xs leading-relaxed text-muted-foreground">{phases.length === 1
          ? "One phase uses the starting value. Add phases to build toward a peak."
          : "Build from start to peak. Taper uses 60% of peak. Adjust any phase below."}</p>
      </div>
      <div className="space-y-3">
        {sports.map(sport => <QuickFill key={sport} sport={sport} single={phases.length === 1}
          initial={phases.flatMap(p => p.volumeTargets).find(t => t.sport === sport)?.metric}
          apply={(start, peak, metric) => {
            const values = quickFill(phases.map(p => p.phaseName), start, peak)
            onChange(phases.map((p, i) => ({ ...p, volumeTargets: setTarget(p.volumeTargets, { sport, metric, value: values[i]! }) })))
          }} />)}
      </div>
    </div>}
    {phases.map((phase, index) => (
      <fieldset key={index} className="min-w-0 space-y-3 rounded-xl border bg-background/50 p-4">
        <legend className="px-1 text-xs font-semibold text-foreground">
          {phase.weekStart === phase.weekEnd ? "Week " + phase.weekStart : "Weeks " + phase.weekStart + "–" + phase.weekEnd}
        </legend>
        <div className="flex items-end gap-2">
          <label className="min-w-0 flex-1 space-y-1 text-sm">Phase name
            <Input value={phase.phaseName} maxLength={100} onChange={e => update(index, { phaseName: e.target.value })} />
          </label>
          <label className="w-20 space-y-1 text-sm">End week
            <Input type="number" min={phase.weekStart} max={(phases[index + 1]?.weekEnd ?? weeks + 1) - 1}
              readOnly={index === phases.length - 1} className="read-only:bg-muted/50"
              value={phase.weekEnd || ""} onChange={e => update(index, { weekEnd: Number(e.target.value) })} />
          </label>
          {phases.length > 1 && <Button variant="ghost" size="icon" aria-label={"Remove phase " + (index + 1)}
            onClick={() => onChange(alignPhases(phases.filter((_, i) => i !== index), weeks))}><Trash2 className="size-4" /></Button>}
        </div>
        <VolumeFields rows={targetRows(sports, phase.volumeTargets)}
          onChange={row => update(index, { volumeTargets: setTarget(phase.volumeTargets, row) })}
          speed={phase.weeklySpeedSessions} onSpeed={weeklySpeedSessions => update(index, { weeklySpeedSessions })} />
        <Textarea aria-label={"Phase " + (index + 1) + " notes"} placeholder="Phase goals, approximate volume or key sessions…" rows={2}
          value={phase.notes ?? ""} onChange={e => update(index, { notes: e.target.value || null })} />
        {phase.weekEnd > phase.weekStart && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => split(index)}>
          <Plus className="size-4" />Add phase
        </Button>}
      </fieldset>
    ))}
  </div>
}
