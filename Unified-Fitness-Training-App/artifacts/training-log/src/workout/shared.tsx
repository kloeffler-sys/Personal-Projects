import { Activity, Backpack, Bike, Dumbbell, Flame, Flower2, Footprints, HeartPulse, Kayak, Mountain, MountainSnow, Volleyball, Waves, Zap } from "lucide-react"
import { sportStyle } from "@/lib/calendar-categories"
import { cn } from "@/lib/utils"
import type { Sport } from "./model"

export const sports = {
  strength: { icon: Dumbbell },
  run: { icon: Footprints },
  track: { icon: Zap },
  cycling: { icon: Bike },
  swimming: { icon: Waves },
  rowing: { icon: Kayak },
  skiing: { icon: MountainSnow },
  hiking: { icon: Backpack },
  elliptical: { icon: Activity },
  stairmaster: { icon: Mountain },
  conditioning: { icon: HeartPulse },
  sports: { icon: Volleyball },
  mobility: { icon: Flower2 },
  sauna: { icon: Flame },
}

export const sportsHint = "Soccer, football, rugby and more"

export function SportIcon({ sport, className }: { sport: Sport; className?: string }) {
  const { icon: Icon } = sports[sport]
  return <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", className)} style={sportStyle(sport)}>
    <Icon aria-hidden className="size-5" strokeWidth={1.9} />
  </span>
}

export const panel = "rounded-2xl border border-border/85 bg-card"
export const caption = "font-semibold text-[11px] uppercase tracking-[.12em] text-muted-foreground"
export const selectStyle = "h-11 rounded-lg border border-input bg-background px-3 text-sm focus-visible:ring-2 focus-visible:ring-primary"
export const dialogStyle = "w-[calc(100%-2rem)] rounded-2xl border-border bg-card p-5 sm:rounded-2xl sm:p-6 [&>button.absolute]:min-h-11 [&>button.absolute]:min-w-11"
