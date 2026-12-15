import { createContext, useContext } from "react"
import type { Workout } from "./model"

export type State = { workout: Workout | null; warning: string }
export const WorkoutContext = createContext<(State & { update: (next: Workout | null) => void }) | null>(null)

export function useWorkout() {
  const context = useContext(WorkoutContext)
  if (!context) throw new Error("WorkoutProvider is missing")
  return context
}
