import assert from "node:assert/strict"
import test from "node:test"
import { canShare, followerLabel, followerWeek, inviteAddress, needsAddressWarning, progressLabel } from "../src/lib/plan-sharing.ts"
import { weekOf } from "@workspace/planning"

const session = (date, status = "planned") => ({ date, status })
const today = "2026-03-04"

test("Following counts through today plus early completions in one Monday–Sunday week", () => {
  const monday = weekOf(today)
  assert.equal(monday, "2026-03-02")
  const rows = [
    session("2026-03-08", "completed"), session("2026-03-07", "skipped"), session("2026-03-06"),
    session("2026-03-01", "completed"), session("2026-03-09", "completed"),
    session(today), session("2026-03-03", "skipped"), session("2026-03-02", "completed"),
  ]
  const { week, total, done } = followerWeek(rows, monday, today)
  assert.deepEqual(week, [rows[7], rows[6], rows[5], rows[2], rows[1], rows[0]])
  assert.equal(done, 2)
  assert.equal(total, 4)
  assert.equal(followerWeek(rows, weekOf(today, 1, 1), today).total, 1)
  assert.equal(followerWeek(rows, weekOf(today, 1, -1), today).done, 1)
  assert.deepEqual(followerWeek([], monday, today), { week: [], total: 0, done: 0 })
})

test("following uses the viewer’s seven days across shared plans without changing any dates", () => {
  const dates = ["2026-02-28", "2026-03-01", "2026-03-02", "2026-03-07", "2026-03-08", "2026-03-09"]
  const rows = dates.map(date => session(date, "completed"))
  for (const [first, included] of [[6, [0, 1, 2]], [0, [1, 2, 3]], [1, [2, 3, 4]]]) {
    const { week, total, done } = followerWeek(rows, weekOf(today, first), today)
    assert.deepEqual(week, included.map(index => rows[index]))
    assert.equal(total, 3)
    assert.equal(done, 3)
    const next = followerWeek(rows, weekOf(today, first, -1), today)
    assert.deepEqual(next.week[0], rows[included[2] + 1])
  }
  assert.deepEqual(rows.map(s => s.date), dates)
})

test("unlogged sessions are Upcoming through their scheduled date, then Not logged", () => {
  assert.equal(progressLabel(session(today), today), "Upcoming")
  assert.equal(progressLabel(session("2026-03-05"), today), "Upcoming")
  assert.equal(progressLabel(session("2026-03-03"), today), "Not logged")
  assert.equal(progressLabel(session(today, "completed"), today), "Done")
  assert.equal(progressLabel(session("2026-03-05", "skipped"), today), "Skipped")
})

test("only a creator with a start date can share, through the last day inclusive", () => {
  const plan = { startDate: "2026-02-26", totalWeeks: 1, following: null }
  assert.equal(canShare(plan, today), true)
  assert.equal(canShare(plan, "2026-03-05"), false)
  assert.equal(canShare({ ...plan, startDate: null }, today), false)
  assert.equal(canShare({ ...plan, following: { creatorName: "Jo", shareProgress: false } }, today), false)
  assert.equal(canShare({ ...plan, targetDate: "2026-03-03" }, today), false)
  assert.equal(canShare({ ...plan, targetDate: "2026-03-12" }, "2026-03-11"), true)
  assert.equal(followerLabel(1), "1 person follows this plan.")
  assert.equal(followerLabel(3), "3 people follow this plan.")
})

test("invite links retain the deployment path and keep tokens in the fragment", () => {
  const origin = "https://example.invalid:1234"
  for (const base of ["/fitness", "/fitness/"]) {
    const url = new URL(inviteAddress(origin, base, "sample-_"))
    assert.equal(url.origin, origin)
    assert.equal(url.pathname, "/fitness/join")
    assert.equal(url.search, "")
    assert.equal(url.hash, "#sample-_")
  }
  assert.equal(inviteAddress(origin, "/", "sample"), origin + "/join#sample")
})

test("warn on loopback, private and Tailscale addresses without matching public lookalikes", () => {
  for (const host of ["localhost", "127.0.0.1", "127.0.0.2", "192.168.1.100", "10.0.0.1", "172.16.0.1",
    "172.31.255.254", "100.64.0.1", "100.127.0.3", "club.Mac.TS.net.", "[::1]", "[fd12:345::3]", "fe80::1"]) {
    assert.equal(needsAddressWarning(host), true, host)
  }
  for (const host of ["localhost.example.org", "clubs.ts.net.example.org", "10.example.net", "192.169.1.1",
    "172.15.255.255", "172.32.0.1", "100.63.255.255", "100.128.0.1", "clubts.net", "[2001:db8::1]"]) {
    assert.equal(needsAddressWarning(host), false, host)
  }
})
