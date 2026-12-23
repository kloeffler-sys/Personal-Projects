import { Input } from "@/components/ui/input"
import type { StairValues } from "@/lib/edit-session"

export function StairFields({ value, onChange }: {
  value: StairValues
  onChange: (next: StairValues) => void
}) {
  const { floorsClimbed, stepsClimbed } = value
  return <div className="grid min-w-0 grid-cols-2 gap-3 text-sm font-medium">
    <label className="grid min-w-0 gap-2">Floors climbed
      <Input className="h-11 font-mono text-base tabular-nums" inputMode="numeric" name="floorsClimbed"
        placeholder="Optional" value={floorsClimbed} onChange={e => onChange({ floorsClimbed: e.target.value, stepsClimbed })} />
    </label>
    <label className="grid min-w-0 gap-2">Steps climbed
      <Input className="h-11 font-mono text-base tabular-nums" inputMode="numeric" name="stepsClimbed"
        placeholder="Optional" value={stepsClimbed} onChange={e => onChange({ floorsClimbed, stepsClimbed: e.target.value })} />
    </label>
  </div>
}
