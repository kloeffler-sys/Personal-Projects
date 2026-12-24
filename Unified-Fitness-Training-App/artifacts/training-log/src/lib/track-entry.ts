import { z } from "zod"
import {
  bestTrack, parseTrack, trackEvent, trackKeys, trackText,
  type TrackKey, type TrackResult, type TrackTiming,
} from "@workspace/planning"
import type { Performance } from "@workspace/api-client-react"
import { randomUuid } from "./uuid.ts"

// Keep the raw text and the logged order, even if an existing session has
// attempts of the same event interleaved with other events.
export const attemptSchema = z.object({
  id: z.string(), event: z.enum(trackKeys), major: z.string(), minor: z.string(),
  // Undefined awaits the initial suggestion. Null means explicitly unmarked.
  timing: z.enum(["hand", "gates"]).nullable().optional(),
})
export type Attempt = z.infer<typeof attemptSchema>
export const attemptLimit = 100

export function blankAttempt(event: TrackKey, timing?: TrackTiming | null): Attempt {
  return { id: randomUuid(), event, major: "", minor: "", ...(timing !== undefined && { timing }) }
}

export function editAttempts(results: readonly TrackResult[] = []): Attempt[] {
  return results.map(({ event, value, timing }) => ({
    id: randomUuid(), event, ...trackText(event, value), timing: timing ?? null,
  }))
}

export function repeatAttempts(results: readonly TrackResult[] = []): Attempt[] {
  return bestTrack(results).map(({ event }) => blankAttempt(event))
}

export function attemptIssue(attempts: Attempt[]) {
  if (attempts.length > attemptLimit) return "Use at most 100 attempts per session."
  for (const attempt of attempts) {
    const { error } = parseTrack(attempt.event, attempt)
    if (error) return trackEvent(attempt.event)!.label + " · " + error
  }
  return null
}

export function trackPayload(attempts: Attempt[]): TrackResult[] {
  const results: TrackResult[] = []
  for (const attempt of attempts) {
    const { value, error } = parseTrack(attempt.event, attempt)
    if (error) throw new Error(error)
    if (value !== undefined) results.push({ event: attempt.event, value, timing: attempt.timing ?? null })
  }
  return results
}

export function trackReferences(performances: Performance[]) {
  const choices = new Map<TrackKey, TrackTiming>()
  const results: (TrackResult & { date: string })[] = []
  // Track results arrive newest first. Save the latest timing choice, then
  // pass attempts to bestTrack oldest first so the earliest tie wins.
  for (const entry of performances) {
    if (entry.sport !== "track" || !entry.activityDetail || entry.value == null) continue
    const event = trackEvent(entry.activityDetail)
    if (!event) continue
    if (entry.timing && !choices.has(event.key)) choices.set(event.key, entry.timing)
    results.push({ event: event.key, value: entry.value, date: entry.date })
  }
  return new Map(bestTrack(results.reverse()).map(({ event, value, date }) =>
    [event, { value, date, timing: choices.get(event) ?? null }]))
}
