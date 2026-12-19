import { useEffect, useState, type ReactNode } from "react"
import { clock, draftSchema, elapsedMs, type Workout } from "./model"
import { WorkoutContext, type State } from "./context"

const legacyKey = "uft.active-workout.v1"
const draftPrefix = "uft.active-workout.v2."
const keyForUser = (userId: number) => draftPrefix + userId

export function clearDrafts(keepUserId?: number) {
  try {
    const keep = keepUserId == null ? null : keyForUser(keepUserId)
    for (const key of Object.keys(localStorage)) {
      if (key === legacyKey || (key.startsWith(draftPrefix) && key !== keep)) localStorage.removeItem(key)
    }
  } catch { /* Storage is disabled. The keyed provider still clears its memory. */ }
}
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

// The offline shell can confirm that storage worked without displaying
// workout details or mounting an athlete workspace before authentication.
export function hasSavedDraft() {
  try {
    return Object.keys(localStorage).some(key =>
      key.startsWith(draftPrefix) && decodeDraft(localStorage.getItem(key) ?? "") !== null)
  } catch { return false }
}

function restore(storageKey: string): State {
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

export function WorkoutProvider({ children, userId }: { children: ReactNode; userId: number }) {
  const storageKey = keyForUser(userId)
  const [state, setState] = useState(() => restore(storageKey))
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setState(restore(storageKey))
    }
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [storageKey])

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
