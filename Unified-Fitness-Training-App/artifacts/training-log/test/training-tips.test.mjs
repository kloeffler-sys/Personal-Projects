import test from "node:test"
import assert from "node:assert/strict"
import { addDays } from "@workspace/planning"
import { trainingTips } from "../src/lib/training-tips.ts"
import { builderTemplate, rankedTemplates } from "../src/lib/plan-recommendations.ts"
import { createTipStore } from "../src/lib/tip-preferences.ts"

const today = "2026-12-31"
const day = n => addDays(today, n)
const profile = { primarySport: "running", focusAreas: ["Endurance"], favoriteModalities: ["running"], trainingDaysPerWeek: 5 }
const template = { key: "half-marathon-build", name: "Half Marathon Build", totalWeeks: 12, focusAreas: ["Endurance"] }
const blank = { today, profile, plans: [], events: [], templates: [template], runs: [], lifts: [], activities: [] }
const session = (n, props = {}) => ({
  id: "s" + n, date: day(n), title: "Road run", sport: "run", status: "planned", ...props,
})
const plan = (sessions = [], props = {}) => ({
  id: 1, name: "Winter", startDate: day(-21), totalWeeks: 10, programming: { sessions }, ...props,
})
const following = { creatorName: "Sam" }
const run = (n, props = {}) => ({ date: day(n), distanceMiles: 8, durationSeconds: 3600, type: "Easy", ...props })
const event = (n, props = {}) => ({ id: 1, name: "River Half", date: day(n), startTime: null, sport: "run", distanceMeters: 21097, ...props })
const runs = [-22, -15, -8, -1].map(n => run(n))
const tips = (changes = {}, hidden) => trainingTips({ ...blank, ...changes }, hidden)
const find = (rule, changes, hidden) => tips(changes, hidden).find(tip => tip.key.split(":")[0] === rule)
const sam = /Check with Sam, who made this plan\./

test("default account stays quiet, including when only a goal, notes or dashboard settings change", () => {
  assert.deepEqual(tips(), [])
  assert.deepEqual(tips({ profile: { ...profile, goalDescription: "Not used", dashboardModalities: ["swimming"] } }), [])
  assert.deepEqual(tips({ activities: [{ date: day(1), notes: "Not used" }] }), [])
})

test("1. Unfinished sessions use the oldest of the previous seven days across both slots", () => {
  const personal = plan([session(-8), session(-7), session(-1), session(0), session(-5, { status: "completed" }),
    session(-6, { status: "skipped" })])
  const joined = plan([session(-1, { id: "another", title: "  ROAD   RUN " })], { id: 2, following })
  const [tip] = tips({ plans: [joined, personal] })
  assert.equal(tip.text, "2 sessions from the past week are still open. Log, link or skip them so your plan matches what you did.")
  assert.equal(tip.action.href, "/calendar?date=" + day(-7))
  assert.equal(tip.expires, day(1))
  assert.deepEqual(tips({ plans: [plan([session(-8), session(0)])] }), [])
  assert.deepEqual(tips({ plans: [plan([session(-1)], { endedOn: day(-2) })] }), [])
  assert.deepEqual(tips({ plans: [plan([session(-1)], { startDate: day(1) })] }), [])
  assert.deepEqual(tips({ plans: [plan([session(-1)], { targetDate: day(-2) })] }), [])
  assert.equal(tips({ plans: [plan([session(-1)], { targetDate: day(-1) })] })[0].key.split(":")[0], "unfinished")
})

test("2. A long run needs four prior runs and a jump strictly above ten percent, within the next seven dates", () => {
  const jump = (distanceMiles, n = 6, options = {}, logged = runs) => find("long-run", {
    plans: [plan([session(n, { distanceMiles, ...options })], { startDate: day(n) })], runs: logged,
  })
  assert.ok(jump(8.81))
  assert.equal(jump(8.8), undefined)
  assert.equal(jump(8.79), undefined)
  assert.equal(jump(12, 7), undefined)
  assert.equal(jump(12, -1), undefined)
  assert.ok(jump(12, 0))
  assert.equal(jump(12, 0, { competition: true }), undefined)
  assert.equal(jump(undefined), undefined)
  assert.equal(jump(12, 0, {}, runs.slice(1)), undefined)
  assert.equal(jump(12, 0, {}, [...runs.slice(1), run(0)]), undefined)
  assert.equal(jump(12, 0, {}, [...runs.slice(1), run(-31)]), undefined)
  assert.ok(jump(12, 0, {}, [...runs.slice(1), run(-30)]))
  assert.equal(jump(12, 1, {}, [...runs.slice(1), run(-30)]), undefined)
  assert.equal(jump(12, 1, {}, [...runs, run(-2, { distanceMiles: null })]), undefined)
  assert.equal(jump(12, 1, {}, [...runs, run(0, { distanceMiles: 11 })]), undefined)
  assert.ok(jump(12, 2, {}, [...runs, run(1, { distanceMiles: 11 })]))
})

test("2. Chooses the largest relative jump and counts other modalities toward the three block minimum", () => {
  const plans = [plan([session(1, { distanceMiles: 10 }), session(2, { distanceMiles: 12 })], { following })]
  const recent = [-1, -6, -7, -13].map(n => run(n))
  assert.deepEqual(tips({ plans, runs: recent }), [])
  const [tip] = tips({ plans, runs: recent, activities: [{ date: day(-14) }] })
  assert.match(tip.text, /^Saturday's 12 mi run is 50% longer.*\(8 mi\)/)
  assert.match(tip.text, sam)
  assert.equal(tip.action.href, "/calendar?date=" + day(2))
  assert.equal(tip.source.year, 2025)
  assert.deepEqual(tips({ plans, runs: recent, activities: [{ date: day(-28) }, { date: day(1) }] }), [])
  assert.equal(tips({ plans, runs: recent, lifts: [{ date: day(-27) }] }).length, 1)
})

test("3. Tomorrow's race uses the preceding week, today's log and a non-overlapping 28-day baseline", () => {
  const past = [-34, -27, -20, -13].map(n => run(n, { distanceMiles: 10 }))
  const check = (distanceMiles, race = event(1), scheduled = []) => find("race-week", {
    runs: [...past, run(-6, { distanceMiles: 3 }), run(0, { distanceMiles }), run(1, { distanceMiles: 99 })],
    plans: [plan(scheduled)], events: [race],
  })
  assert.equal(check(5), undefined)
  assert.equal(check(4.99), undefined)
  assert.equal(check(5.01).text, "You have 8.01 mi in the week before River Half. Your recent average is 10 mi.")
  assert.equal(check(5, event(1, { distanceMeters: 9999 }), [session(0, { distanceMiles: 1 })]), undefined)
  assert.ok(check(5, event(1, { distanceMeters: 10000 }), [session(0, { distanceMiles: 1 })]))
  assert.equal(check(5, event(0)), undefined)
  assert.equal(check(6, event(1, { sport: "cycling" })), undefined)
  assert.equal(check(6, event(1, { distanceMeters: null })), undefined)
  assert.equal(check(6, event(1), [session(0)]), undefined)
  assert.equal(check(5, event(1), [session(0, { status: "completed", distanceMiles: 2 })]), undefined)
  assert.equal(check(6, event(1), [session(1)]).action.href, "/calendar?date=" + day(-6))
})

test("3. Two-week horizon, nearest race only, and a competition in a joined plan without a private event", () => {
  const week = [session(7, { distanceMiles: 4 }), session(8, { distanceMiles: 4 })]
  const check = (events, pending = week) => find("race-week", { runs, events, plans: [plan(pending, { following })] })
  assert.equal(check([event(15)]), undefined)
  assert.equal(check([event(14)], []), undefined)
  assert.equal(check([event(14)], [session(8)]), undefined)
  assert.equal(check([event(14), event(10, { distanceMeters: 5000 })]), undefined)
  assert.equal(check([event(14)]).action.href, "/calendar?date=" + day(7))
  assert.match(check([event(14)]).text, sam)
  const scheduled = session(14, { distanceMiles: 13.1, competition: true, title: "River Half" })
  assert.match(check([], [...week, scheduled]).text, /8 mi in the week before River Half.*average is 8 mi.*Check with Sam/)
  assert.equal(check([event(14, { result: { id: 2 } })], [...week, scheduled]), undefined)
  assert.equal(check([], [...week, { ...scheduled, status: "skipped" }]), undefined)
  assert.equal(check([], [...week, { ...scheduled, distanceMiles: 6 }]), undefined)
})

test("4. Spacing uses end of the earlier session and applies to four endurance sports in either order", () => {
  const pair = (time, first = {}, second = {}, focus = "Power", n = 0) => find("spacing", {
    profile: { ...profile, focusAreas: [focus] },
    plans: [plan([session(n, { title: "Weights", sport: "strength", time: "07:00", durationMinutes: 60, ...first })]),
      plan([session(n, { title: "Endurance", time, ...second })], { id: 2, following })],
  })
  assert.equal(pair("11:00"), undefined)
  assert.equal(pair("11:01"), undefined)
  assert.match(pair("10:59").text, sam)
  assert.ok(pair("10:59", {}, {}, "Speed", 6))
  assert.equal(pair("10:59", {}, {}, "Speed", 7), undefined)
  assert.equal(pair("10:59", {}, {}, "Endurance"), undefined)
  assert.equal(pair("10:59", { durationMinutes: undefined }), undefined)
  assert.equal(pair(undefined), undefined)
  assert.equal(pair("10:59", { competition: true }), undefined)
  assert.equal(pair("10:59", {}, { competition: true }), undefined)
  assert.equal(pair("10:59", {}, { sport: "hiking" }), undefined)
  for (const sport of ["cycling", "swimming", "run", "rowing"]) {
    assert.ok(pair("10:59", {}, { sport }))
    assert.ok(pair("08:00", { sport }, { sport: "strength" }))
  }
})

const eight = Array.from({ length: 8 }, (_, i) => run(-i * 3, { type: i < 5 ? ["Tempo", "Interval", "Race"][i % 3] : "Easy" }))

test("5. Hard running requires eight typed runs, at least 80% typed time and strictly more than half hard", () => {
  const hard = (runs, prefs = {}) => find("intensity", { runs, profile: { ...profile, ...prefs } })
  assert.ok(hard(eight))
  assert.equal(hard(eight.slice(1)), undefined)
  const other = seconds => run(-6, { type: "Other", durationSeconds: seconds })
  assert.ok(hard([...eight, other(7200)]))
  assert.equal(hard([...eight, other(7201)]), undefined)
  assert.equal(hard([...eight, ...Array(10).fill(other(3600))]), undefined)
  assert.equal(hard([...eight, other(0)]), undefined)
  assert.equal(hard([...eight.slice(0, 4), run(-12), ...eight.slice(5)]), undefined)
  assert.equal(hard([...eight, run(-12, { durationSeconds: 7201 })]), undefined)
  assert.ok(hard([...eight, run(-12, { durationSeconds: 7199 })]))
  assert.ok(hard(eight, { primarySport: "general" }))
  assert.equal(hard(eight, { primarySport: "general", focusAreas: [] }), undefined)
  assert.equal(hard(eight).action.href, "/workout?tab=history&sport=run")
})

test("6. Runner or hybrid with eight recent runs, no logged or planned strength", () => {
  const strength = (changes = {}) => find("strength", { runs: eight, ...changes })
  assert.ok(strength())
  assert.equal(strength({ runs: eight.slice(1) }), undefined)
  assert.equal(strength({ profile: { ...profile, primarySport: "strength" } }), undefined)
  assert.ok(strength({ profile: { ...profile, primarySport: "hybrid" } }))
  assert.equal(strength({ lifts: [{ date: day(-27) }] }), undefined)
  assert.ok(strength({ lifts: [{ date: day(-28) }, { date: day(1) }] }))
  const planned = (n, status = "planned") => [plan([session(n, { sport: "strength", status })])]
  assert.equal(strength({ plans: planned(0) }), undefined)
  assert.equal(strength({ plans: planned(16) }), undefined)
  assert.ok(strength({ plans: planned(1, "skipped") }))
  assert.ok(strength({ plans: planned(1, "completed") }))
  assert.equal(strength().action.href, "/templates")
})

test("7. Next Monday through Sunday counts days once across slots and skips mobility-only and sauna-only days", () => {
  const next = (numbers, sports = {}) => find("training-days", { plans: [
    plan(numbers.map(n => session(n, { sport: sports[n] ?? "run" })), { following }),
    plan([session(4, { sport: "strength" })], { id: 2 }),
  ] })
  assert.equal(next([3, 4, 5, 6, 7, 8, 11]), undefined)
  assert.equal(next([4, 5, 6, 7, 8, 9, 10], { 5: "mobility", 8: "sauna" }), undefined)
  const tip = next([4, 5, 6, 7, 8, 10])
  assert.match(tip.text, /^Next week has 6 training days. Your profile says 5. Check with Sam/)
  assert.equal(tip.action.href, "/calendar?date=2027-01-04")
  assert.equal(tip.secondary.href, "/profile")
  assert.equal(tip.expires, "2027-01-04")
})

test("the next-week suggestion changes its dates, count, link and dismissal with the saved week start", () => {
  const suggestion = (weekStartsOn, days, hidden) => find("training-days", {
    profile: { ...profile, weekStartsOn }, plans: [plan(days.map(n => session(n)))],
  }, hidden)
  const days = [2, 3, 4, 5, 6, 7, 8]
  assert.equal(suggestion(1, days), undefined)
  const saturday = suggestion(6, days)
  assert.equal(saturday.action.href, "/calendar?date=2027-01-02")
  assert.equal(saturday.expires, "2027-01-02")
  assert.match(saturday.text, /7 training days/)
  const hidden = { [saturday.key]: saturday.expires }
  assert.equal(suggestion(6, days, hidden), undefined)
  const sunday = suggestion(0, days, hidden)
  assert.match(sunday.text, /6 training days/)
  assert.equal(sunday.action.href, "/calendar?date=2027-01-03")
  assert.equal(sunday.expires, "2027-01-03")
  assert.equal(suggestion(0, [...days, 10]).text, sunday.text)
})

test("8. A non-default profile proposes only the highest positive menu match without an active plan or offer", () => {
  const saved = { ...profile, trainingDaysPerWeek: 4 }
  const other = { ...template, name: "Hybrid Athlete", key: "hybrid-athlete", focusAreas: ["Endurance", "Strength"] }
  const match = (input = {}) => find("profile-plan", { profile: saved, templates: [other, template], ...input })
  assert.equal(match({ profile }), undefined)
  assert.equal(match({ profile: { ...saved, primarySport: "general", focusAreas: [] } }), undefined)
  assert.equal(match({ plans: [plan()] }), undefined)
  assert.equal(match({ plans: [plan([], { startDate: day(1), following })] }), undefined)
  assert.ok(match({ plans: [plan([], { endedOn: today })] }))
  assert.ok(match({ plans: [plan([], { targetDate: day(-1) })] }))
  assert.equal(match({ events: [event(14)] }), undefined)
  assert.ok(match({ events: [event(13)] }))
  assert.ok(match({ events: [event(14, { planPromptHidden: true })] }))
  assert.equal(match({ templates: [] }), undefined)
  assert.equal(match().text, "Half Marathon Build matches your profile: Endurance focus, 12 weeks.")
  const params = new URL(match().action.href, "https://example.invalid").searchParams
  assert.equal(builderTemplate([other, template], params), rankedTemplates([other, template], saved)[0])
  params.set("template", "unknown")
  assert.equal(builderTemplate([template], params), undefined)
  params.set("template", template.key)
  params.set("from", "1")
  assert.equal(builderTemplate([template], params), undefined)
})

test("card ordering and limit, dismissal replacement, undo, changed session and 28-day expiry", () => {
  const sessions = [session(-1), session(2, { distanceMiles: 12 })]
  const data = { runs: eight, plans: [plan(sessions)] }
  const [first, second] = tips(data)
  assert.equal(tips(data).length, 2)
  assert.match(first.key, /^unfinished:/)
  assert.match(second.key, /^long-run:/)
  const hidden = { [first.key]: first.expires, [second.key]: second.expires }
  assert.deepEqual(tips(data, hidden).map(t => t.key), ["intensity", "strength"])
  assert.equal(tips({ ...data, plans: [plan([session(2, { distanceMiles: 13 })])] }, hidden)[0].title, second.title)
  delete hidden[first.key]
  assert.equal(tips(data, hidden)[0].key, first.key)
  for (const tip of tips({ runs: eight })) assert.equal(tip.expires, day(28))
  assert.equal(tips({ runs: eight }, { intensity: today })[0].key, "intensity")
})

test("per-athlete tips, disabled state, expiry cleanup, reload, and storage unavailable for the visit", () => {
  const map = new Map()
  const storage = () => ({ getItem: key => map.get(key), setItem: (key, value) => map.set(key, value) })
  const store = createTipStore(storage)
  const prefs = { enabled: false, hidden: { strength: day(28), intensity: day(1) } }
  store.save(1, prefs)
  assert.deepEqual(store.read(1, today), prefs)
  assert.deepEqual(store.read(2, today), { enabled: true, hidden: {} })
  assert.deepEqual(createTipStore(storage).read(1, day(1)), { enabled: false, hidden: { strength: day(28) } })
  assert.ok(!map.get(store.key(1)).includes("intensity"))
  const visit = createTipStore(() => { throw new Error("unavailable") })
  visit.save(1, prefs)
  assert.deepEqual(visit.read(1, today), prefs)
  assert.deepEqual(visit.read(2, today), { enabled: true, hidden: {} })
  assert.deepEqual(visit.read(1, day(28)), { enabled: false, hidden: {} })
})

test("calendar dates survive New Year and northern and southern clock changes, including next Monday on Monday", () => {
  for (const anchor of ["2026-12-31", "2026-03-08", "2026-11-01", "2026-09-27", "2026-04-05", "2027-01-04"]) {
    const shift = n => addDays(anchor, n)
    const monday = 8 - (new Date(anchor).getUTCDay() || 7)
    const appointments = [-7, ...Array.from({ length: 6 }, (_, i) => monday + i)].map(n => session(n, { date: shift(n) }))
    const [open, schedule] = tips({ today: anchor, plans: [plan(appointments, { startDate: shift(-7) })] })
    assert.equal(open.action.href, "/calendar?date=" + shift(-7))
    assert.equal(schedule.action.href, "/calendar?date=" + shift(monday))
  }
})
