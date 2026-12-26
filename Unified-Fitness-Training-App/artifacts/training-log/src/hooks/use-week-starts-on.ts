import { getGetTrainingProfileQueryKey, useGetTrainingProfile } from "@workspace/api-client-react"

export function useWeekStartsOn() {
  const { data } = useGetTrainingProfile({ query: {
    queryKey: getGetTrainingProfileQueryKey(), staleTime: 60_000,
  } })
  return data?.weekStartsOn ?? 1
}
