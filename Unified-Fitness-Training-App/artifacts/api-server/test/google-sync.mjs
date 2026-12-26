import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const start = Date.parse("2026-01-01T12:30:00Z"); // Already Jan 2 in Auckland.
const day = days => new Date(start + (1 + days) * 86400000).toISOString().slice(0, 10);
const session = (offset = 0, time = "08:30") => ({
  id: randomUUID(), sport: "run", runType: "Easy", date: day(offset), time,
  title: "Private workout", notes: "Private notes",
});
const failure = (status, reason = "fixture", retry) => Response.json({
  error: { message: "Private provider error", errors: [{ reason }] },
}, { status, headers: retry ? { "Retry-After": String(retry) } : {} });

// Strict fake. Never fall through to a network request.
function provider(t) {
  const events = new Map(), requests = [], errors = [];
  const fake = { events, requests, errors, missing: false, rejectRefresh: false, refreshes: 0 };
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    if (url.href === "https://oauth2.googleapis.com/revoke") return new Response();
    if (url.href === "https://oauth2.googleapis.com/token") {
      fake.refreshes++;
      assert.equal(init.body.get("refresh_token"), "fixture-refresh");
      if (fake.rejectRefresh) return failure(400);
      return Response.json({ access_token: "new-access", expires_in: 3600 });
    }
    const method = init.method;
    const body = init.body && JSON.parse(init.body);
    const [root, path] = url.href.split("/events");
    assert.equal(root, "https://www.googleapis.com/calendar/v3/calendars/uft");
    requests.push(method);
    if (fake.missing) return failure(404);
    if (method === "GET") {
      assert.equal(path, undefined, "never read Google workouts");
      return Response.json({ id: "uft" });
    }
    assert.equal(url.search, "?sendUpdates=none");
    if (errors.length) return errors.shift();
    const id = method === "POST" ? body.id : url.pathname.split("/").at(-1);
    assert.match(id, /^[0-9a-v]{5,1024}$/);
    if (method === "POST" && events.has(id)) return failure(409);
    if (method === "PUT" && !events.has(id)) return failure(404);
    if (method === "DELETE") {
      if (!events.delete(id)) return failure(410);
    } else {
      assert.equal(body.id, id);
      if (method === "PUT") assert.equal(body.status, "confirmed");
      events.set(id, body);
    }
    if (fake.afterWrite) await fake.afterWrite();
    return new Response(null, { status: 204 });
  });
  return fake;
}

export async function testGoogleSync(parent, { pool, api }) {
  const sql = async (query, ...params) => (await pool.query(query, params)).rows;
  const scenario = (name, run) => parent.test("Google sync – " + name, async t => {
    const fake = provider(t);
    t.mock.property(process, "env", { ...process.env, GOOGLE_CLIENT_ID: "fixture",
      GOOGLE_CLIENT_SECRET: "fixture-secret", UFT_CREDENTIAL_KEY: Buffer.alloc(32, 37).toString("base64") });
    const [owner, other] = (await sql("INSERT INTO users(email) VALUES ($1),($2) RETURNING id",
      randomUUID() + "@test.invalid", randomUUID() + "@test.invalid")).map(x => x.id);
    t.after(async () => {
      for (const table of ["training_plans", "runs"]) await sql("DELETE FROM " + table + " WHERE user_id=ANY($1)", [owner, other]);
      await sql("DELETE FROM users WHERE id=ANY($1)", [owner, other]);
    });
    const credentials = await api.keys.seal(owner, "google", {
      accessToken: "fixture-access", refreshToken: "fixture-refresh", expiresAt: Date.now() + 3600_000,
    });
    let now = start;
    await sql(`INSERT INTO calendar_connections(user_id,credentials,calendar_id,time_zone,status,next_attempt)
      VALUES ($1,$2,'uft','Pacific/Auckland','active',$3)`, owner, credentials, new Date(now));
    const program = sessions => JSON.stringify({ interval: "weeks", weeks: 1, sessions });
    const plan = async (sessions, user = owner) => (await sql(
      "INSERT INTO training_plans(user_id,name,start_date,target_date,programming) VALUES ($1,'Private plan',$2,$3,$4) RETURNING id",
      user, sessions[0].date, day(80), program(sessions)))[0].id;
    const edit = (id, sessions) => sql("UPDATE training_plans SET programming=$1 WHERE id=$2", program(sessions), id);
    const row = async () => (await sql("SELECT * FROM calendar_connections WHERE user_id=$1", owner))[0];
    const receipts = () => sql("SELECT * FROM calendar_entries WHERE user_id=$1", owner);
    const status = () => api.calendar.calendarStatus(owner, new Date(now));
    const sync = (manual = false, gap = async () => {}) => api.calendar.syncCalendar(owner, manual, () => now, gap);
    await run({ fake, plan, edit, row, receipts, status, sync, owner, other, advance: ms => { now += ms; } });
    assert.equal((await row()).lease_id, null);
    assert.doesNotMatch(JSON.stringify(await status()), /Private|fixture-|uft|new-access/);
  });

  await scenario("the local horizon includes day 60, new days, shared copies and completed work", async ({
    fake, owner, other, plan, status, sync, advance, receipts,
  }) => {
    const shared = session(1), untimed = { ...session(2), time: null };
    const personal = await plan([session(-1), session(), shared, session(60), session(61)]);
    const source = await plan([shared, session(3)], other);
    const copy = await plan([shared, untimed]);
    await sql("INSERT INTO plan_follows(source_plan_id,copy_plan_id,user_id,share_progress,joined_on) VALUES($1,$2,$3,false,$4)",
      source, copy, owner, day(0));
    const done = session();
    const ended = await plan([session(), done, session(4)]);
    await sql("UPDATE training_plans SET ended_on=$1 WHERE id=$2", day(0), ended);
    const [run] = await sql("INSERT INTO runs(user_id,date,distance_miles,duration_seconds,avg_hr) VALUES($1,$2,3,1800,120) RETURNING id", owner, day(0));
    await sql("INSERT INTO plan_session_links(plan_id,session_id,status,run_id) VALUES($1,$2,'completed',$3)", ended, done.id, run.id);
    await sync();
    assert.equal(fake.events.size, 5);
    assert.equal((await status()).count, 5);
    assert.deepEqual((await status()).missing, [{ planId: copy, count: 1, shared: true }]);
    assert.equal((await receipts()).filter(r => r.session_id === shared.id).length, 2);
    assert.ok((await receipts()).every(r => [personal, ended, copy].includes(r.plan_id)));
    assert.doesNotMatch(JSON.stringify([...fake.events.values()]), /120 bpm|avg_hr|skipReason/);
    advance(86_400_000);
    await sql("DELETE FROM training_plans WHERE id=ANY($1)", [copy, ended]);
    await sync();
    assert.equal(fake.events.size, 5); // retained history, one removed, day 61 added
    assert.equal((await status()).count, 3);
    assert.deepEqual((await status()).missing, []);
    await sql("DELETE FROM training_plans WHERE id=$1", personal);
    await sync();
    assert.equal(fake.events.size, 2);
    assert.ok([...fake.events.values()].every(e => e.start.dateTime.startsWith(day(0))));
  });

  await scenario("only app edits replace a moved or deleted event, skip and undo work without editing a plan", async ({
    fake, plan, edit, sync, receipts, row, owner,
  }) => {
    const item = session(2);
    const id = await plan([item]);
    const save = async changes => {
      Object.assign(item, changes);
      await edit(id, [item]);
      await sync();
    };
    await sync();
    const [eventId] = fake.events.keys();
    const read = () => fake.events.get(eventId);
    read().start = { dateTime: "edited in Google" };
    await sync();
    assert.equal(read().start.dateTime, "edited in Google");
    assert.deepEqual(fake.requests, ["POST"]);
    await save({ date: day(4) });
    assert.ok(read().start.dateTime.startsWith(day(4) + "T08:30"));
    await save({ time: "16:25" });
    assert.ok(read().start.dateTime.includes("16:25"));
    fake.events.delete(eventId);
    fake.requests.length = 0;
    await sync();
    assert.deepEqual(fake.requests, []);
    await save({ title: "Renamed" });
    assert.deepEqual(fake.requests, ["PUT", "POST"]);
    assert.equal(read().summary, "Renamed");
    await save({ notes: "Other details" });
    assert.match(read().description, /Other details/);
    await sql("UPDATE calendar_connections SET time_zone='America/Chicago' WHERE user_id=$1", owner);
    await sync();
    assert.equal(read().start.timeZone, "America/Chicago");
    assert.ok(read().start.dateTime.endsWith("16:25:00-06:00"));
    await sql("INSERT INTO plan_session_links(plan_id,session_id,status,skip_reason) VALUES($1,$2,'skipped','Private reason')", id, item.id);
    await sync();
    assert.equal(fake.events.size, 0);
    assert.equal((await receipts()).length, 0);
    await sql("DELETE FROM plan_session_links WHERE plan_id=$1", id);
    await sync();
    assert.ok(read());
    await save({ time: null });
    assert.equal(fake.events.size, 0);
    await save({ time: "18:00" });
    fake.events.clear(); // deleting an already gone event (410) is a success
    await edit(id, []);
    await sync();
    assert.equal((await receipts()).length, 0);
    assert.equal((await row()).error_code, null);
  });

  await scenario("100 writes are paced, workers serialize and a lost receipt is recovered via 409", async ({
    fake, owner, plan, sync, receipts, status,
  }) => {
    const id = await plan(Array.from({ length: 100 }, (_, i) => session(i % 30)));
    let gaps = 0;
    // A separate DB operation can read and lock the plan immediately during I/O.
    fake.afterWrite = async () => {
      fake.afterWrite = null;
      await sql("SELECT id FROM training_plans WHERE id=$1 FOR UPDATE NOWAIT", id);
      assert.ok((await status()).syncing);
      await sync(true);
    };
    await sync(false, async () => { gaps++; });
    assert.equal(gaps, 99);
    assert.equal(fake.requests.length, 100);
    assert.equal((await receipts()).length, 100);
    assert.equal((await status()).count, 100);
    const [lost] = await receipts();
    await sql("DELETE FROM calendar_entries WHERE user_id=$1 AND session_id=$2", owner, lost.session_id);
    await sync();
    assert.deepEqual(fake.requests.slice(100), ["POST", "PUT"]);
    assert.equal(fake.events.size, 100);
    assert.equal((await receipts()).length, 100);
    await sync();
    assert.equal(fake.requests.length, 102);
  });

  await scenario("401 refreshes once and persists encrypted credentials, rejected refresh stops workers", async ({
    fake, plan, row, owner, sync,
  }) => {
    await plan([session()]);
    fake.errors.push(failure(401));
    await sync();
    assert.equal(fake.refreshes, 1);
    assert.equal(fake.events.size, 1);
    const { credentials } = await row();
    assert.doesNotMatch(credentials, /fixture|new-access/);
    assert.equal((await api.keys.unseal(owner, "google", credentials)).accessToken, "new-access");
    await plan([session(1)]);
    fake.errors.push(failure(401));
    fake.rejectRefresh = true;
    await sync();
    assert.equal((await row()).status, "needs_reconnect");
    await sync(true);
    assert.equal(fake.requests.length, 3);
    assert.equal(fake.refreshes, 2);
  });

  await scenario("403, 429, backoff cap, disabled Calendar API and missing calendar", async ({
    fake, plan, row, advance, sync,
  }) => {
    await plan([session(1)]);
    fake.errors.push(failure(403, "userRateLimitExceeded"), failure(429, "", 95), failure(429, "", 99999),
      failure(403, "accessNotConfigured"));
    let elapsed = 0;
    for (const duration of [60, 95, 21600]) {
      const before = fake.requests.length;
      await sync();
      elapsed += duration * 1000;
      assert.equal((await row()).error_code, "rate_limit");
      assert.equal(+(await row()).next_attempt, start + elapsed);
      advance(duration * 1000 - 1);
      await sync(true);
      assert.equal(fake.requests.length, before + 1);
      advance(1);
    }
    await sync();
    assert.equal((await row()).error_code, "disabled");
    fake.missing = true;
    await sync(true);
    assert.equal((await row()).status, "calendar_missing");
    assert.deepEqual(fake.requests.slice(-2), ["POST", "GET"]);
    await sync(true);
    assert.equal(fake.requests.length, 6);
  });

  await scenario("one invalid event does not block nine others or replay accepted changes", async ({
    fake, plan, row, receipts, sync, advance,
  }) => {
    await plan(Array.from({ length: 10 }, () => session()));
    fake.errors.push(failure(400));
    await sync();
    assert.equal((await receipts()).length, 9);
    assert.equal((await row()).error_code, "partial");
    advance(60_000);
    await sync();
    assert.equal((await receipts()).length, 10);
    assert.equal(fake.requests.length, 11);
    assert.equal((await row()).error_code, null);
  });

  await scenario("disconnect in a sync fences the next write", async ({ fake, owner, plan, row, sync, receipts }) => {
    await plan([session(1), session(2), session(3)]);
    await sync(false, async () => {
      assert.equal((await receipts()).length, 1);
      assert.equal(await api.disconnectGoogle(owner, false), false);
    });
    assert.equal((await row()).status, "disconnected");
    assert.equal((await row()).credentials, null);
    assert.equal((await receipts()).length, 1);
    assert.deepEqual(fake.requests, ["POST"]);
  });
}
