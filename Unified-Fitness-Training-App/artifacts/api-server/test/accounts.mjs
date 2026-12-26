import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

const migration = new URL("../../../lib/db/migrations/0007_accounts.sql", import.meta.url);
const parents = ["runs", "lift_sessions", "workout_templates", "training_activities",
  "training_plans", "training_profile", "strava_tokens"];

// Only called with the newly created isolated test database. Reconstruct the
// old table keys from the schema push while retaining actual child references.
export async function testUpgrade(t, pool) {
  await t.test("0007 preserves populated legacy history, ownership and duplicate provider tokens across reruns", async () => {
    const db = await pool.connect();
    try {
      const sql = await readFile(migration, "utf8");
      for (const table of parents) await db.query("ALTER TABLE " + table + " DROP COLUMN user_id");
      await db.query(`
        DROP TABLE calendar_entries, calendar_connections, plan_follow_templates, plan_follows, plan_invites,
          workout_recordings, event_results, events, goals, performance_results, device_downloads, device_activities, device_connections, user_sessions, users;
        ALTER TABLE training_profile ADD COLUMN id integer PRIMARY KEY DEFAULT 1;
        ALTER TABLE strava_tokens ADD CONSTRAINT strava_tokens_athlete_id_unique UNIQUE(athlete_id);
        ALTER TABLE runs ADD CONSTRAINT runs_strava_id_unique UNIQUE(strava_id);
        CREATE UNIQUE INDEX runs_client_session_id_idx ON runs(client_session_id);
        CREATE UNIQUE INDEX lift_sessions_client_session_id_idx ON lift_sessions(client_session_id);
        CREATE UNIQUE INDEX training_activities_client_session_id_idx ON training_activities(client_session_id);
        INSERT INTO runs(date, distance_miles, duration_seconds, strava_id) VALUES ('2026-01-01',2,800,'100');
        INSERT INTO lift_sessions(date, name) VALUES ('2026-01-02','Legacy');
        INSERT INTO exercises(session_id,exercise_name,order_index) SELECT id,'Press',0 FROM lift_sessions;
        INSERT INTO lift_sets(exercise_id,set_number,weight_lbs,reps) SELECT id,1,45,10 FROM exercises;
        INSERT INTO workout_templates(name) VALUES ('Legacy template');
        INSERT INTO training_activities(date,activity_type,duration_minutes) VALUES ('2026-01-03','swimming',16);
        INSERT INTO training_plans(name) VALUES ('Legacy plan');
        INSERT INTO training_profile(display_name) VALUES ('Original athlete');
        INSERT INTO strava_tokens(athlete_id,access_token,refresh_token,expires_at) VALUES
          (78,'fixture1','fixture1',1),(79,'fixture2','fixture2',2);
        SET uft.bootstrap_email = 'Owner@Example.TEST';
      `);
      await db.query(sql);
      await db.query(sql);
      const owners = (await db.query("SELECT id,email,password_hash FROM users")).rows;
      assert.equal(owners.length, 1);
      assert.equal(owners[0].email, "owner@example.test");
      assert.equal(owners[0].password_hash, null);
      for (const table of [...parents, "strava_tokens_legacy"]) {
        assert.deepEqual((await db.query("SELECT user_id FROM " + table)).rows, [{ user_id: owners[0].id }], table);
      }
      assert.equal((await db.query("SELECT reps FROM lift_sets")).rows[0].reps, 10);
      assert.equal((await db.query("SELECT athlete_id FROM strava_tokens")).rows[0].athlete_id, 79);
      assert.equal((await db.query("SELECT athlete_id FROM strava_tokens_legacy")).rows[0].athlete_id, 78);
    } finally {
      db.release();
    }
  });

  await t.test("0008 defaults existing lifts and timed activities to ordinary workouts and is safe to repeat", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0008_competition_flag.sql", import.meta.url), "utf8");
    const tables = ["lift_sessions", "training_activities"];
    for (const table of tables) await pool.query("ALTER TABLE " + table + " DROP COLUMN competition");
    await pool.query(sql);
    for (const table of tables) {
      assert.deepEqual((await pool.query("SELECT competition FROM " + table)).rows, [{ competition: false }]);
    }
    await pool.query("UPDATE lift_sessions SET competition = TRUE");
    await pool.query(sql);
    assert.equal((await pool.query("SELECT competition FROM lift_sessions")).rows[0].competition, true);
  });

  await t.test("0009 adds nullable sport details without rewriting existing activities on either run", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0009_sports_activities.sql", import.meta.url), "utf8");
    await pool.query("ALTER TABLE training_activities DROP COLUMN sport_type, DROP COLUMN sport_name, DROP COLUMN sport_session");
    const read = async () => (await pool.query("SELECT * FROM training_activities ORDER BY id")).rows;
    const original = await read();
    assert.equal(original[0].activity_type, "swimming");
    const expected = original.map(row => ({ ...row, sport_type: null, sport_name: null, sport_session: null }));
    await pool.query(sql);
    assert.deepEqual(await read(), expected);
    await pool.query(sql);
    assert.deepEqual(await read(), expected);
  });

  await t.test("0010 preserves existing activities and adds nullable StairMaster counts on both runs", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0010_stair_climbing.sql", import.meta.url), "utf8");
    await pool.query("ALTER TABLE training_activities DROP COLUMN floors_climbed, DROP COLUMN steps_climbed");
    await pool.query(`
      INSERT INTO training_activities(user_id,date,activity_type,duration_minutes,distance_miles)
      SELECT id,'2026-01-04','stairmaster',25,1.25 FROM users
    `);
    const read = async () => (await pool.query("SELECT * FROM training_activities ORDER BY id")).rows;
    const original = await read();
    assert.deepEqual(original.map(row => row.activity_type), ["swimming", "stairmaster"]);
    const expected = original.map(row => ({ ...row, floors_climbed: null, steps_climbed: null }));
    await pool.query(sql);
    assert.deepEqual(await read(), expected);
    await pool.query(sql);
    assert.deepEqual(await read(), expected);
  });

  await t.test("0011 keeps every old distance and leaves the new fields blank on both runs", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0011_cross_training.sql", import.meta.url), "utf8");
    await pool.query(`
      ALTER TABLE training_activities DROP COLUMN activity_detail, DROP COLUMN carried_weight_lbs,
        ALTER COLUMN distance_miles TYPE numeric(8,2);
      INSERT INTO training_activities(user_id,date,activity_type,duration_minutes,distance_miles)
      SELECT id,'2026-01-05','cycling',60,miles FROM users CROSS JOIN (VALUES (0), (0.01), (999999.99)) d(miles)
    `);
    // Compare numeric values, not the trailing zeroes returned by the Postgres driver.
    const read = async () => (await pool.query("SELECT *, distance_miles::float8 AS distance_miles FROM training_activities ORDER BY id")).rows;
    const original = await read();
    assert.deepEqual(original.map(row => row.distance_miles), [null, 1.25, 0, 0.01, 999999.99]);
    const expected = original.map(row => ({ ...row, activity_detail: null, carried_weight_lbs: null }));
    for (let i = 0; i < 2; i++) {
      await pool.query(sql);
      assert.deepEqual(await read(), expected);
    }
  });
  await t.test("0012 installs twice without changing accounts or existing workouts", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0012_device_sync.sql", import.meta.url), "utf8");
    const snapshot = async () => (await pool.query("SELECT * FROM training_activities ORDER BY id")).rows;
    const original = await snapshot();
    await pool.query(sql);
    await pool.query(sql);
    assert.deepEqual(await snapshot(), original);
  });

  await t.test("0013 preserves legacy miles and existing goals and results on rerun", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0013_goals.sql", import.meta.url), "utf8");
    await pool.query("ALTER TABLE training_activities DROP COLUMN distance_unit");
    const rows = async table => (await pool.query("SELECT * FROM " + table + " ORDER BY id")).rows;
    const original = await rows("training_activities");
    await pool.query(sql);
    const expected = original.map(row => ({ ...row, distance_unit: null }));
    assert.deepEqual(await rows("training_activities"), expected);
    await pool.query(`
      INSERT INTO goals(user_id, sport, metric, target_value, distance_meters)
        SELECT id, 'swimming', 'time', 360, 400 FROM users;
      INSERT INTO performance_results(user_id, sport, metric, value, date, notes)
        SELECT id, 'run', 'distance', 35405.568, '2025-01-01', 'Legacy race' FROM users
    `);
    const goals = await rows("goals");
    const results = await rows("performance_results");
    await pool.query(sql);
    assert.deepEqual(await rows("training_activities"), expected);
    assert.deepEqual(await rows("goals"), goals);
    assert.deepEqual(await rows("performance_results"), results);
  });
  await t.test("0014 reruns without changing private plans, invites, consent or copied templates", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0014_plan_sharing.sql", import.meta.url), "utf8");
    const rows = async table => (await pool.query("SELECT * FROM " + table + " ORDER BY 1")).rows;
    const original = await rows("training_plans");
    await pool.query(sql);
    assert.deepEqual(await rows("training_plans"), original);
    const source = original[0].id;
    const [{ id: user }] = (await pool.query("INSERT INTO users(email,password_hash) VALUES ('migration@example.test','unused') RETURNING id")).rows;
    const [{ id: copy }] = (await pool.query("INSERT INTO training_plans(name,user_id) VALUES ('Copy',$1) RETURNING id", [user])).rows;
    const [{ id: template }] = (await pool.query("INSERT INTO workout_templates(name,user_id) VALUES ('Squat',$1) RETURNING id", [user])).rows;
    await pool.query("INSERT INTO plan_invites(plan_id,token) VALUES ($1,$2)", [source, randomUUID()]);
    const add = "INSERT INTO plan_follows(source_plan_id,copy_plan_id,user_id,joined_on";
    await assert.rejects(pool.query(add + ") VALUES ($1,$2,$3,current_date)", [source, copy, user]), { code: "23502" });
    const [{ id: follow }] = (await pool.query(add + ",share_progress) VALUES ($1,$2,$3,current_date,false) RETURNING id",
      [source, copy, user])).rows;
    await pool.query("INSERT INTO plan_follow_templates(follow_id,source_template_id,template_id) VALUES ($1,999999,$2)", [follow, template]);
    const tables = ["training_plans", "plan_invites", "plan_follows", "plan_follow_templates"];
    const before = await Promise.all(tables.map(rows));
    await pool.query(sql);
    assert.deepEqual(await Promise.all(tables.map(rows)), before);
    await pool.query("DELETE FROM workout_templates WHERE id=$1", [template]);
    assert.equal((await rows("plan_follow_templates"))[0].template_id, null);
    await pool.query("DELETE FROM training_plans WHERE id=$1", [copy]);
    assert.deepEqual(await rows("plan_follows"), []);
    assert.deepEqual(await rows("plan_follow_templates"), []);
    await pool.query("DELETE FROM plan_invites WHERE plan_id=$1", [source]);
    await pool.query("DELETE FROM users WHERE id=$1", [user]);
    assert.deepEqual(await rows("training_plans"), original);
  });

  await t.test("0015 upgrades hand-added results twice without changing them or existing goals", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0015_track_results.sql", import.meta.url), "utf8");
    const rows = async table => (await pool.query("SELECT * FROM " + table + " ORDER BY id")).rows;
    const goals = await rows("goals");
    const manual = await rows("performance_results");
    assert.ok(goals.length && manual.length);
    const expected = manual.map(row => ({ ...row, training_activity_id: null, order_index: null, timing: null }));
    for (let i = 0; i < 2; i++) {
      await pool.query(sql);
      assert.deepEqual(await rows("goals"), goals);
      assert.deepEqual(await rows("performance_results"), expected);
    }
    await assert.rejects(pool.query("UPDATE performance_results SET timing='automatic'"), { code: "23514" });
    const index = await pool.query("SELECT to_regclass('performance_results_training_activity_id_idx') AS name");
    assert.ok(index.rows[0].name);
  });

  await t.test("0016 preserves existing overlapping plans on upgrade and when reapplied", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0016_plan_lifecycle.sql", import.meta.url), "utf8");
    const rows = async () => (await pool.query("SELECT * FROM training_plans ORDER BY id")).rows;
    const original = await rows();
    const owner = original[0].user_id;
    await pool.query("ALTER TABLE training_plans DROP COLUMN IF EXISTS ended_on, DROP COLUMN IF EXISTS for_group");
    const added = await pool.query(`INSERT INTO training_plans (user_id,name,start_date)
      SELECT $1,'Current ' || n,current_date - 7 FROM generate_series(1,3) n RETURNING id`, [owner]);
    const expected = (await rows()).map(row => ({ ...row, ended_on: null, for_group: false }));
    for (let i = 0; i < 2; i++) {
      await pool.query(sql);
      assert.deepEqual(await rows(), expected);
    }
    await pool.query("DELETE FROM training_plans WHERE id = ANY($1::int[])", [added.rows.map(row => row.id)]);
    assert.deepEqual(await rows(), original);
  });

  await t.test("0017 adds indexed events, preserving existing history and saved events on rerun", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0017_events.sql", import.meta.url), "utf8");
    const rows = async table => (await pool.query("SELECT * FROM " + table + " ORDER BY id")).rows;
    const history = () => Promise.all(["training_plans", "runs", "lift_sessions", "training_activities", "goals"].map(rows));
    const before = await history();
    assert.ok(before.every(table => table.length));
    await pool.query(sql);
    assert.deepEqual(await rows("events"), []);
    assert.deepEqual(await history(), before);
    const [{ id }] = (await pool.query("INSERT INTO users(email) VALUES ('event@example.test') RETURNING id")).rows;
    await pool.query("INSERT INTO events(user_id, name, date) VALUES ($1, 'City triathlon', current_date)", [id]);
    await pool.query("UPDATE events SET plan_prompt_hidden = TRUE WHERE user_id=$1", [id]);
    const saved = await rows("events");
    assert.equal(saved[0].plan_prompt_hidden, true);
    await pool.query(sql);
    assert.deepEqual(await rows("events"), saved);
    assert.deepEqual(await history(), before);
    const index = await pool.query("SELECT to_regclass('events_user_id_idx') AS name");
    assert.ok(index.rows[0].name);
    await pool.query("DELETE FROM users WHERE id=$1", [id]);
    assert.deepEqual(await rows("events"), []);
  });

  await t.test("0018 preserves events, goals and reminders on both applications", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0018_event_goals.sql", import.meta.url), "utf8");
    const [{ id }] = (await pool.query("INSERT INTO users(email) VALUES ('event-goal@example.test') RETURNING id")).rows;
    const read = async () => (await pool.query("SELECT * FROM events ORDER BY id")).rows;
    await pool.query(`INSERT INTO events(user_id, name, date, sport, start_time, location, notes, plan_prompt_hidden)
      VALUES ($1, 'City race', current_date, 'run', '07:00', 'Park', 'Early start', TRUE),
             ($1, 'Old meet', current_date - 7, NULL, NULL, NULL, NULL, FALSE)`, [id]);
    const before = await read();
    await pool.query(sql);
    assert.deepEqual(await read(), before.map(row => ({ ...row,
      distance_meters: null, distance_unit: null, goal_time_seconds: null, goal: null })));
    await pool.query(`UPDATE events SET distance_meters=15000, distance_unit='km',
      goal_time_seconds=4500, goal='Negative split' WHERE sport='run'`);
    const saved = await read();
    await pool.query(sql);
    assert.deepEqual(await read(), saved);
    for (const invalid of ["distance_meters=0", "distance_unit='ft'", "distance_unit=NULL",
      "distance_meters=NULL", "goal_time_seconds=0", "goal_time_seconds=360000", "goal=repeat('a',101)"]) {
      await assert.rejects(pool.query("UPDATE events SET " + invalid + " WHERE sport='run'"), { code: "23514" });
    }
    await pool.query("DELETE FROM users WHERE id=$1", [id]);
    assert.deepEqual(await read(), []);
  });

  await t.test("0019 preserves event results on rerun and enforces one workout per event", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0019_event_results.sql", import.meta.url), "utf8");
    const [run] = (await pool.query("SELECT * FROM runs ORDER BY id LIMIT 1")).rows;
    const [event] = (await pool.query("INSERT INTO events(user_id, name, date) VALUES ($1, 'Test', current_date) RETURNING *", [run.user_id])).rows;
    await pool.query(sql);
    await assert.rejects(pool.query("INSERT INTO event_results(event_id) VALUES ($1)", [event.id]), { code: "23514" });
    const link = () => pool.query("INSERT INTO event_results(event_id, run_id) VALUES ($1, $2)", [event.id, run.id]);
    await link();
    await pool.query(sql);
    await assert.rejects(link(), { code: "23505" });
    assert.equal((await pool.query("SELECT * FROM event_results")).rows[0].run_id, run.id);
    await pool.query("DELETE FROM events WHERE id=$1", [event.id]);
    assert.deepEqual((await pool.query("SELECT * FROM event_results")).rows, []);
    assert.deepEqual((await pool.query("SELECT * FROM runs WHERE id=$1", [run.id])).rows, [run]);
  });

  await t.test("0020 preserves existing workouts, receipts and recordings across reruns", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0020_workout_recordings.sql", import.meta.url), "utf8");
    const [run] = (await pool.query("SELECT * FROM runs ORDER BY id LIMIT 1")).rows;
    const args = [run.user_id, run.id];
    const [receipt] = (await pool.query(`INSERT INTO device_activities
      (user_id,provider,activity_key,start_time,state,workout_kind,workout_id)
      VALUES ($1,'garmin','legacy',now(),'imported','run',$2) RETURNING *`, args)).rows;
    await pool.query(sql);
    const read = async () => (await pool.query("SELECT * FROM device_activities WHERE id=$1", [receipt.id])).rows[0];
    assert.deepEqual(await read(), { ...receipt, recording_failures: 0 });
    await pool.query("UPDATE device_activities SET recording_failures=2 WHERE id=$1", [receipt.id]);
    const fields = "INSERT INTO workout_recordings (user_id, run_id, source, state, version) VALUES ";
    await assert.rejects(pool.query(fields + "($1,NULL,'garmin','none',1)", [run.user_id]), { code: "23514" });
    await assert.rejects(pool.query(fields + "($1,$2,'garmin','ready',1)", args), { code: "23514" });
    await pool.query(fields + "($1,$2,'garmin','none',1)", args);
    const prior = await read();
    await pool.query(sql);
    assert.deepEqual(await read(), prior);
    await assert.rejects(pool.query(fields + "($1,$2,'coros','none',1)", args), { code: "23505" });
    assert.deepEqual((await pool.query("SELECT * FROM runs WHERE id=$1", [run.id])).rows, [run]);
    await pool.query("DELETE FROM workout_recordings WHERE run_id=$1", [run.id]);
    await pool.query("DELETE FROM device_activities WHERE id=$1", [receipt.id]);
  });

  await t.test("0021 backfills only unedited watch imports and preserves a later choice on rerun", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0021_workout_detection.sql", import.meta.url), "utf8");
    await pool.query(`ALTER TABLE runs DROP COLUMN type_source, DROP COLUMN type_confirmed,
      DROP COLUMN detected_from_at, DROP COLUMN detected_from_type;
      ALTER TABLE training_profile DROP COLUMN max_heart_rate;`);
    const [{ user_id }] = (await pool.query("SELECT user_id FROM runs LIMIT 1")).rows;
    const ids = [];
    for (const key of ["new", "edited", "manual", "trail", "editedBeforeSync", "confirmed"]) {
      const [{ id }] = (await pool.query(`INSERT INTO runs(user_id, date, distance_miles, duration_seconds, type, notes)
        VALUES ($1, '2026-12-04', 3, 1800, $2, $3) RETURNING id`,
        [user_id, key === "trail" ? "Trail" : "Other", key === "manual" ? null : "Imported from Garmin · 2026-12-04T11:00:00Z"])).rows;
      ids.push(id);
      if (key === "editedBeforeSync") {
        await pool.query("UPDATE runs SET updated_at = created_at + interval '1 minute' WHERE id=$1", [id]);
      }
      await pool.query(`INSERT INTO device_activities
        (user_id, provider, activity_key, start_time, state, workout_kind, workout_id, workout_updated_at)
        SELECT user_id, 'garmin', $2, '2026-12-04T11:00:00Z', 'imported', 'run', id,
          date_trunc('milliseconds', updated_at) - $3::interval FROM runs WHERE id=$1`,
        [id, key, key === "edited" ? "1 second" : "0 seconds"]);
    }
    const sources = async () => (await pool.query("SELECT type_source FROM runs WHERE id=ANY($1) ORDER BY id", [ids]))
      .rows.map(r => r.type_source);
    await pool.query(sql);
    assert.deepEqual(await sources(), ["import", null, null, null, null, "import"]);
    await pool.query("UPDATE runs SET type_source='athlete', type_confirmed=true WHERE id=$1", [ids.at(-1)]);
    await pool.query(sql);
    assert.deepEqual(await sources(), ["import", null, null, null, null, "athlete"]);
    await assert.rejects(pool.query("UPDATE training_profile SET max_heart_rate=231"), { code: "23514" });
    await pool.query("DELETE FROM device_activities WHERE workout_id=ANY($1)", [ids]);
    await pool.query("DELETE FROM runs WHERE id=ANY($1)", [ids]);
  });

  await t.test("0022 defaults existing profiles to Monday and preserves the choice on rerun", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0022_calendar_week.sql", import.meta.url), "utf8");
    await pool.query("ALTER TABLE training_profile DROP COLUMN week_starts_on");
    const read = async () => (await pool.query("SELECT week_starts_on FROM training_profile")).rows;
    await pool.query(sql);
    assert.deepEqual(await read(), [{ week_starts_on: 1 }]);
    await pool.query("UPDATE training_profile SET week_starts_on = 6");
    await pool.query(sql);
    assert.deepEqual(await read(), [{ week_starts_on: 6 }]);
    await assert.rejects(pool.query("UPDATE training_profile SET week_starts_on = 2"), { code: "23514" });
    await assert.rejects(pool.query("UPDATE training_profile SET week_starts_on = NULL"), { code: "23502" });
    await pool.query("UPDATE training_profile SET week_starts_on = DEFAULT");
  });

  await t.test("0023 preserves existing profiles, watch credentials and calendar records across reruns", async () => {
    const sql = await readFile(new URL("../../../lib/db/migrations/0023_google_calendar.sql", import.meta.url), "utf8");
    const users = (await pool.query("SELECT id FROM users ORDER BY id")).rows;
    const id = users[0].id;
    const read = async table => (await pool.query("SELECT * FROM " + table + " WHERE user_id=$1 ORDER BY 2", [id])).rows;
    await pool.query(`INSERT INTO device_connections (user_id,provider,credentials,sync_from,next_attempt) VALUES
      ($1,'garmin','v1.garmin-fixture',now(),now()),($1,'coros','v1.coros-fixture',now(),now())`, [id]);
    const before = await Promise.all(["training_profile", "device_connections"].map(read));
    await pool.query(sql);
    await pool.query(`INSERT INTO calendar_connections (user_id,credentials,calendar_id,time_zone,status)
      VALUES ($1,'v1.google-fixture','calendar-fixture','Pacific/Auckland','active')`, [id]);
    // A receipt for a deleted plan must remain until Google confirms removal.
    const values = [id, randomUUID(), "a".repeat(64)];
    const save = () => pool.query(`INSERT INTO calendar_entries (user_id,plan_id,session_id,event_id,date,hash)
      VALUES ($1,999999,$2,'abcde','2027-01-01',$3)`, values);
    await save();
    const rows = () => Promise.all(["calendar_connections", "calendar_entries"].map(read));
    const stored = await rows();
    await pool.query(sql);
    assert.deepEqual(await rows(), stored);
    assert.deepEqual(await Promise.all(["training_profile", "device_connections"].map(read)), before);
    assert.deepEqual((await pool.query("SELECT id FROM users ORDER BY id")).rows, users);
    await assert.rejects(save(), { code: "23505" });
    await assert.rejects(pool.query("UPDATE calendar_connections SET status='invalid' WHERE user_id=$1", [id]), { code: "23514" });
    for (const table of ["calendar_entries", "calendar_connections", "device_connections"])
      await pool.query("DELETE FROM " + table + " WHERE user_id=$1", [id]);
  });
}

export async function testAccounts(t, { base, pool, router }) {
  const origin = new URL(base).origin;
  process.env.UFT_APP_ORIGIN = origin;
  const password = randomUUID();
  const claimCode = randomUUID();
  process.env.UFT_BOOTSTRAP_TOKEN = claimCode;
  const account = (email, extra = {}) => ({ email, password, ...extra });
  const client = (cookie = "") => (path, init = {}) => {
    const { headers, ...rest } = init;
    return fetch(base + path, { ...rest, headers: { Origin: origin, "Content-Type": "application/json", ...headers,
      Cookie: [cookie, headers?.cookie].filter(Boolean).join("; "),
    } });
  };
  const guest = client();
  const send = (who, path, data) => who(path, { method: "POST", body: JSON.stringify(data) });
  const session = res => res.headers.get("set-cookie").split(";")[0];
  const create = async email => {
    const result = await send(guest, "auth/signup", account(email));
    assert.equal(result.status, 201);
    return client(session(result));
  };

  await t.test("all resource routes require login, including reads and writes without an Origin", async () => {
    const routes = router.stack.flatMap(layer => layer.handle.stack ?? [])
      .map(layer => layer.route).filter(route => route && !route.path.startsWith("/auth/") &&
        !["/healthz", "/strava/callback", "/devices/coros/callback"].includes(route.path));
    assert.ok(routes.length >= 50);
    for (const route of routes) {
      const path = route.path.slice(1).replace(":provider", "garmin");
      const method = Object.keys(route.methods)[0].toUpperCase();
      const response = await fetch(base + path.replace(/:\w+/g, "1"), { method, redirect: "manual" });
      assert.equal(response.status, 401, method + " " + path);
    }
    assert.equal((await guest("healthz")).status, 200);
    assert.equal((await guest("auth/me")).status, 401);
    assert.equal((await guest("auth/login", { method: "POST", headers: { Origin: "https://untrusted.test" } })).status, 403);
    assert.equal((await fetch(base + "auth/signup", { method: "POST" })).status, 403);
    assert.equal((await guest("devices/coros/callback", { redirect: "manual" })).status, 302);
  });

  await t.test("legacy claim is single-use and restricted to the intended owner", async () => {
    const email = "owner@example.test";
    assert.equal((await send(guest, "auth/signup", account(email))).status, 409);
    assert.equal((await send(guest, "auth/signup", account("stranger@example.test", { claimCode }))).status, 409);
    const claimed = await send(guest, "auth/signup", account(email, { claimCode }));
    assert.equal(claimed.status, 201);
    const owner = client(session(claimed));
    const profile = await (await owner("profile")).json();
    assert.equal(profile.displayName, "Original athlete");
    assert.equal(profile.weekStartsOn, 1);
    assert.equal((await (await owner("runs")).json()).length, 1);
    assert.equal((await send(guest, "auth/signup", account(email, { claimCode }))).status, 409);
    delete process.env.UFT_BOOTSTRAP_TOKEN;
  });

  await t.test("Argon2id, hashed 30-day sessions, rotation, trusted origin, logout and expiry", async () => {
    const email = "login@example.test";
    const res = await send(guest, "auth/signup", account(email.toUpperCase()));
    assert.equal(res.status, 201);
    const user = await res.json();
    assert.deepEqual(Object.keys(user).sort(), ["email", "id"]);
    assert.equal(user.email, email);
    for (const flag of ["HttpOnly", "SameSite=Lax", "Secure", "Max-Age=2592000"]) assert.ok(res.headers.get("set-cookie").includes(flag));
    const row = (await pool.query("SELECT password_hash,token_hash FROM users JOIN user_sessions ON user_id=users.id WHERE email=$1", [email])).rows[0];
    assert.match(row.password_hash, /^\$argon2id\$/);
    assert.notEqual(row.token_hash, session(res).split("=")[1]);
    const first = client(session(res));
    const again = await send(first, "auth/login", account(email));
    assert.equal(again.status, 200);
    assert.notEqual(session(again), session(res));
    assert.equal((await first("auth/me")).status, 401);
    const second = client(session(again));
    assert.deepEqual(await (await second("auth/me")).json(), user);
    // A still-open tab must not save a draft into the next athlete's account.
    const stale = { "X-UFT-Athlete": String(user.id + 1) };
    assert.equal((await second("runs", { method: "POST", headers: stale })).status, 401);
    assert.equal((await second("auth/logout", { method: "POST", headers: stale })).status, 401);
    assert.equal((await second("auth/me")).status, 200);
    assert.equal((await second("runs", { method: "POST", headers: { Origin: "https://another.example" } })).status, 403);
    assert.equal((await send(second, "auth/logout", {})).status, 204);
    assert.equal((await second("dashboard")).status, 401);
    const expiring = client(session(await send(guest, "auth/login", account(email))));
    await pool.query("UPDATE user_sessions SET expires_at=now() - interval '1 minute' WHERE user_id=$1", [user.id]);
    assert.equal((await expiring("profile")).status, 401);
  });

  const a = await create("athlete-a@example.test");
  const b = await create("athlete-b@example.test");
  const c = await create("athlete-c@example.test");
  await pool.query(await readFile(migration, "utf8"));
  assert.equal((await (await a("runs")).json()).length, 0);
  await t.test("rate limits are per normalized email and per IP, shared across login and signup", async () => {
    for (let i = 0; i < 8; ++i) {
      assert.equal((await send(guest, "auth/login", account("LIMIT@example.test"))).status, 401);
    }
    assert.equal((await send(guest, "auth/signup", account("limit@example.test"))).status, 429);
    let result;
    for (let i = 0; i <= 40; i++) {
      result = await send(guest, "auth/signup", { email: "separate" + i + "@example.test" });
      if (result.status === 429) break;
      assert.equal(result.status, 400);
    }
    assert.equal(result.status, 429);
  });
  return { a, b, c };
}
