import assert from "node:assert/strict";
import test from "node:test";
import { addDays, plannedDetails } from "@workspace/planning";
import { localDay, scheduledEvents, validTimeZone } from "../src/lib/google-events.ts";

const zone = "America/Chicago";
const today = "2026-12-25";
const session = {
  id: "544327d4-bb6d-4378-872d-e6bcf862c43c", date: today, time: "07:00",
  sport: "run", runType: "Easy", title: "Lake loop", distanceMiles: 5, durationMinutes: 50,
};
const row = (fields = {}, plan = {}) => ({
  planId: 12, planName: "Winter training", endedOn: null, shared: false,
  session: { ...session, ...fields }, status: null, ...plan,
});
const entry = (fields, plan, zoneName = zone) => {
  const item = row(fields, plan);
  return scheduledEvents([item], item.session.date, zoneName).events[0];
};

test("Google schedule uses local dates, includes today through day 60 and groups untimed workouts per plan", () => {
  const sessions = [
    row({ date: addDays(today, -1), id: "old" }),
    row({ time: "00:00" }),
    row({ id: "late", date: addDays(today, 61) }),
    row({ id: "day60", date: addDays(today, 60) }, { planId: 24 }),
    row({ id: "skip" }, { status: "skipped" }),
    row({ id: "ended" }, { endedOn: today }),
    row({ id: "done" }, { endedOn: today, status: "completed" }),
    row({}, { planId: 17, shared: true }),
    row({ id: "missing", time: undefined }),
    row({ id: "other", time: undefined }),
    row({ id: "skipped", time: undefined }, { status: "skipped" }),
    row({ id: "outside", time: undefined, date: addDays(today, 61) }),
    row({ id: "shared", time: undefined }, { planId: 17, shared: true }),
  ];
  const { events, missing } = scheduledEvents(sessions, today, zone);
  assert.deepEqual(events.map(e => [e.planId, e.sessionId]), [
    [12, session.id], [24, "day60"], [12, "done"], [17, session.id],
  ]);
  assert.notEqual(events[0].event.id, events[3].event.id);
  assert.deepEqual(missing, [{ planId: 12, count: 2, shared: false }, { planId: 17, count: 1, shared: true }]);
});

test("Google uses exactly the planned fields, the shared details wording, escaped text and default alerts", () => {
  const plan = { planName: "5K <setup> & practice", status: "completed", skipReason: "private" };
  const fields = {
    competition: true, notes: 'A "quote" & <b>text</b>\nNext line', templateId: 5,
    workout: { durationSeconds: 805, heartRate: 156 }, exerciseNames: ["private exercise"],
  };
  const { event } = entry(fields, plan);
  assert.match(event.id, /^[a-v0-9]{5,1024}$/);
  assert.deepEqual(event, {
    id: event.id,
    summary: "Race: Lake loop",
    description: plannedDetails(session) + "\n5K &lt;setup&gt; &amp; practice\nA &quot;quote&quot; &amp; &lt;b&gt;text&lt;/b&gt;\nNext line",
    start: { dateTime: "2026-12-25T07:00:00-06:00", timeZone: zone },
    end: { dateTime: "2026-12-25T07:50:00-06:00", timeZone: zone },
    reminders: { useDefault: true }, transparency: "opaque",
  });
  assert.equal(entry({ competition: true, title: "RACE: 5K" }).event.summary, "RACE: 5K");
  assert.equal(entry({ competition: true, title: "Winter race" }).event.summary, "Winter race");
  assert.equal(entry({ competition: true, title: "Trace Trail" }).event.summary, "Race: Trace Trail");
  assert.equal(entry({ sport: "strength", title: "Lift", templateId: 5, distanceMiles: undefined }).event.description,
    "Strength · 50 min\nWinter training");
});

test("Google IDs survive schedule edits while only outbound fields affect the hash", () => {
  const original = entry();
  for (const changed of [
    entry({ date: "2026-12-26" }), entry({ notes: "New" }), entry({ time: "08:00" }),
    entry({ durationMinutes: 55 }), entry({ title: "New" }), entry({ runType: "Tempo" }),
    entry({}, { planName: "New" }), entry({}, {}, "America/Denver"),
  ]) {
    assert.equal(changed.event.id, original.event.id);
    assert.notEqual(changed.hash, original.hash);
  }
  assert.deepEqual(entry({ id: session.id.toUpperCase() }, { status: "completed" }), original);
  assert.equal(entry({ templateId: 8, workout: { distanceMiles: 5.5 } }).hash, original.hash);
});

test("Google local dates use the saved clock even when the server is in UTC", () => {
  const now = new Date("2026-12-31T11:30:00Z");
  assert.equal(localDay(now, "UTC"), "2026-12-31");
  assert.equal(localDay(now, "Pacific/Auckland"), "2027-01-01");
  assert.equal(localDay(new Date("2027-01-01T00:30:00Z"), zone), "2026-12-31");
  for (const name of ["Pacific/Auckland", zone, "UTC", "Asia/Kathmandu", "Etc/UTC"]) assert.ok(validTimeZone(name));
  for (const name of [null, undefined, 16, "", "Mars/Olympus", "+06:00", "PST", " Chicago ", "UTC\n"]) {
    assert.equal(validTimeZone(name), false);
  }
  const { event } = entry({ time: "23:45", durationMinutes: undefined }, {}, "Asia/Kathmandu");
  assert.equal(event.start.dateTime, "2026-12-25T23:45:00+05:45");
  assert.equal(event.end.dateTime, "2026-12-26T00:45:00+05:45");
});

test("Google times retain elapsed minutes across both clock changes, including skipped and repeated start hours", () => {
  for (const [date, time, from, to] of [
    ["2026-03-08", "01:30", "01:30:00-06:00", "03:30:00-05:00"],
    ["2026-03-08", "02:30", "03:30:00-05:00", "04:30:00-05:00"],
    ["2026-03-08", "08:20", "08:20:00-05:00", "09:20:00-05:00"],
    ["2026-11-01", "01:30", "01:30:00-05:00", "01:30:00-06:00"],
    ["2026-11-01", "08:20", "08:20:00-06:00", "09:20:00-06:00"],
  ]) {
    const { event } = entry({ date, time, durationMinutes: 60 });
    assert.equal(event.start.dateTime, date + "T" + from);
    assert.equal(event.end.dateTime, date + "T" + to);
    assert.equal(Date.parse(event.end.dateTime) - Date.parse(event.start.dateTime), 3600000);
  }
});
