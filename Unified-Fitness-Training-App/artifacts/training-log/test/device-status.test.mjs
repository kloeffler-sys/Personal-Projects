import assert from "node:assert/strict"
import test from "node:test"
import {
  deferWatchRefresh, deviceNotice, deviceStatusSchema, lastChecked, newWatchEntries, reviewAddition, syncToast, syncWait,
} from "../src/lib/device-status.ts"

const now = Date.parse("2026-12-23T18:20:00.000Z")
const at = offset => new Date(now + offset).toISOString()
const watch = {
  provider: "garmin", status: "active", lastAttempt: at(-90_000),
  lastSuccess: at(-90_000), nextAttempt: at(810_000), errorCode: null,
}
const status = { connections: [watch], revision: "r1", reviewCount: 0 }

test("watch status requires ISO dates, valid providers and a nonnegative review count", () => {
  assert.deepEqual(deviceStatusSchema.parse(status), status)
  for (const field of [{ provider: "strava" }, { lastAttempt: "yesterday" }, { status: "unknown" }]) {
    assert.equal(deviceStatusSchema.safeParse({ ...status, connections: [{ ...watch, ...field }] }).success, false)
  }
  assert.equal(deviceStatusSchema.safeParse({ ...status, reviewCount: -1 }).success, false)
})

test("manual and foreground checks share the two-minute cooldown and retry window", () => {
  assert.equal(syncWait({ ...watch, lastAttempt: null }, now), 0)
  assert.equal(syncWait(watch, now), 30_000)
  assert.equal(syncWait(watch, now + 30_000), 0)
  const retry = { ...watch, errorCode: "temporary" }
  assert.equal(syncWait(retry, now), 810_000)
  assert.equal(syncWait(retry, now + 810_000), 0)
  assert.equal(lastChecked(null, now), "Waiting for first check")
  assert.equal(lastChecked(at(-240_000), now), "Last checked 4 min ago")
  assert.equal(lastChecked(at(1_000), now), "Last checked just now")
})

test("one dashboard link prioritizes a broken connection and otherwise sums the queue", () => {
  assert.equal(deviceNotice(), undefined)
  assert.equal(deviceNotice(status), undefined)
  assert.equal(deviceNotice({ ...status, reviewCount: 1 }), "1 watch workout needs review")
  assert.equal(deviceNotice({ ...status, reviewCount: 2 }), "2 watch workouts need review")
  const rejected = { ...watch, status: "needs_reconnect" }
  assert.equal(deviceNotice({ ...status, reviewCount: 3, connections: [rejected] }), "Garmin needs a new key")
  assert.equal(deviceNotice({ ...status, connections: [{ ...rejected, provider: "coros" }] }), "Reconnect COROS")
})

test("one toast summarizes only providers that added workouts", () => {
  const garmin = { provider: "garmin", added: ["strength", "rowing", "cycling"] }
  const coros = { provider: "coros", added: ["5.2 mi run"] }
  const unchanged = { provider: "garmin", added: [] }
  assert.equal(syncToast([]), undefined)
  assert.equal(syncToast([unchanged]), undefined)
  assert.equal(syncToast([unchanged, coros]), "Added from COROS: 5.2 mi run")
  assert.equal(syncToast([garmin]), "Added 3 workouts from Garmin")
  assert.equal(syncToast([garmin, coros]), "Added 4 workouts from Garmin and COROS")
})

test("workouts and open editors defer watch refresh and toasts", () => {
  for (const path of ["/activities/new", "/activities/run/9/edit", "/templates/2", "/profile"]) {
    assert.equal(deferWatchRefresh(path, "", false), true)
  }
  assert.equal(deferWatchRefresh("/progress", "tab=plans&edit=4", false), true)
  assert.equal(deferWatchRefresh("/progress", "tab=running", false), false)
  assert.equal(deferWatchRefresh("/", "", true), true)
  assert.equal(deferWatchRefresh("/", "", false), false)
})

test("deferred sync checks only newly saved watch workouts, never old history or dismissals", () => {
  const run = { source: "run", sourceId: 11, importedAt: 100 }
  const swim = { source: "activity", sourceId: 12, importedAt: 101 }
  const lift = { source: "lift", sourceId: 13, importedAt: 102 }
  const next = deviceStatusSchema.parse({ ...status, latestImportAt: 102, imported: [run, swim, lift] })
  assert.deepEqual(newWatchEntries(status, next), [])
  assert.deepEqual(newWatchEntries({ ...status, latestImportAt: 0 }, next), [run, swim, lift])
  assert.deepEqual(newWatchEntries({ ...status, latestImportAt: 100 }, next), [swim, lift])
  assert.deepEqual(newWatchEntries(next, { ...next, revision: "102/1" }), [])
  assert.equal(deviceStatusSchema.safeParse({ ...next, imported: [{ ...run, source: "result" }] }).success, false)
})

test("sync review sends only the classification and any missing distance", () => {
  const row = { sport: null, name: "Workout", sourceId: "example", durationSeconds: 2000 }
  assert.equal(reviewAddition(row, ""), undefined)
  assert.equal(reviewAddition({ ...row, sport: "sports" }, ""), undefined)
  const soccer = reviewAddition({ ...row, sport: "sports", sportType: "soccer", sportSession: "game" }, "")
  assert.equal(soccer.action, "add")
  assert.equal(soccer.sportSession, "game")
  assert.equal("sourceId" in soccer, false)
  assert.equal("name" in soccer, false)
  assert.equal(reviewAddition({ ...row, sport: "rowing", activityDetail: "yoga" }, ""), undefined)
  assert.equal(reviewAddition({ ...row, sport: "mobility", activityDetail: "yoga" }, "").activityDetail, "yoga")
  const run = { ...row, sport: "run" }
  for (const invalid of ["", "0", "-1", "0.001", "1e9", "100000"]) {
    assert.equal(reviewAddition(run, invalid), undefined)
  }
  assert.equal(reviewAddition(run, "2.51").distanceMiles, 2.51)
  assert.equal(reviewAddition({ ...run, distanceMeters: 1000 }, "2.51").distanceMiles, undefined)
  const track = reviewAddition({ ...row, sport: "track", distanceMeters: 1000 }, "2.51")
  assert.deepEqual([track.action, track.sport, track.distanceMiles], ["add", "track", undefined])
})
