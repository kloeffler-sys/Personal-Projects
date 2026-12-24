import type { QueryClient } from "@tanstack/react-query"
import {
  getGetDashboardQueryKey, getGetExerciseNamesQueryKey, getGetLiftStatsQueryKey,
  getGetPreviousLiftSetsQueryKey, getGetRunStatsQueryKey, getListLiftSessionsQueryKey,
  getListRunsQueryKey, getListTrainingActivitiesQueryKey, getListEventsQueryKey,
} from "@workspace/api-client-react"

export function invalidateRecords(client: QueryClient) {
  for (const key of ["goals","results","performances","prsRuns","prsLifts"]) {
    void client.invalidateQueries({ queryKey: [key] })
  }
}

// Invalidate all date ranges and filters after a save, import or removal.
// Profile, connection and template queries are independent of logged sessions.
export function invalidateTraining(client: QueryClient) {
  invalidateRecords(client)
  for (const queryKey of [
    getGetDashboardQueryKey(), getListLiftSessionsQueryKey(), getListRunsQueryKey(),
    getListTrainingActivitiesQueryKey(), getGetLiftStatsQueryKey(), getGetRunStatsQueryKey(),
    getGetExerciseNamesQueryKey(), getGetPreviousLiftSetsQueryKey(),
    getListEventsQueryKey(), ["calendar"], ["plans"], ["nearby-workouts"],
  ]) {
    void client.invalidateQueries({ queryKey })
  }
}
