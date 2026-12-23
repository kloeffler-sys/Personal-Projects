import { programmingSchema, type PlanSession } from "@workspace/planning"
import type { TrainingPlan } from "./plans"

export function draftKey(fields: object, sessions: PlanSession[]) {
  return JSON.stringify([fields, sessions])
}

// Keep the server's revision and read-only outcomes, but only edit the parsed
// session fields. The window and outcome checks rely on shared object identity.
export function planRevision(plan: TrainingPlan | undefined, fields: object) {
  const original = plan ? programmingSchema.parse(plan.programming).sessions : []
  return { plan, original, loadedDraft: draftKey(fields, original) }
}

export function hasEditsOutsideWindow(original: PlanSession[], sessions: PlanSession[], contains: (date: string) => boolean) {
  return sessions.some(s => !contains(s.date) && !original.includes(s)) ||
    original.some(s => !contains(s.date) && !sessions.includes(s))
}
