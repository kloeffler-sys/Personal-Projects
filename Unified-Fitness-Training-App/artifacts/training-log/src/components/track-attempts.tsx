import { bestTrack, formatTrack, trackEvent, type TrackResult } from "@workspace/planning"
import { sportStyle } from "@/lib/calendar-categories"

export function TrackAttempts({ results }: { results?: readonly TrackResult[] | null }) {
  if (!results?.length) return null
  return <ul className="space-y-3 text-sm">
    {bestTrack(results).map(best => {
      const attempts = results.filter(result => result.event === best.event)
      const bestIndex = attempts.findIndex(attempt => attempt.value === best.value)
      return <li key={best.event}>
        <span className="font-medium">{trackEvent(best.event)?.label}</span>
        <ol className="mt-1 flex flex-wrap gap-1.5">
          {attempts.map(({ value, timing }, index) => (
            <li key={index} className="flex flex-wrap items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs"
              style={index === bestIndex ? sportStyle("track") : undefined}>
              <span className="sr-only">Attempt {index + 1}</span>
              <span className="font-mono text-sm font-semibold tabular-nums">{formatTrack(best.event, value)}</span>
              {timing && <span>{timing === "hand" ? "Hand timed" : "Gates"}</span>}
              {index === bestIndex && <span className="font-semibold">Best</span>}
            </li>
          ))}
        </ol>
      </li>
    })}
  </ul>
}
