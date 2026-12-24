import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { importId, logEntry, reviewSessions } from "@workspace/devices";
import { testImportedSwims } from "./swim-units.mjs";

// Called only by active-workouts.test.mjs on its throwaway PostgreSQL database.
export async function testDeviceLog(t, { pool, api }) {
  const { saveDeviceActivity, listDeviceReviews, resolveDeviceReview, recheckWatchCopies } = api.deviceLog;
  const query = async (sql, ...values) => (await pool.query(sql, values)).rows;
  const createUser = async () => (await query("INSERT INTO users(email) VALUES ($1) RETURNING id", randomUUID() + "@example.invalid"))[0].id;
  const me = await createUser(), other = await createUser();
  const date = day => "2026-12-" + String(day).padStart(2, "0");
  const log = (day, options = {}) => ({
    sourceId: randomUUID(), date: date(day), startTime: date(day) + "T10:30:00Z", sport: "run",
    sportLabel: "Running", durationSeconds: 1800, distanceMeters: 4828.032, ...options,
  });
  const save = (session, provider = "garmin", user = me, manual = false) =>
    api.db.transaction(tx => saveDeviceActivity(tx, user, provider, session, undefined, manual));
  const record = (id, source) => api.db.transaction(tx => api.recordings.saveRecording(tx, me, { kind: "run", id }, source, {
    version: 1, splitType: "laps", stats: { averageHeartRate: 131 }, laps: [],
    readings: { time: [0], heartRate: [131], distance: [0], power: [null], speed: [0], cadence: [null], elevation: [null], breaks: [] },
  }));
  const resolve = (id, action, provider = "garmin", user = me) =>
    api.db.transaction(tx => resolveDeviceReview(tx, user, provider, id, action));
  const recheck = since => api.db.transaction(tx => recheckWatchCopies(tx, me, "garmin", new Date(since)));
  const plan = async (day, sport = "run", overrides = {}, user = me) => {
    const session = { date: date(day), sport, title: "Planned", id: randomUUID(), ...overrides };
    const [row] = await query("INSERT INTO training_plans(user_id,name,start_date,programming) VALUES($1,'Sync test',$2,$3) RETURNING id",
      user, date(day), { interval: "weeks", weeks: 1, sessions: [session] });
    return { planId: row.id, sessionId: session.id };
  };
  const link = async target => (await query("SELECT * FROM plan_session_links WHERE plan_id=$1 AND session_id=$2",
    target.planId, target.sessionId))[0];
  const runs = day => query("SELECT * FROM runs WHERE user_id=$1 AND date=$2 ORDER BY id", me, date(day));
  const addRun = async (day, duration = 1800, miles = 3, user = me) =>
    (await query("INSERT INTO runs(user_id,date,duration_seconds,distance_miles) VALUES ($1,$2,$3,$4) RETURNING id",
      user, date(day), duration, miles))[0].id;
  try {
    await testImportedSwims(t, { query, me, log, date, save });
    await t.test("an explicit Track & Jumps watch review keeps time but imports no distance or results", async () => {
      const unknown = log(30, { sport: null, sportLabel: "Other", durationSeconds: 93 });
      assert.equal(await save(unknown, "coros"), "review");
      const [pending] = await listDeviceReviews(me, "coros");
      assert.equal(await resolve(pending.id, { action: "add", sport: "track" }, "coros"), undefined);
      const [saved] = await query("SELECT * FROM training_activities WHERE user_id=$1 AND activity_type='track'", me);
      assert.deepEqual([saved.duration_seconds, saved.duration_minutes, saved.distance_miles, saved.activity_detail], [93, 2, null, null]);
      assert.deepEqual(await query("SELECT id FROM performance_results WHERE training_activity_id=$1", saved.id), []);
    });
    await t.test("watch imports keep edits, remember deletion, and do not repeat a manual or file import", async () => {
      const recorded = log(1);
      assert.equal(await save(recorded), "imported");
      const [first] = await runs(1);
      assert.equal(first.client_session_id, await importId("garmin", recorded));
      await query("UPDATE runs SET type='Tempo',date=$1 WHERE id=$2", date(2), first.id);
      assert.equal(await save(recorded), "existing");
      assert.equal((await runs(2))[0].type, "Tempo");
      await query("DELETE FROM runs WHERE id=$1", first.id);
      assert.equal(await save(recorded), "existing");
      assert.equal((await runs(1)).length, 0);
      assert.equal(await save(recorded, "garmin", other), "imported");

      const device = log(3);
      const [file] = await reviewSessions("garmin", [{ ...device, sourceId: undefined }], []);
      const { body } = logEntry("garmin", file);
      await query("INSERT INTO runs(user_id,client_session_id,date,duration_seconds,distance_miles,notes) VALUES($1,$2,$3,$4,4,$5)",
        me, body.clientSessionId, date(4), body.durationSeconds, body.notes);
      assert.equal(await save(device), "existing");
      const [receipt] = await query("SELECT imported_at FROM device_activities WHERE user_id=$1 AND activity_key=$2", me, device.sourceId);
      assert.equal(receipt.imported_at, null, "A prior file import is not a new goal achievement");
      assert.equal((await runs(3)).length, 0);
      assert.equal(Number((await runs(4))[0].distance_miles), 4);
      const manual = log(5);
      assert.equal(await save(manual, "garmin", me, true), "imported");
      assert.equal(await save(manual), "existing");
      assert.equal((await runs(5)).length, 1);
    });

    await t.test("unclassified and incomplete workouts await a scoped review, with no raw metadata stored", async () => {
      const unknown = log(6, { sport: null, sportLabel: "training", location: "private", gps: [1, 2] });
      const missing = log(7, { distanceMeters: 0 });
      const sports = log(8, { sport: "sports", sportLabel: "teamSport" });
      for (const row of [unknown, missing, sports]) assert.equal(await save(row), "review");
      const [team, noMiles, pending] = await listDeviceReviews(me, "garmin");
      assert.deepEqual([team.reason, noMiles.reason, pending.reason], ["choose_activity", "no_distance", "choose_activity"]);
      const [{ summary }] = await query("SELECT summary FROM device_activities WHERE id=$1", pending.id);
      assert.equal("location" in summary || "gps" in summary, false);
      assert.deepEqual(await listDeviceReviews(other, "garmin"), []);
      assert.equal((await resolve(team.id, { action: "dismiss" }, "garmin", other)).status, 404);
      assert.equal((await resolve(noMiles.id, { action: "add", sport: "run" })).status, 400);
      assert.equal(await resolve(noMiles.id, { action: "add", sport: "run", distanceMiles: 2.25 }), undefined);
      assert.equal(Number((await runs(7))[0].distance_miles), 2.25);
      assert.equal(await resolve(team.id, { action: "dismiss" }), undefined);
      assert.equal(await save(sports), "existing");
      assert.equal(await resolve(pending.id, { action: "add", sport: "mobility", activityDetail: "yoga" }), undefined);
      const [yoga] = await query("SELECT * FROM training_activities WHERE user_id=$1 AND date=$2", me, date(6));
      assert.equal(yoga.activity_detail, "yoga");
      assert.equal(yoga.distance_miles, null);
      assert.deepEqual(await listDeviceReviews(me, "garmin"), []);
    });

    await t.test("concurrent Garmin and COROS copies get one review while later starts are distinct", async () => {
      const session = log(9);
      const results = await Promise.all([save(session), save(session, "coros")]);
      assert.deepEqual(results.sort(), ["imported", "review"]);
      const [pending] = [...await listDeviceReviews(me, "garmin"), ...await listDeviceReviews(me, "coros")];
      assert.equal(pending.reason, "possible_duplicate");
      assert.equal((await runs(9)).length, 1);
      await resolve(pending.id, { action: "dismiss" }, pending.provider);
      assert.equal(await save(log(9, { startTime: date(9) + "T10:41:00Z" })), "imported");
      assert.equal((await runs(9)).length, 2);
      await addRun(10, 1720, 3.1);
      assert.equal(await save(log(10)), "review");
      const [duplicate] = await listDeviceReviews(me, "garmin");
      await resolve(duplicate.id, { action: "add", sport: "run" });
      assert.equal((await runs(10)).length, 2);
    });

    await t.test("only a single unambiguous open plan links, and an unlink survives later syncs", async () => {
      const tempo = await plan(11, "run", { runType: "Tempo" });
      await plan(11, "run", {}, other);
      await addRun(11, 1800, 3, other);
      const run = log(11);
      await save(run);
      const [saved] = await runs(11);
      assert.equal(saved.type, "Tempo");
      assert.equal((await link(tempo)).run_id, saved.id);
      await query("DELETE FROM plan_session_links WHERE plan_id=$1", tempo.planId);
      await save(run);
      assert.equal(await link(tempo), undefined);

      const one = await plan(12), two = await plan(12);
      await save(log(12));
      assert.equal(await link(one), undefined);
      assert.equal(await link(two), undefined);
      const skipped = await plan(13);
      await query("INSERT INTO plan_session_links(plan_id,session_id,status) VALUES($1,$2,'skipped')", skipped.planId, skipped.sessionId);
      await save(log(13));
      assert.equal((await link(skipped)).status, "skipped");
      const completed = await plan(14);
      const previous = await addRun(14, 900);
      await query("INSERT INTO plan_session_links(plan_id,session_id,status,run_id) VALUES($1,$2,'completed',$3)",
        completed.planId, completed.sessionId, previous);
      await save(log(14));
      assert.equal((await link(completed)).run_id, previous);
      const unclear = await plan(15);
      await addRun(15, 4000);
      await save(log(15));
      assert.equal(await link(unclear), undefined);
      const ride = await plan(16, "cycling");
      await save(log(16, { sport: "cycling", sportLabel: "cycling" }));
      assert.ok((await link(ride)).training_activity_id);
      const lift = await plan(17, "strength");
      await save(log(17, { sport: "strength", sportLabel: "strength" }));
      assert.equal(await link(lift), undefined);
    });

    await t.test("app-first lifts wait, watch-first lifts can be kept, and old pairs stay out of review", async () => {
      const lift = day => log(day, { sport: "strength", sportLabel: "strength", durationSeconds: 590 });
      const addLift = day => query("INSERT INTO lift_sessions(user_id,date,duration_seconds,name) VALUES($1,$2,700,'App lift')", me, date(day));
      await addLift(18);
      assert.equal(await save(lift(18)), "review");
      const [first] = await listDeviceReviews(me, "garmin");
      assert.equal(first.reason, "possible_duplicate");
      await resolve(first.id, { action: "dismiss" });
      await save(lift(19));
      await addLift(19);
      assert.equal(await recheck(date(20)), 0);
      assert.equal(await recheck(date(18)), 1);
      const [pair] = await listDeviceReviews(me, "garmin");
      assert.deepEqual(pair.pair, { edited: false, otherLabel: "App lift" });
      assert.equal(await resolve(pair.id, { action: "keep_both" }), undefined);
      assert.equal(await recheck(date(18)), 0);
      assert.equal((await query("SELECT id FROM lift_sessions WHERE user_id=$1 AND date=$2", me, date(19))).length, 2);
    });

    await t.test("watch-first edits are flagged and removing the watch copy transfers its plan link once", async () => {
      const target = await plan(20, "run", { competition: true });
      const watch = log(20);
      await save(watch);
      const [first] = await runs(20);
      assert.equal(first.type, "Race");
      assert.equal((await link(target)).run_id, first.id);
      const appId = await addRun(20);
      await record(first.id, "garmin");
      assert.equal(await recheck(date(20)), 1);
      await query("UPDATE runs SET updated_at=updated_at+interval '1 second' WHERE id=$1", first.id);
      const [pair] = await listDeviceReviews(me, "garmin");
      assert.equal(pair.pair.edited, true);
      assert.equal((await resolve(pair.id, { action: "remove_watch" }, "garmin", other)).status, 404);
      assert.equal((await resolve(pair.id, { action: "remove_watch" })).status, 409);
      assert.equal((await runs(20)).length, 2);
      assert.equal(await resolve(pair.id, { action: "remove_watch", editedAcknowledged: true }), undefined);
      assert.equal((await link(target)).run_id, appId);
      const moved = await api.recordings.recordingStatus(me, { kind: "run", id: appId });
      assert.equal(moved.provider, "garmin");
      assert.deepEqual(moved.recording.readings.heartRate, [131]);
      assert.equal(await save(watch), "existing");
      assert.deepEqual((await runs(20)).map(row => row.id), [appId]);
    });

    await t.test("removing a watch copy preserves the app workout's existing link", async () => {
      const target = await plan(23);
      await save(log(23));
      assert.equal((await link(target)).run_id, (await runs(23))[0].id);
      const secondTarget = await plan(23);
      const appId = await addRun(23);
      await record((await runs(23))[0].id, "garmin");
      await record(appId, "file");
      await query("INSERT INTO plan_session_links(plan_id,session_id,status,run_id) VALUES($1,$2,'completed',$3)",
        secondTarget.planId, secondTarget.sessionId, appId);
      assert.equal(await recheck(date(23)), 1);
      const [pair] = await listDeviceReviews(me, "garmin");
      assert.equal(await resolve(pair.id, { action: "remove_watch" }), undefined);
      assert.equal(await link(target), undefined);
      assert.equal((await link(secondTarget)).run_id, appId);
      assert.equal((await api.recordings.recordingStatus(me, { kind: "run", id: appId })).provider, "file");
    });

    await t.test("removing either side outside a review retires the pair without deleting the survivor", async () => {
      for (const day of [21, 22]) {
        const watch = log(day);
        await save(watch);
        const [first] = await runs(day);
        const appId = await addRun(day);
        assert.equal(await recheck(date(day)), 1);
        const [pair] = await listDeviceReviews(me, "garmin");
        await query("DELETE FROM runs WHERE id=$1", day === 21 ? appId : first.id);
        assert.deepEqual(await listDeviceReviews(me, "garmin"), []);
        assert.equal((await resolve(pair.id, { action: "remove_watch" })).status, 409);
        assert.equal(await save(watch), "existing");
        assert.deepEqual((await runs(day)).map(r => r.id), [day === 21 ? first.id : appId]);
      }
    });
  } finally {
    for (const table of ["training_plans", "training_activities", "runs", "lift_sessions"]) {
      await query("DELETE FROM " + table + " WHERE user_id = ANY($1)", [me, other]);
    }
    await query("DELETE FROM users WHERE id = ANY($1)", [me, other]);
  }
}
