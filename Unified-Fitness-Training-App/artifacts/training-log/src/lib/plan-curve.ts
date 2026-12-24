import { curveMonotoneX, type CurveFactory } from "d3-shape"

type Week = { week: string; target: number | null; projected?: number | null }

function matches(point: Week | undefined) {
  return point?.projected != null && point.projected === point.target
}

export function scheduledDrawing<T extends Week>(points: readonly T[], currentWeek?: string) {
  const today = points.findIndex(p => p.week === currentWeek)
  // Matching endpoints borrow the adjacent target for their tangent. Keep the
  // real projection intact for regular dots, active dots and tooltip values.
  const data = points.map((point, i) => {
    const leadIn = today >= 0 && i + 1 >= today && matches(points[i + 1])
    const leadOut = matches(points[i - 1])
    const borrow = point.projected == null && point.target != null && (leadIn || leadOut)
    return { ...point, scheduledPlot: borrow ? point.target : point.projected }
  })
  const prior = data[today - 1]
  const hasLeadIn = prior?.scheduledPlot != null && prior.projected == null && matches(points[today])
  const visible = data.filter(p => p.scheduledPlot != null).map(p => p.projected != null)
  return { data, hasLeadIn, curve: scheduledCurve(visible) }
}

// Each distinct week that D3 receives produces one move, straight line or
// cubic ending at that week. Skip commands to borrowed targets and move to the
// next real point, even if a single week serves as both lead-out and lead-in.
function scheduledCurve(visible: boolean[]): CurveFactory {
  return context => {
    let index = 0
    function segment(x: number, y: number, draw: () => void) {
      const i = index++
      if (!visible[i]) return
      if (visible[i - 1]) draw()
      else context.moveTo(x, y)
    }
    return curveMonotoneX({
      ...context,
      moveTo(x, y) { if (visible[index++]) context.moveTo(x, y) },
      lineTo(x, y) { segment(x, y, () => context.lineTo(x, y)) },
      bezierCurveTo(x1, y1, x2, y2, x, y) {
        segment(x, y, () => context.bezierCurveTo(x1, y1, x2, y2, x, y))
      },
      // D3 closes a one-point path. The dot alone marks that week.
      closePath() {},
    })
  }
}
