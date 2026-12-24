import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export async function testDeviceSync(parent, { pool, api, a, b, outfile }) {
  const { sync, keys, ProviderError } = api;
  await parent.test("device credentials, restart, schedule, isolation and sync receipts", async t => {
    const user = (await (await a("auth/me")).json()).id;
    const key = randomBytes(32).toString("base64");
    const credentials = { key: "privateWatchKey", token: "privateToken", expiresAt: 1912359860000 };
    const minute = 60000;
    let now = Date.parse("2026-12-11T09:00Z");
    const clock = () => now;
    const connection = async () => (await pool.query("SELECT * FROM device_connections WHERE user_id=$1 AND provider='garmin'", [user])).rows[0];
    const run = fetcher => sync.syncConnection(user, "garmin", "sync", fetcher, clock);
    const connect = () => sync.connectDevice(user, "garmin", credentials, new Date(now));
    const post = (who, path, body = {}) => who("devices/" + path, { method: "POST", body: JSON.stringify(body) });
    t.mock.property(process, "env", { ...process.env, UFT_CREDENTIAL_KEY: key });
    t.after(async () => {
      for (const table of ["device_connections", "device_activities", "device_downloads", "runs"]) {
        await pool.query("DELETE FROM " + table + " WHERE user_id=$1", [user]);
      }
    });

    await t.test("authenticated ciphertext binds account, provider and version with a new IV on every write", async () => {
      const value = await keys.seal(user, "garmin", credentials);
      assert.notEqual(value, await keys.seal(user, "garmin", credentials));
      assert.deepEqual(await keys.unseal(user, "garmin", value), credentials);
      await assert.rejects(keys.unseal(user + 1, "garmin", value));
      await assert.rejects(keys.unseal(user, "coros", value));
      await assert.rejects(keys.unseal(user, "garmin", value.slice(0, 5) + (value[5] === "A" ? "B" : "A") + value.slice(6)));
      delete process.env.UFT_CREDENTIAL_KEY;
      await assert.rejects(connect(), /UFT_CREDENTIAL_KEY/);
      assert.equal(await connection(), undefined);
      const dir = await mkdtemp(join(tmpdir(), "uft-test-key-"));
      try {
        process.env.NODE_ENV = "development";
        const [first, second] = await Promise.all([keys.credentialKey(dir), keys.credentialKey(dir)]);
        assert.deepEqual(first, second);
        assert.equal(first.length, 32);
        assert.equal((await stat(join(dir, "credential-key"))).mode & 0o777, 0o600);
      } finally {
        process.env.NODE_ENV = "production";
        process.env.UFT_CREDENTIAL_KEY = key;
        await rm(dir, { recursive: true, force: true });
      }
    });

    const start = now;
    const entry = { startTime: new Date(start + minute).toISOString(), date: "2026-12-11",
      sportLabel: "Running", durationSeconds: 1500, distanceMeters: 5000, sourceId: "777" };
    await t.test("credentials outlive an API process, other accounts cannot read or disconnect them", async () => {
      const script = "const {sync,pool}=require(process.argv[1]); sync.connectDevice(" + user +
        ",'garmin'," + JSON.stringify(credentials) + ",new Date(" + now + ")).then(()=>pool.end())";
      await promisify(execFile)(process.execPath, ["-e", script, outfile], {env: {...process.env}});
      assert.doesNotMatch((await connection()).credentials, /private/);
      const status = await (await a("devices/status")).json();
      assert.equal(status.connections.length, 1);
      assert.doesNotMatch(JSON.stringify(status), /private|credentials|token/i);
      assert.equal((await (await b("devices/status")).json()).connections.length, 0);
      assert.equal((await (await post(b, "garmin/sync")).json()).skipped, true);
      await post(b, "garmin/disconnect");
      assert.ok(await connection());
    });
    await t.test("sleep catch-up, lookback, malformed record isolation and last-attempt floor", async () => {
      let calls = 0;
      const fake = async (_, data, options) => {
        calls++;
        assert.deepEqual(data, credentials);
        assert.equal(+options.since, start);
        await options.onWorkout({ ...entry, startTime: new Date(start - minute).toISOString(), sourceId: "past" });
        await options.onWorkout(entry);
        await options.onWorkout({ ...entry, sourceId: "review", startTime: new Date(start + 3600000).toISOString(), sportLabel: "Mystery" });
      };
      await sync.syncDue(fake, clock);
      assert.equal(calls, 0);
      now += 720 * minute;
      await sync.syncDue(fake, clock);
      assert.equal(calls, 1);
      const saved = await connection();
      assert.equal(+saved.last_success, now);
      assert.ok(Math.abs(+saved.next_attempt - now - 15 * minute) < minute);
      assert.equal((await run(fake)).skipped, true);
      const runs = await (await a("runs")).json();
      assert.equal(runs.length, 1);
      const changes = await (await a("devices/status?after=0")).json();
      assert.deepEqual(changes.imported, [{ source: "run", sourceId: runs[0].id, importedAt: changes.latestImportAt }]);
      assert.deepEqual((await (await a("devices/status")).json()).imported, []);
      assert.deepEqual((await (await b("devices/status?after=0")).json()).imported, []);
      const {items} = await (await a("devices/review")).json();
      assert.equal(items[0].reason, "choose_activity");
      assert.deepEqual((await (await b("devices/review")).json()).items, []);
      assert.equal((await post(b, "review/" + items[0].id, {action:"dismiss"})).status, 404);
      assert.equal((await post(a, "review/" + items[0].id, {action:"dismiss"})).status, 204);
      await a("runs/" + runs[0].id, {method:"DELETE"});
      now += 2 * minute;
      await run(fake);
      assert.equal(calls, 2);
      assert.equal((await (await a("runs")).json()).length, 0);
      assert.equal((await (await a("devices/status")).json()).reviewCount, 0);
      now += 2 * minute;
      const fault = await run(async (_, __, opts) => {
        await opts.onWorkout({ ...entry, startTime:"broken" });
        await opts.onWorkout({ ...entry, sourceId: "after-error" });
      });
      assert.equal(fault.failed, true);
      assert.equal(fault.added.length, 1);
    });
    await t.test("watch preview and review additions share a private cursor for goal notices", async () => {
      const status = async after => (await (await a("devices/status?after=" + after)).json());
      const before = await status(0);
      assert.equal((await a("devices/status?after=invalid")).status, 400);
      const pending = { ...entry, sport: null, sportLabel: "Unknown", distanceMeters: 400,
        sourceId: "pool", startTime: "2026-12-11T15:00:00Z", durationSeconds: 355 };
      await api.db.transaction(tx => api.deviceLog.saveDeviceActivity(tx, user, "garmin", pending));
      const [item] = (await (await a("devices/review")).json()).items;
      assert.deepEqual((await status(before.latestImportAt)).imported, []);
      const preview = { ...entry, sourceId: "lift", sport: "strength", startTime: "2026-12-11T16:00:00Z" };
      assert.equal((await (await post(a, "garmin/import", { session: preview })).json()).added, true);
      const first = await status(before.latestImportAt);
      assert.equal(first.imported.length, 1);
      assert.equal(first.imported[0].source, "lift");
      assert.equal((await (await post(a, "garmin/import", { session: preview })).json()).added, false);
      assert.deepEqual((await status(first.latestImportAt)).imported, []);
      const target = await a("goals?today=2026-12-11", { method: "POST", body: JSON.stringify({
        sport: "swimming", metric: "time", distanceMeters: 400, targetValue: 360,
      }) });
      assert.equal(target.status, 201);
      const { id } = await target.json();
      assert.equal((await post(a, "review/" + item.id, { action: "add", sport: "swimming" })).status, 204);
      const second = await status(first.latestImportAt);
      assert.ok(second.latestImportAt > first.latestImportAt);
      const [goal] = await (await a("goals?today=2026-12-11")).json();
      assert.deepEqual(second.imported, [{ source: "activity", sourceId: goal.reached.sourceId, importedAt: second.latestImportAt }]);
      assert.deepEqual((await status(before.latestImportAt)).imported, [...first.imported, ...second.imported]);
      assert.deepEqual((await (await b("devices/status?after=0")).json()).imported, []);
      for (const path of ["goals/" + id, "training-activities/" + goal.reached.sourceId, "lift-sessions/" + first.imported[0].sourceId]) {
        assert.equal((await a(path, { method: "DELETE" })).status, 204);
      }
    });
    await t.test("backoff tops out at six hours, honors Retry-After, and keeps the cursor on renewal", async () => {
      const fail = code => run(async () => { throw new ProviderError(code, code === "rate_limit" ? 500000 : undefined); });
      const original = await connection();
      for (const minutes of [30,60,120,240,360,360]) {
        now = +(await connection()).next_attempt;
        await fail("unavailable");
        assert.equal(+(await connection()).next_attempt, now + minutes * minute);
      }
      now = +(await connection()).next_attempt;
      await fail("rate_limit");
      assert.equal(+(await connection()).next_attempt, now + 500000);
      now += 500000;
      await fail("reconnect");
      assert.equal((await connection()).status, "needs_reconnect");
      await connect();
      assert.equal(+(await connection()).sync_from, start);
      assert.equal(+(await connection()).last_success, +original.last_success);
      now += 40 * 1440 * minute;
      let cutoff;
      await run(async (_, __, opts) => { cutoff = +opts.since; });
      assert.equal(cutoff, now - 30 * 1440 * minute);
      process.env.UFT_CREDENTIAL_KEY = randomBytes(32).toString("base64");
      now += 3 * minute;
      await run(async () => { throw new Error("Must not call provider"); });
      assert.equal((await connection()).status, "needs_reconnect");
      process.env.UFT_CREDENTIAL_KEY = key;
      await connect();
    });
    await t.test("lease protects preview, quota reservations survive and disconnect fences pending writes", async () => {
      const entered = Promise.withResolvers(), resume = Promise.withResolvers();
      const pending = run(async (_, __, opts) => {
        entered.resolve(opts);
        await resume.promise;
        await opts.onWorkout({ ...entry, sourceId: "race", startTime: new Date(now).toISOString() });
      });
      const callbacks = await Promise.race([entered.promise, pending.then(() => assert.fail("No sync lease"))]);
      assert.equal((await sync.syncConnection(user, "garmin", "preview", async () => {}, clock)).skipped, true);
      assert.equal((await run(async () => {})).skipped, true);
      assert.equal(await callbacks.reserveDownloads(19), true);
      await sync.disconnectDevice(user, "garmin");
      assert.equal(await connection(), undefined);
      now += minute;
      await connect();
      assert.equal(+(await connection()).sync_from, now);
      await assert.rejects(callbacks.saveCredentials(credentials));
      resume.resolve();
      assert.equal((await pending).added.length, 0);
      const quota = [];
      const reserve = async (_, __, opts) => quota.push(await opts.reserveDownloads(2));
      await run(reserve);
      now += 1440 * minute;
      await run(reserve);
      assert.deepEqual(quota, [false,true]);
    });
  });
}
