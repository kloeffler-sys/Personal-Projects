import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { PlanPhase } from "@/lib/plans"

export type Phase = Omit<PlanPhase, "id" | "planId">

export function newPhase(weekEnd: number, phaseName = "Base"): Phase {
  return { phaseName, weekStart: 1, weekEnd, weeklyMileageTarget: null, weeklyStrengthSessions: null,
    weeklySpeedSessions: null, notes: null }
}

export function alignPhases(phases: Phase[], total: number): Phase[] {
  return phases.map((phase, index) => ({
    ...phase,
    weekStart: index ? phases[index - 1]!.weekEnd + 1 : 1,
    weekEnd: index === phases.length - 1 ? total : phase.weekEnd,
  }))
}

const metrics = [
  ["weeklyMileageTarget", "Miles / wk"], ["weeklyStrengthSessions", "Lifts / wk"], ["weeklySpeedSessions", "Speed / wk"],
] as const

export function PlanOutline({ phases, weeks, onChange }: {
  phases: Phase[]; weeks: number; onChange: (phases: Phase[]) => void
}) {
  function update(index: number, patch: Partial<Phase>) {
    onChange(alignPhases(phases.map((phase, i) => i === index ? { ...phase, ...patch } : phase), weeks))
  }
  function split(index: number) {
    const phase = phases[index]!
    const next = [...phases]
    next.splice(index, 1, { ...phase, weekEnd: Math.floor((phase.weekStart + phase.weekEnd) / 2) },
      newPhase(phase.weekEnd, ["Base", "Build", "Peak", "Taper"][index + 1] ?? "New phase"))
    onChange(alignPhases(next, weeks))
  }
  return <div className="space-y-4">
    <div>
      <h3 className="font-semibold">Outline your {weeks}-week plan</h3>
      <p className="text-sm text-muted-foreground">Name each phase and choose when it ends. Weekly estimates and notes are optional, including for later months.</p>
    </div>
    <div className="flex gap-1" aria-hidden>
      {phases.map((phase, i) => <span key={i} className="h-2 rounded-full bg-primary"
        style={{ flex: Math.max(1, phase.weekEnd - phase.weekStart + 1), opacity: 1 - (i % 4) * 0.18 }} />)}
    </div>
    {phases.map((phase, index) => (
      <fieldset key={index} className="min-w-0 space-y-3 rounded-xl border bg-background/50 p-4">
        <legend className="px-1 text-xs font-semibold text-primary">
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
        <div className="grid grid-cols-3 gap-2">
          {metrics.map(([key, title]) => <label key={key} className="min-w-0 space-y-1 text-xs text-muted-foreground">{title}
            <Input type="number" min={0} step={key === "weeklyMileageTarget" ? 0.1 : 1} placeholder="—"
              value={phase[key] ?? ""} onChange={e => update(index, { [key]: e.target.value ? Number(e.target.value) : null })} />
          </label>)}
        </div>
        <Textarea aria-label={"Phase " + (index + 1) + " notes"} placeholder="Phase goals, approximate volume or key sessions…" rows={2}
          value={phase.notes ?? ""} onChange={e => update(index, { notes: e.target.value || null })} />
        {phase.weekEnd > phase.weekStart && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => split(index)}>
          <Plus className="size-4" />Add phase
        </Button>}
      </fieldset>
    ))}
  </div>
}
