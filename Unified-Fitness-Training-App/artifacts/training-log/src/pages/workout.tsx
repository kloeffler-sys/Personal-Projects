import { useLayoutEffect, useRef } from "react"
import { useSearch } from "wouter"
import { Launcher } from "@/workout/launcher"
import { ActiveSession } from "@/workout/session"
import { useWorkout } from "@/workout/context"

export default function WorkoutPage() {
  const { workout } = useWorkout()
  const history = new URLSearchParams(useSearch()).get("tab") === "history"
  const page = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    page.current?.closest("main")?.scrollTo(0, 0)
  }, [workout?.id])
  return <div ref={page}>{workout && !history ? <ActiveSession key={workout.id} workout={workout} /> : <Launcher />}</div>
}
