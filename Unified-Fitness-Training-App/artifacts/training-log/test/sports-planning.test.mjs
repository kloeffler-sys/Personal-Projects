import assert from "node:assert/strict"
import test from "node:test"
import {
  allowedMetrics, programmingSchema, sessionSchema, sportsLabel, sportMatches, sportTypes, volumeTargetSchema,
} from "@workspace/planning"
import { changeSessionSport, changeSportsDetails, copyWeek, duplicateSession, plannedDetails } from "../src/lib/plan-days.ts"
import { parsePlanText } from "../src/lib/plan-scan.ts"
import { canLink } from "../src/lib/plan-links.ts"

const game = { sportType: "soccer", sportSession: "game" }
const session = { id: "23940f00-1133-4035-b2bb-294e046ae13a", date: "2027-02-01", sport: "sports", title: "Sports" }

test("Sports labels work for generic plans, named and unnamed sports, practice and games", () => {
  assert.equal(sportsLabel({}), "Sports")
  for (const { value, label } of sportTypes) {
    assert.equal(sportsLabel({ sportType: value }), value === "other" ? "Other sport" : label)
  }
  assert.equal(sportsLabel(game), "Soccer game")
  assert.equal(sportsLabel({ sportType: "rugby", sportSession: "practice", sportName: "Ignored" }), "Rugby practice")
  assert.equal(sportsLabel({ sportType: "other", sportName: " Spikeball ", sportSession: "game" }), "Spikeball game")
})

test("Sports details are optional in plans and can't leak onto other activities", () => {
  const old = { interval: "weeks", weeks: 2, sessions: [{ ...session, sport: "run", title: "Easy" }] }
  assert.deepEqual(programmingSchema.parse(old), old)
  assert.deepEqual(sessionSchema.parse(session), session)
  assert.deepEqual(sessionSchema.parse({ ...old.sessions[0], ...game, sportName: "Discard" }), old.sessions[0])
  assert.deepEqual(sessionSchema.parse({ ...session, ...game, sportName: "Discard" }), { ...session, ...game })
  assert.equal(sessionSchema.parse({ ...session, sportType: "other", sportName: " Touch " }).sportName, "Touch")
  assert.equal(sessionSchema.safeParse({ ...session, sportType: "other", sportName: "x".repeat(41) }).success, false)
  assert.deepEqual(allowedMetrics("sports"), ["sessions", "minutes"])
  assert.equal(sessionSchema.safeParse({ ...session, distanceMiles: 3 }).success, false)
  assert.equal(volumeTargetSchema.safeParse({ sport: "sports", metric: "miles", value: 3 }).success, false)
  assert(sportMatches("sports", "activity", "sports"))
  assert(!sportMatches("sports", "activity", "cycling"))
  assert(canLink({ ...session, ...game }, { sport: "sports", sportType: "basketball", kind: "activity", date: session.date }, session.date))
})

test("automatic Sports titles, edits, duplication, copying and switching activity", () => {
  const soccer = changeSportsDetails(session, { sportType: "soccer" })
  assert.equal(soccer.title, "Soccer")
  const practice = changeSportsDetails(soccer, { sportType: "soccer", sportSession: "practice" })
  assert.equal(practice.title, "Soccer practice")
  assert.equal(changeSportsDetails(practice, game, true).title, "Soccer practice")
  assert.equal(changeSportsDetails({ ...practice, title: "Friday" }, game).title, "Friday")
  const other = changeSportsDetails(practice, { sportType: "other", sportName: "Spikeball", sportSession: "game" })
  assert.equal(plannedDetails({ ...other, durationMinutes: 25 }), "Spikeball game · 25 min")
  assert.deepEqual(changeSessionSport(other, "cycling"), { ...session, sport: "cycling", title: "Bike" })
  assert.deepEqual(duplicateSession([other], session.id, "dup")[1], { ...other, id: "dup" })
  const end = "2027-02-14"
  const result = copyWeek([other], { sourceMonday: session.date, weeks: 1, mode: "add",
    window: { from: session.date, to: end }, planEnd: end, newId: () => "copy" })
  assert.deepEqual(result.sessions[1], { ...other, id: "copy", date: "2027-02-08" })
})

test("scan Sports only as a fallback, preserving duration and avoiding ambiguous matches", () => {
  const parsed = parsePlanText(["Day 1 Soccer practice 90 min", "Day 2 Easy run after soccer",
    "Day 3 Ice hockey game", "Day 4 other exercises", "Day 5 volleyball + tennis"].join("\n"), session.date)
  assert.deepEqual(parsed.sessions.map(s => [s.sport, s.sportType, s.sportSession, s.durationMinutes]), [
    ["sports", "soccer", "practice", 90], ["run", undefined, undefined, undefined], ["sports", "ice-hockey", "game", undefined],
  ])
  assert.equal(parsed.skipped, 2)
})
