import { sessionFetch } from "@workspace/api-client-react"
import { planSessionCounts } from "@workspace/planning"
import type { PlanTarget, Programming, VolumeTarget, ScheduledWorkout, WorkoutKind } from "@workspace/planning"

import { localDateInput } from "./training"
import type { Sport } from "@/workout/model"


export interface PlanPhase {
  id: number; planId: number; phaseName: string
  weekStart: number; weekEnd: number
  volumeTargets: VolumeTarget[]
  weeklyMileageTarget: number | null
  weeklyStrengthSessions: number | null
  notes: string | null
}
export interface TrainingPlan {
  id: number; name: string; eventName: string | null
  targetDate: string | null; startDate: string | null; inferredStartDate?: string
  endedOn: string | null; forGroup: boolean
  totalWeeks: number; focusAreas: string[]
  templateType: string; prebuiltKey: string | null; notes: string | null
  createdAt: string; updatedAt: string
  currentWeek: number; daysRemaining: number | null
  following: { creatorName: string; shareProgress: boolean } | null
  followerCount: number
  phases: PlanPhase[]
  programming: Omit<Programming, "sessions"> & { sessions: ScheduledWorkout[] }
}
export interface PrebuiltTemplate { key: string; name: string; totalWeeks: number; focusAreas: string[] }

export type SharedSession = Pick<ScheduledWorkout, "id" | "date" | "title" | "sport" | "status">
export type Follower = { id: number; displayName: string } & (
  | { shareProgress: false }
  | { shareProgress: true; sessions: SharedSession[] }
)
export type PlanSharing = { token: string | null; followers: Follower[] }

async function sharingRequest(id: number, path: string, method: string, body?: object, signal?: AbortSignal) {
  const response = await sessionFetch(`/api/plans/${id}/${path}`, {
    method, signal, ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  })
  if (!response.ok) {
    const issue = await response.json().catch(() => null)
    throw new Error(issue?.error ?? (path === "repeat" ? "Couldn’t create the plan. Try again." : "Couldn’t update plan sharing. Try again."))
  }
  return response
}

export async function repeatPlan(id: number, data: {
  name: string; eventName: string | null; startDate: string; targetDate: string | null
  forGroup: boolean; copyNotes: boolean; today: string
}): Promise<TrainingPlan> {
  return (await sharingRequest(id, "repeat", "POST", data)).json()
}

export async function fetchPlanSharing(id: number, signal: AbortSignal): Promise<PlanSharing> {
  return (await sharingRequest(id, "sharing", "GET", undefined, signal)).json()
}

export async function enableInvite(id: number): Promise<{ token: string }> {
  return (await sharingRequest(id, "invite", "POST", {})).json()
}

export const disableInvite = (id: number) => sharingRequest(id, "invite", "DELETE")
export const removeFollower = (id: number, followId: number) => sharingRequest(id, "followers/" + followId, "DELETE")
export const setProgressSharing = (id: number, shareProgress: boolean) => sharingRequest(id, "follow", "PATCH", { shareProgress })
export const leavePlan = (id: number, keepCopy: boolean) => sharingRequest(id, "follow", "DELETE", { keepCopy })

export async function fetchPlans(): Promise<TrainingPlan[]> {
  const r = await sessionFetch(`/api/plans`); if (!r.ok) throw new Error(); return r.json()
}
export async function fetchPrebuiltTemplates(): Promise<PrebuiltTemplate[]> {
  const r = await sessionFetch(`/api/plans/prebuilt-templates`); if (!r.ok) throw new Error(); return r.json()
}

export async function savePlan(body: object, id?: number): Promise<TrainingPlan> {
  const response = await sessionFetch("/api/plans" + (id ? "/" + id : ""), {
    method: id ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    throw new Error(problem?.error || "Couldn’t save the plan. Try again.")
  }
  return response.json()
}

async function changeDates(id: number, action: "end" | "reopen" | "move", data: object): Promise<TrainingPlan> {
  return (await sharingRequest(id, action, "POST", data)).json()
}

export const endPlan = (id: number, today: string) => changeDates(id, "end", { today })
export const reopenPlan = (id: number, today: string) => changeDates(id, "reopen", { today })
export const movePlan = (plan: TrainingPlan, startDate: string, today: string) =>
  changeDates(plan.id, "move", { startDate, today, updatedAt: plan.updatedAt })
export const setGroupPlan = (plan: TrainingPlan, forGroup: boolean) =>
  savePlan({ forGroup, updatedAt: plan.updatedAt }, plan.id)

export type PlannedStart = PlanTarget & Pick<ScheduledWorkout,
  "title" | "date" | "durationMinutes" | "notes" | "competition" | "runType" | "treadmill" | "inclinePercent" | "distanceMiles" |
  "sportType" | "sportName" | "sportSession" | "activityDetail" | "templateId">

// Resolve IDs against the current plan. Bookmarks must not silently start an
// unlinked workout when the athlete has since edited or removed the session.
export async function fetchPlannedStart(params: URLSearchParams, sport: Sport): Promise<PlannedStart> {
  const planId = Number(params.get("planId"))
  const sessionId = params.get("sessionId")
  if (!Number.isSafeInteger(planId) || planId < 1 || !sessionId) throw new Error("Invalid plan link.")
  const response = await sessionFetch("/api/plans/" + planId)
  if (!response.ok) throw new Error("Couldn’t load this plan.")
  const plan: TrainingPlan = await response.json()
  const session = plan.programming.sessions.find(s => s.id === sessionId)
  if (!session || !planSessionCounts(plan, session) || session.status !== "planned" || session.sport !== sport || session.date > localDateInput()) {
    throw new Error("This session is no longer available to log. Check the plan for changes.")
  }
  const { title, date, durationMinutes, notes, competition, runType, treadmill, inclinePercent, distanceMiles } = session
  const { sportType, sportName, sportSession, activityDetail } = session
  return { planId, sessionId, title, date, durationMinutes, notes, competition, runType, treadmill, inclinePercent, distanceMiles,
    ...(sport === "strength" && session.templateId && { templateId: session.templateId }),
    ...(activityDetail && { activityDetail }), ...(sport === "sports" && { sportType, sportName, sportSession }) }
}

export type PlanAction =
  | { type: "link"; kind: WorkoutKind; workoutId: number }
  | { type: "skip"; reason?: string }
  | { type: "unlink" }

export async function changePlanLink(target: PlanTarget, action: PlanAction) {
  const { type, ...data } = action
  const path = "/api/plans/" + target.planId + "/sessions/" + target.sessionId + (type === "skip" ? "/skip" : "/link")
  const response = await sessionFetch(path, type === "unlink" ? { method: "DELETE" } : {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  })
  if (!response.ok) {
    const issue = await response.json().catch(() => null)
    throw new Error(issue?.error ?? "Couldn’t update the plan. Try again.")
  }
}

// A completed workout is already in history if the second request fails.
// Never resend its POST or tell the athlete they lost their log.
export async function linkAfterSave(target: PlanTarget | undefined, kind: WorkoutKind, workoutId: number) {
  if (!target) return
  try {
    await changePlanLink(target, { type: "link", kind, workoutId })
    return undefined
  } catch {
    return "Your workout is in History. Check the plan and use Link existing if it’s still planned."
  }
}
