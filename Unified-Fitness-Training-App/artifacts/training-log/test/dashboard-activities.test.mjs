import assert from "node:assert/strict"
import test from "node:test"
import { activityProgress, activityRange } from "../src/lib/dashboard-activities.ts"

function entry(date, activityType, durationSeconds, durationMinutes = 1) {
  return { date, activityType, durationSeconds, durationMinutes }
}

test("the activity window includes 26 local Mondays and excludes tomorrow and older weeks", () => {
  const today = "2026-12-15"
  assert.deepEqual(activityRange(today), { dateFrom: "2026-06-22", dateTo: today })
  const { cycling } = activityProgress([
    entry("2026-06-21", "cycling", 900),
    entry("2026-06-22", "cycling", 60),
    entry("2026-12-13", "cycling", 120),
    entry("2026-12-14", "cycling", 180),
    entry("2026-12-16", "cycling", 3600),
  ], today)
  assert.equal(cycling.weeks.length, 26)
  assert.deepEqual(cycling.weeks[0], { week: "2026-06-22", minutes: 1 })
  assert.deepEqual(cycling.weeks.slice(-2), [
    { week: "2026-12-07", minutes: 2 }, { week: "2026-12-14", minutes: 3 },
  ])
  assert.equal(cycling.secondsThisMonth, 300)
  assert.equal(cycling.sessionsThisMonth, 2)
  assert.equal(cycling.sessionsThisWeek, 1)
})

test("summary periods stay independent where a Monday week crosses a year boundary", () => {
  const progress = activityProgress([
    entry("2026-12-31", "swimming", 70),
    entry("2027-01-01", "swimming", 20),
    entry("2027-01-03", "swimming", null, 30),
    entry("2027-01-03", "sauna", 600),
    entry("2027-01-04", "swimming", 120),
  ], "2027-01-03")
  assert.deepEqual(progress.swimming.weeks.at(-1), { week: "2026-12-28", minutes: 31.5 })
  assert.equal(progress.swimming.secondsThisWeek, 1890)
  assert.equal(progress.swimming.sessionsThisWeek, 3)
  assert.equal(progress.swimming.secondsThisMonth, 1820)
  assert.equal(progress.swimming.sessionsThisMonth, 2)
  assert.equal(progress.sauna.weeks.at(-1).minutes, 10)
  assert.ok(progress.elliptical.weeks.every(week => week.minutes === 0))
})

test("the spring and fall clock changes keep Sunday sessions in the preceding week", () => {
  for (const [sunday, monday] of [["2026-03-08", "2026-03-09"], ["2026-11-01", "2026-11-02"]]) {
    const progress = activityProgress([entry(sunday, "stairmaster", 75), entry(monday, "elliptical", 150)], monday)
    assert.equal(progress.stairmaster.weeks.at(-2).minutes, 1.25)
    assert.equal(progress.stairmaster.secondsThisWeek, 0)
    assert.equal(progress.elliptical.weeks.at(-1).week, monday)
    assert.equal(progress.elliptical.weeks.at(-1).minutes, 2.5)
  }
})
