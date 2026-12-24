import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { detectWorkout, detectionVersion, normalizeRecording, transientDetection } from "@workspace/devices";

const date = "2026-12-04";
const startTime = date + "T11:00:00Z";
const run = { date, type: "Other", distanceMiles: 3, durationSeconds: 1800 };
const marker = "Imported from Garmin · " + startTime;
const watch = { ...run, notes: marker, typeSource: "import" };
const profile = { trainingDaysPerWeek: 5, focusAreas: ["Endurance"], primarySport: "running", favoriteModalities: ["running"] };
const peak = "profile/heart-rate?today=" + date;
const path = id => "devices/recordings/run/" + id;

function steady(hr = 135, durationSeconds = 1800, cadence = 160) {
  const time = Array.from({ length: 1 + durationSeconds / 5 }, (_, i) => 5 * i);
  return {
    version: 1, stats: { durationSeconds }, splitType: "laps", laps: [],
    readings: {
      time, distance: time.map(t => t * 3), heartRate: time.map(() => hr), speed: time.map(() => 3),
      cadence: time.map(() => cadence), elevation: time.map(() => 5), power: time.map(() => null), breaks: [],
    },
  };
}

// Runs inside the disposable PostgreSQL test. No external connections or real files.
export async function testWorkoutDetection(parent, { pool, api, a, b }) {
  await parent.test("private workout detection", async t => {
    const request = async (path, method = "GET", data, expected = 200, who = b) => {
      const res = await who(path, { method, body: JSON.stringify(data) });
      const body = await res.json();
      assert.equal(res.status, expected, method + " " + path + ": " + (body.error ?? res.status));
      return body;
    };
    const user = (await request("auth/me")).id;
    const query = async (sql, ...params) => (await pool.query(sql, params)).rows;
    const setMax = (maxHeartRate, status) => request("profile", "PUT", { ...profile, maxHeartRate }, status);
    const create = (data = run) => request("runs", "POST", data, 201);
    const edit = ({ id, updatedAt }, body, status) => request("runs/" + id, "PATCH", { updatedAt, ...body }, status);
    const get = id => request("runs/" + id);
    const record = (id, data = steady(), status) => request(path(id) + "/file", "POST", data, status);
    const save = (session, provider) => api.db.transaction(tx => api.deviceLog.saveDeviceActivity(tx, user, provider, session));
    const device = async (provider = "garmin") => {
      const session = { sourceId: randomUUID(), startTime, date, sport: "run", sportLabel: "Running",
        durationSeconds: 1800, distanceMeters: 4828.032 };
      assert.equal(await save(session, provider), "imported");
      const [{ workout_id }] = await query("SELECT workout_id FROM device_activities WHERE user_id=$1 AND activity_key=$2",
        user, session.sourceId);
      return { session, before: await get(workout_id) };
    };
    t.afterEach(async () => {
      for (const table of ["device_activities", "training_plans", "events", "runs", "training_activities", "training_profile"])
        await query("DELETE FROM " + table + " WHERE user_id=$1", user);
    });

    await t.test("maximum is optional, validated, scoped and never assigned from a short spike or a cadence lock", async () => {
      for (const n of [119, 231, 175.5, "190"]) await setMax(n, 400);
      assert.equal((await request("profile")).maxHeartRate, null);
      await request("profile/heart-rate?today=bad", "GET", undefined, 400);
      const first = await create();
      const data = steady(188);
      data.readings.heartRate[5] = 209;
      await record(first.id, data);
      const locked = await record((await create()).id, steady(204, 1800, 203));
      assert.equal(locked.detection.reliable, false);
      for (const d of ["2025-12-03", "2026-12-05"]) await record((await create({ ...run, date: d })).id, steady(214));
      await query("UPDATE workout_recordings SET heart_rate_checked=false, highest_held=NULL, detection=NULL, detection_version=NULL WHERE run_id=$1", first.id);
      assert.deepEqual(await request(peak), { bpm: 188, date });
      assert.deepEqual(await request(peak, "GET", undefined, 200, a), { bpm: null, date: null });
      assert.deepEqual(await query("SELECT highest_held, detection FROM workout_recordings WHERE run_id=$1", first.id),
        [{ highest_held: 188, detection: null }]);
      assert.equal((await request("profile")).maxHeartRate, null);
      for (const n of [120, 230, null]) assert.equal((await setMax(n)).maxHeartRate, n);
    });

    await t.test("missing and changed maximum recheck imported and detected types, Keep is final", async () => {
      const { before } = await device();
      const data = await record(before.id, steady(171));
      assert.deepEqual(data.detection.reasons, ["noMax"]);
      assert.deepEqual(await get(before.id), before);
      await setMax(190);
      const tempo = await get(before.id);
      assert.deepEqual([tempo.type, tempo.typeSource], ["Tempo", "detected"]);
      await setMax(220);
      const easy = await get(before.id);
      assert.deepEqual([easy.type, easy.typeSource], ["Easy", "detected"]);
      const kept = await edit(easy, { type: "Easy", typePicked: true });
      assert.deepEqual([kept.typeSource, kept.typeConfirmed], ["athlete", true]);
      await setMax(190);
      assert.equal((await request(path(before.id))).detection.pattern, "Tempo");
      assert.deepEqual(await get(before.id), kept);
    });

    await t.test("a deliberate max change rechecks imports with an older rules version", async () => {
      const { session, before } = await device();
      await record(before.id, steady(171));
      await query("UPDATE workout_recordings SET detection_version=0 WHERE run_id=$1", before.id);
      await setMax(190);
      const tempo = await get(before.id);
      assert.deepEqual([tempo.type, tempo.typeSource], ["Tempo", "detected"]);
      const chosen = await edit(tempo, { type: "Long Run", typePicked: true });
      assert.equal(await save(session, "garmin"), "existing");
      assert.equal((await request(path(before.id))).detection.pattern, "Tempo");
      assert.deepEqual(await get(before.id), chosen);
    });

    await t.test("chart reduction cannot mask failed full-resolution reliability when the maximum changes", async () => {
      const samples = Array.from({ length: 3600 }, (_, time) => ({
        time, speed: 3, heartRate: time % 3 ? 135 : undefined,
      }));
      const data = normalizeRecording({ sport: "run", samples, stats: {}, laps: [] });
      const detection = transientDetection(data)(null);
      assert.deepEqual(detection.reasons, ["missing"]);
      assert.equal(detectWorkout(data, "run", false, 190).pattern, "Easy");
      const original = await create(watch);
      await record(original.id, { ...data, detection });
      await setMax(190);
      const current = await request(path(original.id));
      assert.equal(current.detection.maxHeartRate, 190);
      assert.equal(current.detection.reliable, false);
      assert.equal(current.detection.drift, undefined);
      assert.deepEqual(await get(original.id), original);
      assert.deepEqual(await request(peak), { bpm: null, date: null });
      const late = await create(watch);
      await record(late.id, { ...data, detection });
      assert.deepEqual(await get(late.id), late);
    });

    await t.test("automatic revision matches the receipt, repeated sync is inert and removing the watch keeps the app type", async () => {
      await setMax(190);
      const { session, before } = await device();
      assert.equal(before.typeSource, "import");
      const saved = await record(before.id);
      const updated = await get(before.id);
      assert.deepEqual(updated, { ...before, type: "Easy", typeSource: "detected", updatedAt: saved.runUpdatedAt });
      assert.equal(saved.runType, "Easy");
      assert.notEqual(before.updatedAt, updated.updatedAt);
      assert.equal(await save(session, "garmin"), "existing");
      assert.equal((await record(before.id, steady(171))).detection.pattern, "Easy");
      assert.deepEqual(await get(before.id), updated);
      const app = await create({ ...run, type: "Tempo" });
      assert.equal(await api.db.transaction(tx => api.deviceLog.recheckWatchCopies(tx, user, "garmin", new Date(date))), 1);
      const [review] = await api.deviceLog.listDeviceReviews(user, "garmin");
      assert.equal(review.pair.edited, false);
      await api.db.transaction(tx => api.deviceLog.resolveDeviceReview(tx, user, "garmin", review.id, { action: "remove_watch" }));
      assert.equal((await request(path(app.id))).detection.pattern, "Easy");
      assert.deepEqual(await get(app.id), app);
    });

    await t.test("notes-only edits keep provenance, explicit Other wins and a simultaneous edit can cross only the automatic revision", async () => {
      await setMax(190);
      const { before } = await device();
      const notes = await edit(before, { type: "Other", notes: "Hills" });
      assert.equal(notes.typeSource, "import");
      const { runUpdatedAt } = await record(before.id);
      const detected = await get(before.id);
      assert.deepEqual(detected, { ...notes, type: "Easy", typeSource: "detected", updatedAt: runUpdatedAt });
      const [receipt] = await query("SELECT workout_updated_at FROM device_activities WHERE user_id=$1 AND workout_id=$2", user, before.id);
      assert.notEqual(receipt.workout_updated_at.toISOString(), detected.updatedAt);
      const saved = await edit(notes, { type: "Other", typePicked: true });
      assert.deepEqual([saved.type, saved.typeSource, saved.typeConfirmed], ["Other", "athlete", true]);
      await edit(notes, { type: "Interval", typePicked: true }, 409);
      await request(path(saved.id));
      assert.deepEqual(await get(saved.id), saved);
      const second = await create(watch);
      const [result, patch] = await Promise.all([record(second.id), edit(second, { type: "Tempo" })]);
      assert.equal(result.detection.pattern, "Easy");
      assert.deepEqual([patch.type, patch.typeSource], ["Tempo", "athlete"]);
      assert.deepEqual(await get(second.id), patch);
      const third = await create(watch);
      await record(third.id);
      const simultaneous = await edit(third, { type: "Other", notes: "Morning" });
      assert.deepEqual([simultaneous.type, simultaneous.typeSource], ["Easy", "detected"]);
    });

    await t.test("manual, protected, race, legacy, Trail, athlete and auto-linked plan types are never replaced", async () => {
      await setMax(190);
      const session = { date, sport: "run", title: "Planned", id: randomUUID(), runType: "Tempo" };
      await query("INSERT INTO training_plans(user_id,name,start_date,programming) VALUES ($1,'Example',$2,$3)",
        user, date, { interval: "weeks", weeks: 1, sessions: [session] });
      const { before } = await device();
      assert.deepEqual([before.typeSource, before.type], ["plan", "Tempo"]);
      const legacy = await create(watch);
      await query("UPDATE runs SET type_source=NULL WHERE id=$1", legacy.id);
      const [{ id }] = await query("INSERT INTO events(user_id,name,date) VALUES ($1,'Meet',$2) RETURNING id", user, date);
      const linked = await create({ ...watch, type: "Race", eventId: id });
      const chosen = await edit(await create(watch), { type: "Other", typePicked: true });
      const manual = await create({ ...run, typeSource: "import" });
      assert.equal(manual.typeSource, "athlete");
      for (const item of [manual, chosen, before, linked, await get(legacy.id), await create({ ...watch, type: "Trail" }),
        await create({ ...watch, typeSource: "plan" }), await create({ ...run, notes: marker })]) {
        assert.equal((await record(item.id)).detection.pattern, "Easy");
        assert.deepEqual(await get(item.id), item);
      }
      await request(path(before.id) + "/file", "POST", steady(177), 404, a);
      await request("runs/" + before.id, "PATCH", { type: "Interval", updatedAt: before.updatedAt, typePicked: true }, 404, a);
      assert.deepEqual(await get(before.id), before);
    });

    await t.test("browser detection checks the current maximum and uses the previous 42 days of the owner's runs", async () => {
      await setMax(190);
      for (let i = 0; i < 5; i++) await create({ ...run, date: "2026-12-01" });
      await create({ ...run, date: "2026-10-22" });
      const foreign = await request("runs", "POST", { ...run, date: "2026-12-01" }, 201, a);
      const series = steady(130, 3600);
      const detection = detectWorkout(series, "run", false, 190);
      const add = () => create({ ...watch, distanceMiles: 6, durationSeconds: 3600 });
      const first = await add();
      assert.equal((await record(first.id, { ...series, detection })).runType, "Easy");
      assert.equal((await a("runs/" + foreign.id, { method: "DELETE" })).status, 204);
      await create({ ...run, date: "2026-10-23" });
      const second = await add();
      assert.equal((await record(second.id, { ...series, detection })).runType, "Long Run");
      const third = await create(watch);
      const stale = detectWorkout(steady(171), "run", false, 220);
      const fresh = await record(third.id, { ...steady(171), detection: stale });
      assert.equal(fresh.runType, "Tempo");
      assert.equal(fresh.detection.maxHeartRate, 190);
      assert.equal("detection" in fresh.recording, false);
      assert.doesNotMatch(JSON.stringify(await request("runs")), /"detection"|"repeats"|"readings"/);
    });

    await t.test("COROS consumes full-resolution analysis before parsing and a failed classification cannot abort sync", async () => {
      await setMax(190);
      const { before, session } = await device("coros");
      const full = api.withAnalysis(steady(), max => detectWorkout(steady(171), "run", false, max));
      await api.db.transaction(tx => api.recordings.saveSyncedRecording(tx, user, session.sourceId, full));
      assert.equal((await get(before.id)).type, "Tempo");
      assert.deepEqual(await request(peak), { bpm: 171, date });
      const broken = await create(watch);
      await query("ALTER TABLE runs ADD CONSTRAINT fail_auto CHECK (id <> " + broken.id + " OR type_source <> 'detected')");
      try {
        const result = await record(broken.id);
        assert.equal(result.status, "ready");
        assert.deepEqual(result.recording, steady());
        assert.equal(result.detection, undefined);
        assert.deepEqual(await get(broken.id), broken);
      } finally {
        await query("ALTER TABLE runs DROP CONSTRAINT fail_auto");
      }
      assert.equal((await request(path(broken.id))).runType, "Easy");
    });

    await t.test("version changes only refresh the card, unlike an unexamined legacy recording", async () => {
      await setMax(190);
      const first = await create(watch);
      await record(first.id);
      const original = await get(first.id);
      await query("UPDATE workout_recordings SET detection_version=0, readings=$1 WHERE run_id=$2", steady(171).readings, first.id);
      const refreshed = await request(path(first.id));
      assert.equal(refreshed.detection.pattern, "Tempo");
      assert.deepEqual(await get(first.id), original);
      const prior = await create(watch);
      await query("INSERT INTO workout_recordings (user_id,run_id,source,state,version,split_type,stats,laps,readings,detection_version) VALUES ($1,$2,'file','ready',1,'laps','{}','[]',$3,0)",
        user, prior.id, steady().readings);
      assert.equal((await request(path(prior.id))).detection.pattern, "Easy");
      assert.deepEqual(await get(prior.id), prior);
      const old = await create(watch);
      await query("INSERT INTO workout_recordings (user_id,run_id,source,state,version,split_type,stats,laps,readings) VALUES ($1,$2,'file','ready',1,'laps','{}','[]',$3)",
        user, old.id, steady().readings);
      assert.deepEqual(await get(old.id), old);
      assert.equal((await request(path(old.id))).runType, "Easy");
      assert.deepEqual(await query("SELECT detection_version FROM workout_recordings WHERE run_id=$1", old.id),
        [{ detection_version: detectionVersion }]);
    });

    await t.test("only recognized intensity labels and bounded detection metadata survive uploads", async () => {
      const item = await create();
      const series = steady();
      const lap = { start: 0, duration: 1800 };
      await record(item.id, { ...series, laps: [{ ...lap, intensity: "invalid" }] }, 400);
      await record(item.id, { ...series, detection: { ...detectWorkout(series, "run", false, null), position: 40 } }, 400);
      const ready = await record(item.id, { ...series, laps: [{ ...lap, intensity: "active" }] });
      assert.equal(ready.recording.laps[0].intensity, "active");
    });
  });
}
