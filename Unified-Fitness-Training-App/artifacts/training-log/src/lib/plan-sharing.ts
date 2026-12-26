import { addDays, personalCopyDates, planStatus, planConflict } from "@workspace/planning"
import type { SharedSession, TrainingPlan } from "./plans.ts"

export function canShare(plan: TrainingPlan, today: string) {
  return !plan.following && !!plan.startDate && ["upcoming", "active"].includes(planStatus(plan, today))
}

export function keptCopyConflict(plan: TrainingPlan, plans: TrainingPlan[]) {
  return planConflict({ ...plan, ...personalCopyDates(plan), following: null }, plans)
}

export function followerLabel(count: number) {
  return count === 1 ? "1 person follows this plan." : count + " people follow this plan."
}

export function inviteAddress(origin: string, base: string, token: string) {
  const url = new URL(base.replace(/\/?$/, "/") + "join", origin)
  url.hash = token
  return url.href
}

export function needsAddressWarning(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, "")
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".ts.net")) return true
  if (host.includes(":")) {
    const address = host.replace(/^\[|\]$/g, "")
    return address === "::1" || address === "::" || /^(?:f[cd][\da-f]{2}|fe[89ab][\da-f]):/.test(address)
  }
  const parts = host.split(".")
  if (parts.length !== 4 || !parts.every(n => /^\d{1,3}$/.test(n) && Number(n) < 256)) return false
  const [a,b] = parts.map(Number)
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
}

export function progressLabel(session: SharedSession, today: string) {
  if (session.status === "completed") return "Done"
  if (session.status === "skipped") return "Skipped"
  return session.date < today ? "Not logged" : "Upcoming"
}

export function followerWeek(sessions: readonly SharedSession[], weekStart: string, today: string) {
  const weekEnd = addDays(weekStart, 6)
  const week = sessions.filter(s => s.date >= weekStart && s.date <= weekEnd)
    .sort((a,b) => a.date.localeCompare(b.date))
  const done = week.filter(s => s.status === "completed").length
  const total = week.filter(s => s.date <= today || s.status === "completed").length
  return { week, done, total }
}
