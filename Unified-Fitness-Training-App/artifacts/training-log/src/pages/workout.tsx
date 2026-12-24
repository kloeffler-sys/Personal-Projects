import { useLayoutEffect, useRef } from "react"
import { historySelection, historyUrl, legacyWorkout } from "@/workout/history"
import { Redirect, useSearch } from "wouter"
import { Launcher } from "@/workout/launcher"
import { ActiveSession } from "@/workout/session"
import { useWorkout } from "@/workout/context"

export default function WorkoutPage() {
  const { workout } = useWorkout()
  const params = new URLSearchParams(useSearch())
  const history = params.get("tab") === "history"
  const page = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    page.current?.closest("main")?.scrollTo(0, 0)
  }, [workout?.id])
  const redirect = legacyWorkout(params)
  if (redirect) return <Redirect replace to={redirect} state={{ fallback: historyUrl(historySelection(params).sport) }} />
  return <div ref={page}>{workout && !history ? <ActiveSession key={workout.id} workout={workout} /> : <Launcher />}</div>
}
