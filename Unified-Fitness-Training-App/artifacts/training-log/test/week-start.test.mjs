import assert from "node:assert/strict"
import test from "node:test"
import { addDays } from "@workspace/planning"
import { graphWeeks, timeframe } from "../src/lib/timeframe.ts"
import { weeklyStats } from "../src/lib/activity-stats.ts"
import { paceTrend } from "../src/lib/pace-trend.ts"
import { enduranceTrend } from "../src/lib/endurance-trend.ts"
import { localWeeklyActuals } from "../src/lib/plan-volume.ts"

const today = "2026-12-28"
const logs = [1, 2, 3, 4, 5].map(distanceMiles => ({
  date: addDays(today, distanceMiles - 4), distanceMiles, durationSeconds: distanceMiles * 600,
}))

for (const [firstDay, start, miles, count] of [[6, "2026-12-26", 9, 3], [0, "2026-12-27", 7, 2], [1, today, 4, 1]]) {
  test("Progress uses the same week starting " + start + " for all graphs and queries", () => {
    const range = timeframe("4", today, null, undefined, firstDay).request
    assert.deepEqual(range, { dateFrom: addDays(start, -21), dateTo: today })
    const skeleton = graphWeeks([], 4, today, {}, firstDay)
    assert.equal(skeleton[0].week, range.dateFrom)
    assert.equal(skeleton.at(-1).week, start)
    const runs = logs.map(log => ({ ...log, type: "Easy" }))
    const pace = paceTrend(runs, 4, today, null, true, false, firstDay).weeks.at(-1)
    assert.equal(pace.week, start)
    assert.equal(pace.miles, miles)
    for (const activityType of ["cycling", "swimming"]) {
      const activities = logs.map(log => ({ ...log, activityType, distanceUnit: "mi" }))
      const trend = enduranceTrend(activities, activityType, 4, today, undefined, firstDay).weeks.at(-1)
      const stats = weeklyStats(activities, activityType, 4, today, false, firstDay).weeks.at(-1)
      const volume = localWeeklyActuals(4, today, activities, firstDay).at(-1)
      assert.equal(trend.week, start)
      assert.equal(trend.sessions.length, count)
      assert.equal(stats.week, start)
      assert.equal(stats.distanceMiles, miles)
      assert.equal(volume.week, start)
      assert.equal(volume.miles, miles)
    }
  })
}
