import { Input } from "@/components/ui/input"

const input = "h-11 min-w-0 text-base"
const label = "grid min-w-0 gap-1.5 text-sm font-medium"
export const distanceRow = "grid min-w-0 grid-cols-[minmax(0,1fr)_5.5rem] items-end gap-3"

export function CustomDistance<Unit extends string>({ distance, unit, units, disabled, onChange }: {
  distance: string; unit: Unit; units: readonly Unit[]; disabled?: boolean
  onChange: (distance: string, unit: Unit) => void
}) {
  return <div className={distanceRow}>
    <label className={label}>Custom distance
      <Input className={input} inputMode="decimal" disabled={disabled} value={distance}
        onChange={e => onChange(e.target.value, unit)} />
    </label>
    <label className={label}>Unit
      <select className="block h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base disabled:opacity-70"
        disabled={disabled} value={unit} onChange={e => onChange(distance, e.target.value as Unit)}>
        {units.map(u => <option key={u}>{u}</option>)}
      </select>
    </label>
  </div>
}

export function ClockFields({ title, clock, onChange, fractionalSeconds, pace }: {
  title: string; clock: string[]; onChange: (clock: string[]) => void; fractionalSeconds?: boolean; pace?: string
}) {
  return <fieldset className="grid min-w-0 grid-cols-3 gap-2">
    <legend className="mb-1.5 w-full text-sm font-medium">
      <span className="flex flex-wrap justify-between gap-x-2">
        {title}
        {pace && <span role="status" className="font-semibold tabular-nums text-action-selected">{pace}</span>}
      </span>
    </legend>
    {["Hours", "Minutes", "Seconds"].map((name, i) => <label key={name} className="relative min-w-0">
      <Input className={input + " pr-9 tabular-nums"} placeholder="0" aria-label={name}
        inputMode={fractionalSeconds && i === 2 ? "decimal" : "numeric"}
        value={clock[i]} onChange={e => onChange(clock.map((v, j) => j === i ? e.target.value : v))} />
      <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-muted-foreground">{["hr", "min", "sec"][i]}</span>
    </label>)}
  </fieldset>
}
