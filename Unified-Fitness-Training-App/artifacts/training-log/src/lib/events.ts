import { keepPreviousData } from "@tanstack/react-query"
import { getListEventsQueryKey, useListEvents, type RaceEvent } from "@workspace/api-client-react"
export * from "./event-plan"

export type EventDraft = { event?: RaceEvent; date?: string; name?: string }

export function useEvents(today: string) {
  return useListEvents({ today }, { query: {
    queryKey: getListEventsQueryKey({ today }), placeholderData: keepPreviousData, retry: false,
  } })
}
