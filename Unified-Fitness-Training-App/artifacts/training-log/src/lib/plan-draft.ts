import { programmingSchema, type PlanSession } from "@workspace/planning"
import type { TrainingPlan } from "./plans"

export function draftKey(fields: object, sessions: PlanSession[], restDays: string[] = []) {
  return JSON.stringify([fields, sessions, restDays])
}

// Keep the server's revision and read-only outcomes, but only edit the parsed
// session fields. The window and outcome checks rely on shared object identity.
export function planRevision(plan: TrainingPlan | undefined, fields: object) {
  const parsed = plan && programmingSchema.parse(plan.programming)
  const original = parsed?.sessions ?? []
  const restDays = parsed?.restDays ?? []
  return { plan, original, restDays, loadedDraft: draftKey(fields, original, restDays) }
}

export function hasEditsOutsideWindow(original: PlanSession[], sessions: PlanSession[], contains: (date: string) => boolean,
  savedRest: string[] = [], restDays: string[] = []) {
  return sessions.some(s => !contains(s.date) && !original.includes(s)) ||
    original.some(s => !contains(s.date) && !sessions.includes(s)) ||
    savedRest.some(day => !contains(day) && !restDays.includes(day)) ||
    restDays.some(day => !contains(day) && !savedRest.includes(day))
}
