import { useLayoutEffect, useRef } from "react"
import { Launcher } from "@/workout/launcher"
import { ActiveSession } from "@/workout/session"
import { useWorkout } from "@/workout/context"

export default function WorkoutPage() {
  const { workout } = useWorkout()
  const page = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    page.current?.closest("main")?.scrollTo(0, 0)
  }, [workout?.id])
  return <div ref={page}>{workout ? <ActiveSession key={workout.id} workout={workout} /> : <Launcher />}</div>
}
