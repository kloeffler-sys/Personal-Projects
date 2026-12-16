import type { QueryClient } from "@tanstack/react-query"
import {
  getGetDashboardQueryKey, getGetExerciseNamesQueryKey, getGetLiftStatsQueryKey,
  getGetPreviousLiftSetsQueryKey, getGetRunStatsQueryKey, getListLiftSessionsQueryKey,
  getListRunsQueryKey, getListTrainingActivitiesQueryKey,
} from "@workspace/api-client-react"

// Invalidate all date ranges and filters after a save, import or removal.
// Profile, connection and template queries are independent of logged sessions.
export function invalidateTraining(client: QueryClient) {
  for (const queryKey of [
    getGetDashboardQueryKey(), getListLiftSessionsQueryKey(), getListRunsQueryKey(),
    getListTrainingActivitiesQueryKey(), getGetLiftStatsQueryKey(), getGetRunStatsQueryKey(),
    getGetExerciseNamesQueryKey(), getGetPreviousLiftSetsQueryKey(),
    ["calendar"], ["plans"], ["nearby-workouts"], ["prsRuns"], ["prsLifts"],
  ]) {
    void client.invalidateQueries({ queryKey })
  }
}
