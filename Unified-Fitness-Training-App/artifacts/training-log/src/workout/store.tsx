import { useEffect, useState, type ReactNode } from "react"
import { clock, draftSchema, elapsedMs, type Workout } from "./model"
import { WorkoutContext, type State } from "./context"

const storageKey = "uft.active-workout.v1"
const unavailable = "Browser storage is unavailable. Keep this tab open until you save."

// The draft carries the optional planId/sessionId together with the stable
// workout ID. A refresh can resume and finish without the original launch URL.
function decodeDraft(raw: string): Workout | null {
  try {
    const result = draftSchema.safeParse(JSON.parse(raw))
    return result.success ? result.data : null
  } catch {
    return null
  }
}

function restore(): State {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return { workout: null, warning: "" }
    const workout = decodeDraft(raw)
    return workout ? { workout, warning: "" }
      : { workout: null, warning: "The previous draft could not be restored." }
  } catch {
    return { workout: null, warning: unavailable }
  }
}

export function WorkoutProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(restore)
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setState(restore())
    }
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [])

  // Save at the time of the edit, including just before a tab is backgrounded.
  function update(next: Workout | null) {
    let warning = ""
    try {
      const stored = localStorage.getItem(storageKey)
      if (stored) {
        const existing = decodeDraft(stored)
        if (existing && existing.id !== state.workout?.id) {
          setState({ workout: existing, warning: "A different session is open in another tab." })
          return
        }
      }
      if (next) localStorage.setItem(storageKey, JSON.stringify(next))
      else localStorage.removeItem(storageKey)
    } catch {
      warning = unavailable
    }
    setState({ workout: next, warning })
  }

  return <WorkoutContext.Provider value={{ ...state, update }}>{children}</WorkoutContext.Provider>
}

export function useElapsed(workout: Workout) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (workout.startedAt == null) return
    const refresh = () => tick(t => t + 1)
    const id = window.setInterval(refresh, 500)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.clearInterval(id)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [workout.startedAt])
  return Math.floor(elapsedMs(workout) / 1000)
}

export function Stopwatch({ workout }: { workout: Workout }) {
  return <span role="timer" className="font-mono tabular-nums">{clock(useElapsed(workout))}</span>
}
