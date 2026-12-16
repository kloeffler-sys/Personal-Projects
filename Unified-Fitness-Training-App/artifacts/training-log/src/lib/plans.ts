import { sessionFetch } from "@workspace/api-client-react"
import type { Programming } from "@workspace/planning"


export interface PlanPhase {
  id: number; planId: number; phaseName: string
  weekStart: number; weekEnd: number
  weeklyMileageTarget: number | null
  weeklyStrengthSessions: number | null; weeklySpeedSessions: number | null
  notes: string | null
}
export interface TrainingPlan {
  id: number; name: string; eventName: string | null
  targetDate: string | null; startDate: string | null
  totalWeeks: number; focusAreas: string[]
  templateType: string; prebuiltKey: string | null; notes: string | null
  createdAt: string; updatedAt: string
  currentWeek: number; daysRemaining: number | null
  phases: PlanPhase[]
  programming: Programming
}
export interface PrebuiltTemplate { key: string; name: string; totalWeeks: number; focusAreas: string[] }

export async function fetchPlans(): Promise<TrainingPlan[]> {
  const r = await sessionFetch(`/api/plans`); if (!r.ok) throw new Error(); return r.json()
}
export async function fetchPrebuiltTemplates(): Promise<PrebuiltTemplate[]> {
  const r = await sessionFetch(`/api/plans/prebuilt-templates`); if (!r.ok) throw new Error(); return r.json()
}

export async function savePlan(body: object, id?: number) {
  const response = await sessionFetch("/api/plans" + (id ? "/" + id : ""), {
    method: id ? "PUT" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    throw new Error(problem?.error || "Couldn’t save the plan. Try again.")
  }
}
