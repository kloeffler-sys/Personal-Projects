import { curveMonotoneX, type CurveFactory } from "d3-shape"

type Week = { week: string; target: number | null; projected?: number | null }

export function scheduledDrawing<T extends Week>(points: readonly T[], currentWeek?: string) {
  const index = points.findIndex(p => p.week === currentWeek)
  const current = points[index]
  const prior = points[index - 1]
  // Match the target's incoming slope only on an exact match. Tooltip and
  // dot payloads still use projected, which stays null before this week.
  const hasLeadIn = prior?.target != null && current.projected != null && current.projected === current.target
  const data = points.map((point, i) => ({
    ...point, scheduledPlot: hasLeadIn && i === index - 1 ? prior.target : point.projected,
  }))
  return { data, hasLeadIn }
}

// D3 needs one prior point to determine the tangent at Today. Start the
// visible path at the end of that first segment, keeping every later command.
export const curveAfterLeadIn: CurveFactory = context => {
  let started = false
  function start(x: number, y: number) {
    context.moveTo(x, y)
    started = true
  }
  return curveMonotoneX({
    ...context,
    moveTo(x, y) { if (started) context.moveTo(x, y) },
    // A two-point series (Show plan ahead off) emits a straight segment.
    lineTo(x, y) {
      if (started) context.lineTo(x, y)
      else start(x, y)
    },
    bezierCurveTo(x1, y1, x2, y2, x, y) {
      if (started) context.bezierCurveTo(x1, y1, x2, y2, x, y)
      else start(x, y)
    },
    closePath() { context.closePath() },
  })
}
