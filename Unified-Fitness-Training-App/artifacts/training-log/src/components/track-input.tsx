import { useId } from "react"
import { parseTrack, trackFields, type TrackKey, type TrackText, type TrackTiming } from "@workspace/planning"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

type Props = {
  event: TrackKey; value: TrackText; onChange: (value: TrackText) => void
  label?: string; autoFocus?: boolean; disabled?: boolean
}

export function TrackInput({ event, value, onChange, label = "Result", autoFocus, disabled }: Props) {
  const id = useId()
  const fields = trackFields(event)
  const {error} = parseTrack(event, value)
  return <div className="min-w-0 flex-1 space-y-1">
    <div className="flex gap-2">
      {fields.map((unit,i) => {
        const name = i ? "minor" : "major"
        const integer = unit === "Ft" || unit === "Min" || unit === "W"
        return <label key={name} className="relative min-w-0 flex-1">
          <Input value={value[name]} aria-label={label + " " + unit} autoFocus={autoFocus && !i} disabled={disabled}
            aria-invalid={!!error} aria-describedby={error ? id : undefined}
            inputMode={integer ? "numeric" : "decimal"} autoComplete="off" placeholder={unit === "Sec" ? "0.00" : "0"}
            className="h-11 min-w-0 px-2 pr-9 text-base tabular-nums"
            onChange={e => onChange({...value,[name]:e.target.value})} />
          <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-muted-foreground">{unit}</span>
        </label>
      })}
    </div>
    {error && <p id={id} className="text-xs text-destructive" role="status">{error}</p>}
  </div>
}

export function TimingChoice({value,onChange,disabled}: {
  value: TrackTiming | null; onChange: (next: TrackTiming | null) => void; disabled?: boolean
}) {
  return <div role="group" aria-label="Timing method, tap again to clear" className="inline-flex shrink-0 rounded-lg border bg-muted p-0.5">
    {(["hand","gates"] as const).map(method => <button key={method} type="button" disabled={disabled}
      aria-pressed={method === value} title={method === value ? "Clear timing method" : undefined}
      onClick={() => onChange(value === method ? null : method)}
      className={cn("min-h-10 rounded-md px-3 text-sm font-medium", value === method ? "bg-background text-action-selected shadow-sm" : "text-muted-foreground")}>
      {method === "hand" ? "Hand" : "Gates"}
    </button>)}
  </div>
}
