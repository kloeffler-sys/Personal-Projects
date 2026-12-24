import { Dot, type DotProps } from "recharts"
import { weekDot } from "@/lib/progress-plot"

// Recharts supplies the index and coordinates. Decide visibility from
// the real series, never from a target borrowed to shape a scheduled line.
export function WeeklyDot({ series, index, cx, cy, stroke, scheduled, radius = 3 }: {
  series: (number | null | undefined)[]; index?: number; scheduled?: boolean; radius?: number
} & Pick<DotProps, "cx" | "cy" | "stroke">) {
  if (index == null || !weekDot(series, index)) return null
  return <Dot cx={cx} cy={cy} r={radius} className="recharts-line-dot"
    stroke={stroke} strokeWidth={scheduled ? 2 : 0} fill={scheduled ? "hsl(var(--card))" : stroke} />
}
