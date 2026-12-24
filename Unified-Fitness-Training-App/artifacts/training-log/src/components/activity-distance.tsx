import { useId } from "react"
import { activityDistanceUnit, milesToDistance, type SwimUnit } from "@workspace/planning"
import { Input } from "@/components/ui/input"
import { convertDistance } from "@/lib/edit-session"

export function ActivityDistance({ sport, activityDetail, distanceUnit, distance, timed, onChange }: {
  sport: string; activityDetail?: string | null; distanceUnit?: SwimUnit; distance: string; timed?: boolean
  onChange: (value: string, distanceUnit: SwimUnit) => void
}) {
  const id = useId()
  const unit = activityDistanceUnit(sport, activityDetail, distanceUnit)
  const whole = unit !== "mi"
  const swim = sport === "swimming"
  return <div className="grid min-w-0 gap-2 text-sm font-medium">
    <label htmlFor={id}>Distance{!swim && " (" + (timed ? unit : whole ? "meters" : "miles") + ")"}
      {timed && sport !== "run" && <span className="text-muted-foreground"> · optional</span>}
    </label>
    <div className="flex min-w-0 gap-2">
      <Input id={id} data-testid="input-activity-distance" name="distance" type={timed ? "text" : "number"}
        inputMode={whole ? "numeric" : "decimal"} className="h-11 min-w-0 font-mono text-base tabular-nums"
        min={whole ? 1 : 0} max={milesToDistance(999999.99, unit)} step={whole ? 1 : 0.00001}
        placeholder={timed ? (whole ? "0" : "0.00") : "Optional"} value={distance}
        onChange={event => onChange(event.target.value, distanceUnit ?? null)} />
      {swim && <select aria-label="Distance unit" value={unit}
        className="h-11 shrink-0 rounded-md border border-input bg-background px-3 text-base"
        onChange={event => {
          const next = event.target.value
          if (next === "m" || next === "yd" || next === "mi")
            onChange(convertDistance(distance, unit, next), next === "mi" ? null : next)
        }}>
        <option value="m">m</option>
        <option value="yd">yd</option>
        <option value="mi">mi</option>
      </select>}
    </div>
  </div>
}
