import { Activity, Bike, Dumbbell, Flame, Footprints, Mountain, Waves } from "lucide-react"
import { cn } from "@/lib/utils"
import type { Sport } from "./model"

export const sports = {
  strength: { icon: Dumbbell, tone: "bg-orange-400/10 text-orange-400" },
  run: { icon: Footprints, tone: "bg-blue-400/10 text-blue-400" },
  cycling: { icon: Bike, tone: "bg-lime-400/10 text-lime-400" },
  swimming: { icon: Waves, tone: "bg-cyan-400/10 text-cyan-400" },
  elliptical: { icon: Activity, tone: "bg-violet-400/10 text-violet-400" },
  stairmaster: { icon: Mountain, tone: "bg-amber-400/10 text-amber-400" },
  sauna: { icon: Flame, tone: "bg-rose-400/10 text-rose-400" },
}

export function SportIcon({ sport, className }: { sport: Sport; className?: string }) {
  const { icon: Icon, tone } = sports[sport]
  return <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", tone, className)}>
    <Icon aria-hidden className="size-5" strokeWidth={1.9} />
  </span>
}

export const panel = "rounded-2xl border border-border/85 bg-card"
export const caption = "font-semibold text-[11px] uppercase tracking-[.12em] text-muted-foreground"
export const selectStyle = "h-11 rounded-lg border border-input bg-background px-3 text-sm focus-visible:ring-2 focus-visible:ring-primary"
export const dialogStyle = "w-[calc(100%-2rem)] rounded-2xl border-border bg-card p-5 sm:rounded-2xl sm:p-6"
