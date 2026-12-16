import { defaultMetric, type VolumeTarget } from "@workspace/planning"
import type { Sport } from "../workout/model.ts"

export type Unit = VolumeTarget["metric"]
export type TargetDraft = Omit<VolumeTarget, "value"> & { value: number | null }

export function suggestedSports(focus: string[], primary?: string | null): Sport[] {
  const sports: Sport[] = []
  if (focus.includes("Endurance") || primary === "running" || primary === "hybrid") sports.push("run")
  if (focus.includes("Strength") || focus.includes("Hypertrophy") || primary === "strength" || primary === "hybrid") {
    sports.push("strength")
  }
  return sports
}

export function targetRows(sports: Sport[], targets: TargetDraft[]): TargetDraft[] {
  return sports.map(sport => targets.find(t => t.sport === sport) ?? { sport, metric: defaultMetric(sport), value: null })
}

// Empty cells remain editable, including their units. Zero is an explicit target.
export function enteredTargets(rows: TargetDraft[]): VolumeTarget[] {
  return rows.filter((row): row is VolumeTarget => row.value !== null)
}

export function setTarget(rows: TargetDraft[], target: TargetDraft): TargetDraft[] {
  return [...rows.filter(row => row.sport !== target.sport), target]
}

export const unitNames: Record<Unit, string> = { miles: "mi", minutes: "min", sessions: "sessions" }

export function targetSummary(targets: VolumeTarget[]) {
  const changes = targets.filter((t, i) => !i || t.metric !== targets[i-1]!.metric || t.value !== targets[i-1]!.value)
  return changes.map((t, i) => {
    const includeUnit = changes[i+1]?.metric !== t.metric
    const unit = t.metric === "sessions" && t.value === 1 ? "session" : unitNames[t.metric]
    return String(t.value) + (includeUnit ? " " + unit : "")
  }).join(" → ") + "/wk"
}
