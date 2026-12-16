import { Layers } from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { sportNames, types, type Sport } from "@/workout/model"
import { SportIcon } from "@/workout/shared"

type Props = { className?: string; options?: readonly Sport[] } & (
  | { includeAll?: false; value: Sport; onValueChange: (sport: Sport) => void }
  | { includeAll: true; value: Sport | "all"; onValueChange: (sport: Sport | "all") => void }
)

export function ActivitySelect(props: Props) {
  const options = props.options ?? types
  function selectActivity(value: string) {
    if (value === "all" && props.includeAll) return props.onValueChange("all")
    const sport = options.find(item => item === value)
    if (sport) props.onValueChange(sport)
  }

  return <Select value={props.value} onValueChange={selectActivity}>
    <SelectTrigger aria-label="Activity" className={cn("h-11 gap-2 rounded-lg bg-card font-semibold", props.className)}>
      <SelectValue />
    </SelectTrigger>
    <SelectContent className="max-h-[min(25rem,var(--radix-select-content-available-height))] rounded-xl">
      {props.includeAll && <SelectItem value="all" className="min-h-11 focus:bg-muted focus:text-foreground">
        <span className="flex items-center gap-2">
          <span className="grid size-7 place-items-center rounded-lg bg-muted text-muted-foreground"><Layers className="size-4" /></span>
          All activities
        </span>
      </SelectItem>}
      {options.map(sport => <SelectItem key={sport} value={sport} textValue={sportNames[sport]}
        className="min-h-11 focus:bg-muted focus:text-foreground">
        <span className="flex items-center gap-2">
          <SportIcon sport={sport} className="size-7 rounded-lg [&>svg]:size-4" />
          {sportNames[sport]}
        </span>
      </SelectItem>)}
    </SelectContent>
  </Select>
}
