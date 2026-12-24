import { useQuery } from "@tanstack/react-query"
import { listGoals, listPerformances, listResults } from "@workspace/api-client-react"
import type { Measure } from "@workspace/planning"
import { localDateInput } from "./training"
export * from "./goal-format"
export type { Goal, PerformanceResult } from "@workspace/api-client-react"

export type Editor = { kind: "goal" | "result"; measure: Measure; id?: number; next?: boolean }
export const goalsQuery = (today = localDateInput()) => ({
  queryKey: ["goals", today], queryFn: ({signal}: {signal: AbortSignal}) => listGoals({today}, {signal}),
})
export function usePerformances(today: string, enabled = true) {
  const goals = useQuery({ ...goalsQuery(today), enabled })
  const results = useQuery({ enabled, queryKey: ["results", today], queryFn: ({signal}) => listResults({today}, {signal}) })
  const entries = useQuery({ enabled, queryKey: ["performances", today], queryFn: ({signal}) => listPerformances({today}, {signal}) })
  const queries = [goals, results, entries]
  return {
    goals: goals.data ?? [], results: results.data ?? [], performances: entries.data ?? [],
    loading: queries.some(q => q.isPending), error: queries.some(q => q.isError),
    retry: () => { for (const q of queries) void q.refetch() },
  }
}
export type PerformanceData = ReturnType<typeof usePerformances>
