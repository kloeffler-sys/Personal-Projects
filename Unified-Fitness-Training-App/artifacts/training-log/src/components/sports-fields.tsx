import { sportSessions, sportTypes, type SportsDetails } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { selectStyle } from "@/workout/shared"

type Props = {
  value: SportsDetails
  onChange: (value: SportsDetails) => void
  optional?: boolean
}

export function SportsFields({ value, onChange, optional = false }: Props) {
  const sportType = value.sportType ?? undefined
  const sportName = value.sportName ?? undefined
  const sportSession = value.sportSession ?? undefined

  return <div className="grid min-w-0 gap-4 text-sm font-medium sm:grid-cols-2">
    <label className="grid min-w-0 gap-2">
      <span>Sport{optional && <span className="text-muted-foreground"> · optional</span>}</span>
      <select aria-label="Sport" aria-required={!optional} className={cn(selectStyle, "w-full min-w-0")}
        value={sportType ?? ""} onChange={event => {
          const selected = sportTypes.find(item => item.value === event.target.value)
          onChange({ sportType: selected?.value, sportName: undefined, sportSession })
        }}>
        <option value="">{optional ? "Any sport" : "Choose a sport"}</option>
        {sportTypes.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    {sportType === "other" && <label className="grid min-w-0 gap-2">Which sport?
      <Input className="h-11" placeholder="Optional" maxLength={40} value={sportName ?? ""}
        onChange={event => onChange({ sportType, sportName: event.target.value.trim() ? event.target.value : undefined, sportSession })} />
    </label>}
    <fieldset className={cn("min-w-0", sportType === "other" && "sm:col-span-2")}>
      <legend className="mb-2">Practice or Game <span className="text-muted-foreground">· optional</span></legend>
      <div className="grid grid-cols-2 gap-2">
        {sportSessions.map(session => <Button key={session} type="button" className="h-11"
          variant={sportSession === session ? "default" : "outline"} aria-pressed={sportSession === session}
          onClick={() => onChange({ sportType, sportName, sportSession: sportSession === session ? undefined : session })}>
          {session === "practice" ? "Practice" : "Game"}
        </Button>)}
      </div>
    </fieldset>
  </div>
}
