import type { TrainingPlan } from "./plans.ts"

export interface TemplateExercise {
  id: number
  templateId: number
  exerciseName: string
  orderIndex: number
  defaultSets: number
  defaultReps: number
  defaultWeightLbs: number | null
}

export interface WorkoutTemplate {
  id: number
  name: string
  exercises: TemplateExercise[]
  createdAt: string
  updatedAt: string
}

export const deletedTemplateMessage = "This session's template was deleted. Choose another or continue without one."

export async function fetchTemplates(): Promise<WorkoutTemplate[]> {
  // Keep the formatting and scheduling helpers usable outside the browser.
  const { sessionFetch } = await import("@workspace/api-client-react")
  const response = await sessionFetch("/api/templates")
  if (!response.ok) throw new Error("Failed to fetch templates")
  return response.json()
}

export const templateQuery = {
  queryKey: ["templates"],
  queryFn: fetchTemplates,
  networkMode: "always" as const,
  retry: 1,
  staleTime: 0,
}

export function templateExercises(template: WorkoutTemplate) {
  return [...template.exercises].sort((a, b) => a.orderIndex - b.orderIndex)
}

export function exerciseTargets(exercise: TemplateExercise) {
  const { defaultSets, defaultReps, defaultWeightLbs } = exercise
  return `${defaultSets} × ${defaultReps}` + (defaultWeightLbs != null ? ` @ ${defaultWeightLbs} lbs` : "")
}

export function templateSetCount(template: WorkoutTemplate) {
  return template.exercises.reduce((total, exercise) => total + exercise.defaultSets, 0)
}

function setLabel(template: WorkoutTemplate) {
  const count = templateSetCount(template)
  return count + (count === 1 ? " set" : " sets")
}

export function templateCounts(template: WorkoutTemplate) {
  const count = template.exercises.length
  return count + (count === 1 ? " exercise" : " exercises") + " · " + setLabel(template)
}

export function templateSummary(template: WorkoutTemplate) {
  const exercises = templateExercises(template)
  const names = exercises.slice(0, 3).map(exercise => exercise.exerciseName.trim()).filter(Boolean).join(", ")
  const more = exercises.length > 3 ? " + " + (exercises.length - 3) + " more" : ""
  return (names ? names + more + " · " : "") + setLabel(template)
}

// Count distinct calendar days, even when two sessions or plans share a date.
export function upcomingTemplateDays(plans: TrainingPlan[], templateId: number, today: string) {
  const days = new Set<string>()
  for (const { programming } of plans) {
    for (const session of programming.sessions) {
      if (session.status === "planned" && session.sport === "strength" &&
          session.templateId === templateId && session.date >= today) days.add(session.date)
    }
  }
  return days.size
}

export function templateDeleteWarning(name: string, days: number) {
  if (!days) return ""
  return days === 1 ? `${name} is on 1 upcoming day. It'll stay on your schedule without exercises.`
    : `${name} is on ${days} upcoming days. They'll stay on your schedule without exercises.`
}
