import { confirmWorkout } from "@/lib/goal-notice"
import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import type { WorkoutKind } from "@workspace/planning"
import { invalidateTraining } from "@/lib/invalidate-training"
import { linkAfterSave, type PlannedStart } from "@/lib/plans"
import { randomUuid } from "@/lib/uuid"

// Hook-level mutation callbacks run even if the form unmounts while saving.
// Use a stable ID when retrying a planned entry after a lost POST response.
export function useLoggedWorkout(planned: PlannedStart | undefined, kind: WorkoutKind, title: string) {
  const client = useQueryClient()
  const [clientSessionId] = useState(() => planned ? randomUuid() : undefined)
  const mutation = {
    onSuccess: async (saved: { id: number; date: string }) => {
      const warning = await linkAfterSave(planned, kind, saved.id)
      invalidateTraining(client)
      confirmWorkout(client, { source: kind, sourceId: saved.id }, saved, { variant: warning ? "notice" : "default", duration: warning ? 9000 : 2200, title, description: warning ?? "Added to workout history." })
    },
  }
  return { clientSessionId, mutation }
}
