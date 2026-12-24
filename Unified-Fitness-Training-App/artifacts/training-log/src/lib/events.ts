import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { getListEventsQueryKey, listEvents, useListEvents, type RaceEvent } from "@workspace/api-client-react"
import { localDateInput } from "./training"
export * from "./event-plan"

export type EventDraft = { event?: RaceEvent; date?: string; name?: string }

export function useEvents(today: string) {
  return useListEvents({ today }, { query: {
    queryKey: getListEventsQueryKey({ today }), placeholderData: keepPreviousData, retry: false,
  } })
}

// Pin the starting values while the user is typing. The picker stays live so
// deleting a race on another device never unmounts a form with unsaved edits.
export function useRaceStart(eventId: number) {
  return useQuery({
    queryKey: ["race-start", eventId], enabled: !!eventId, gcTime: 0, staleTime: Infinity, retry: false,
    queryFn: async ({ signal }) => {
      const events = await listEvents({ today: localDateInput() }, { signal })
      return events.find(e => e.id === eventId && !e.result) ?? null
    },
  })
}
