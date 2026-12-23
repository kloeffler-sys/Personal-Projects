import { useState } from "react"
import { allowedMetrics, defaultMetric } from "@workspace/planning"
import { Check, TrendingUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { unitNames, type TargetDraft, type Unit } from "@/lib/volume-draft"
import { sportNames, types, type Sport } from "@/workout/model"
import { sports } from "@/workout/shared"

const selectClass = "h-10 min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring"

export function ChooseTargetSports({ selected, onChange }: { selected: Sport[]; onChange: (sports: Sport[]) => void }) {
  return <fieldset className="min-w-0 space-y-2.5">
    <legend className="text-sm font-medium">Which sports do you want rough weekly targets for?</legend>
    <div className="flex flex-wrap gap-2">
      {types.map(sport => {
        const active = selected.includes(sport)
        const Icon = sports[sport].icon
        return <Button key={sport} variant="outline" size="sm" aria-pressed={active}
          onClick={() => onChange(active ? selected.filter(s => s !== sport) : [...selected, sport])}
          className={cn("gap-1.5 rounded-full", active && "border-primary bg-primary/10 text-action-selected")}>
          <Icon className="size-3.5" />{sportNames[sport]}{active && <Check className="size-3" />}
        </Button>
      })}
      <Button size="sm" variant="ghost" className="rounded-full text-xs" aria-pressed={!selected.length}
        onClick={() => onChange([])}>Skip for now</Button>
    </div>
    <p className="text-xs leading-relaxed text-muted-foreground">Compare these estimates with your logged workouts in Progress. You can add or change them later.</p>
  </fieldset>
}

export function AddTargetSport({ selected, onAdd }: { selected: Sport[]; onAdd: (sport: Sport) => void }) {
  if (selected.length === types.length) return null
  return <select aria-label="Add a target sport" className={cn(selectClass, "h-9 text-xs")} value=""
    onChange={e => onAdd(e.target.value as Sport)}>
    <option value="" disabled>+ Add sport</option>
    {types.filter(s => !selected.includes(s)).map(s => <option key={s} value={s}>{sportNames[s]}</option>)}
  </select>
}

function MetricSelect({ sport, value, onChange, label }: {
  sport: Sport; value: Unit; onChange: (metric: Unit) => void; label: string
}) {
  return <select aria-label={label} className={selectClass} value={value} onChange={e => onChange(e.target.value as Unit)}>
    {allowedMetrics(sport).map(unit => <option key={unit} value={unit}>{unit[0]!.toUpperCase() + unit.slice(1)}</option>)}
  </select>
}

export function VolumeFields({ rows, onChange, speed, onSpeed }: {
  rows: TargetDraft[]; onChange: (target: TargetDraft) => void
  speed: number | null; onSpeed: (value: number | null) => void
}) {
  return <div className="space-y-2">
    {rows.length > 0 && <p className="text-xs font-medium text-muted-foreground">Weekly targets</p>}
    {rows.map(row => {
      const name = sportNames[row.sport]
      const invalid = row.value != null && (row.value < 0 || row.value > 99999.9)
      return <div key={row.sport} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-1.5 sm:grid-cols-[1fr_7rem_8rem]">
        <span className="col-span-2 text-sm font-medium sm:col-span-1">{name}</span>
        <Input aria-label={name + " weekly target"} type="number" inputMode="decimal" min={0} max={99999.9} step="any"
          placeholder="Optional" value={row.value ?? ""} aria-invalid={invalid} className="min-w-0 tabular-nums"
          onChange={e => onChange({ ...row, value: e.target.value ? Number(e.target.value) : null })} />
        <MetricSelect sport={row.sport} value={row.metric} label={name + " weekly unit"}
          onChange={metric => onChange({ ...row, metric })} />
        {invalid && <p className="col-span-full text-xs text-destructive">Enter a value from 0 to 99,999.9.</p>}
      </div>
    })}
    <label className="flex items-center justify-between gap-3 pt-1 text-xs text-muted-foreground">Speed / wk
      <Input className="w-28" type="number" min={0} max={100} step={1} placeholder="Optional" value={speed ?? ""}
        onChange={e => onSpeed(e.target.value ? Number(e.target.value) : null)} />
    </label>
  </div>
}

export function QuickFill({ sport, initial, single, apply }: {
  sport: Sport; initial?: Unit; single: boolean; apply: (start: number, peak: number, metric: Unit) => void
}) {
  const name = sportNames[sport]
  const [metric, setMetric] = useState(initial ?? defaultMetric(sport))
  const [start, setStart] = useState("")
  const [peak, setPeak] = useState("")
  const [announcement, setAnnouncement] = useState("")
  const valid = (value: string) => value !== "" && Number(value) >= 0 && Number(value) <= 99999.9
  return <div className="space-y-2 border-t pt-3 first:border-0 first:pt-0">
    <div className="flex items-center justify-between gap-2">
      <p className="flex items-center gap-2 text-sm font-semibold"><TrendingUp className="size-4 text-muted-foreground" />{name}</p>
      <MetricSelect sport={sport} value={metric} label={name + " quick fill unit"} onChange={setMetric} />
    </div>
    <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
      <label className="min-w-0 space-y-1 text-xs text-muted-foreground">Start / wk
        <Input type="number" aria-label={name + " starting value"} min={0} max={99999.9} step="any"
          placeholder="Start" value={start} onChange={e => setStart(e.target.value)} />
      </label>
      <label className="min-w-0 space-y-1 text-xs text-muted-foreground">Peak / wk
        <Input type="number" aria-label={name + " peak value"} min={0} max={99999.9} step="any"
          placeholder={single ? "Optional" : "Peak"} value={peak} onChange={e => setPeak(e.target.value)} />
      </label>
      <Button variant="outline" className="col-span-2 sm:col-span-1" aria-label={"Quick fill " + name}
        disabled={!valid(start) || !(valid(peak) || (single && !peak))}
        onClick={() => {
          apply(Number(start), Number(peak || start), metric)
          setAnnouncement(name + " targets updated in " + unitNames[metric] + ".")
        }}>Quick fill</Button>
    </div>
    <span role="status" className="sr-only">{announcement}</span>
  </div>
}
