import { Input } from "@/components/ui/input"

export function CarriedWeight({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label className="grid min-w-0 gap-2 text-sm font-medium">Weight carried (lb)
    <Input className="h-11 font-mono text-base tabular-nums" inputMode="decimal" placeholder="Optional"
      name="carriedWeightLbs" value={value} onChange={event => onChange(event.target.value)} />
  </label>
}
