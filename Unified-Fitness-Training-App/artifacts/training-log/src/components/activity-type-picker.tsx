import { detailOptions, type ActivityDetail } from "@workspace/planning"
import { selectStyle } from "@/workout/shared"

export function ActivityTypePicker({ sport, value, onChange }: {
  sport: string
  value?: ActivityDetail | null
  onChange: (value: ActivityDetail | null) => void
}) {
  const options = detailOptions(sport)
  if (!options.length) return null
  return <label className="grid min-w-0 gap-2 text-sm font-medium">Type
    <select className={selectStyle + " w-full min-w-0"} aria-label="Type" value={value ?? ""}
      onChange={event => onChange(options.find(option => option.value === event.target.value)?.value ?? null)}>
      <option value="">Any type</option>
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>
}
