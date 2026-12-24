import { addDays, dayDifference, endOfPlan, plannedEndOfPlan, startOfPlan, validDate } from "@workspace/planning"
import type { TrainingPlan } from "./plans.ts"
import { suggestedStart } from "./plan-start.ts"
import { lastScheduledDay } from "./plan-volume.ts"

type Race = { name: string; date: string }

// A repeat draft contains just the choices the athlete can change. The
// original schedule never enters the normal builder's editable revision.
export type RepeatDraft = {
  id: number; name: string; eventName: string; forGroup: boolean; copyNotes: boolean
  startDate: string; targetDate: string | null; anchor: "default" | "start" | "target"
}

export function repeatSources(plans: TrainingPlan[]) {
  return plans.filter(p => !p.following).sort((a, b) => endOfPlan(b).localeCompare(endOfPlan(a)))
}

function nextName(name: string, plans: TrainingPlan[]) {
  const taken = new Set(plans.filter(p => !p.following).map(p => p.name))
  const root = name.replace(/ \(\d+\)$/, "")
  let candidate = name
  for (let i = 2; taken.has(candidate); i++) candidate = root + " (" + i + ")"
  return candidate
}

export function repeatDays(plan: TrainingPlan) {
  return dayDifference(startOfPlan(plan), plannedEndOfPlan(plan)) + 1
}

export function matchingWeekday(plan: TrainingPlan, from: string) {
  const days = dayDifference(from, startOfPlan(plan))
  return addDays(from, (days % 7 + 7) % 7)
}

export function repeatLastDay(plan: TrainingPlan, start: string) {
  return validDate(start) ? addDays(start, repeatDays(plan) - 1) : ""
}

// A new plan must also be checked against its own source, so don't pass
// the source ID to the overlap checker.
export function repeatCandidate(plan: TrainingPlan, draft: RepeatDraft, today: string) {
  const { startDate, targetDate, forGroup } = draft
  const last = repeatLastDay(plan, startDate)
  if (startDate < today || !validDate(last) || (targetDate !== null && targetDate !== last)) return
  return { startDate, targetDate, forGroup, totalWeeks: plan.totalWeeks }
}

export function withStart(plan: TrainingPlan, draft: RepeatDraft, startDate: string): RepeatDraft {
  return { ...draft, startDate, anchor: "start",
    targetDate: draft.targetDate === null ? null : repeatLastDay(plan, startDate) }
}

export function withTarget(plan: TrainingPlan, draft: RepeatDraft, targetDate: string): RepeatDraft {
  return { ...draft, targetDate, anchor: "target",
    startDate: validDate(targetDate) ? addDays(targetDate, 1 - repeatDays(plan)) : "" }
}

export function withGroup(plan: TrainingPlan, draft: RepeatDraft, forGroup: boolean, plans: TrainingPlan[], today: string): RepeatDraft {
  if (draft.anchor !== "default") return { ...draft, forGroup }
  const start = matchingWeekday(plan, suggestedStart(plans, forGroup, today).date)
  return { ...withStart(plan, draft, start), forGroup, anchor: "default" }
}

export function repeatDraft(plan: TrainingPlan, plans: TrainingPlan[], today: string, race?: Race): RepeatDraft {
  const draft: RepeatDraft = {
    id: plan.id, name: nextName(plan.name, plans), forGroup: plan.forGroup, copyNotes: false,
    eventName: race?.name ?? (plan.targetDate ? "" : plan.eventName ?? ""),
    startDate: "", targetDate: plan.targetDate, anchor: "default",
  }
  return race ? withTarget(plan, draft, race.date) : withGroup(plan, draft, plan.forGroup, plans, today)
}

export function repeatPreview(plan: TrainingPlan, draft: RepeatDraft, templates?: { id: number }[]) {
  const { startDate } = draft
  const last = repeatLastDay(plan, startDate)
  const ids = templates && new Set(templates.map(t => t.id))
  const missing = ids ? plan.programming.sessions.filter(s => s.sport === "strength" && s.templateId && !ids.has(s.templateId)).length : 0
  // Include the unused part of an early-ended plan, even when its final
  // scheduled day was an explicit rest day.
  const through = lastScheduledDay({ ...plan, endedOn: null }, () => true)
  const gap = through && dayDifference(through, plannedEndOfPlan(plan))
  const scheduledThrough = gap && gap > 7 && validDate(last) ? addDays(last, -gap) : null
  const sameDay = validDate(startDate) ? matchingWeekday(plan, startDate) : startDate
  return { last, missing, scheduledThrough, weekdayChange: sameDay !== startDate,
    alternative: draft.anchor === "target" || sameDay === startDate ? null : sameDay }
}
