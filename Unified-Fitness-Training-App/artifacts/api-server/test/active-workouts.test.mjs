// UFT_TEST_POSTGRES_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/template1 node --test artifacts/api-server/test/active-workouts.test.mjs
// Requires pnpm install and a local role with CREATEDB. Never targets the app's DATABASE_URL.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";

const adminUrl = process.env.UFT_TEST_POSTGRES_URL;
const skip = !adminUrl && "Set UFT_TEST_POSTGRES_URL to a local PostgreSQL template1 URL";

test("active workout API", { skip }, async (t) => {
  const url = new URL(adminUrl);
  assert.ok(["postgres:", "postgresql:"].includes(url.protocol) &&
    url.hostname === "127.0.0.1" && url.pathname === "/template1" && !url.search && !url.hash,
    "Use a loopback PostgreSQL URL ending in /template1 without query options");

  const require = createRequire(new URL("../../../lib/db/package.json", import.meta.url));
  const { Client } = require("pg");
  const admin = new Client({ connectionString: url.href });
  await admin.connect();
  const database = "uft_test_" + randomUUID().replaceAll("-", "");
  let created = false, server, pool, dir;
  t.after(async () => {
    try {
      if (server) await new Promise(resolve => server.close(resolve));
      await pool?.end();
      if (dir) await rm(dir, { recursive: true, force: true });
    } finally {
      try {
        if (created) await admin.query(`DROP DATABASE ${database} WITH (FORCE)`);
      } finally {
        await admin.end();
      }
    }
  });
  await admin.query(`CREATE DATABASE ${database} TEMPLATE template0`);
  created = true;
  url.pathname = "/" + database;
  process.env.DATABASE_URL = url.href;
  process.env.NODE_ENV = "production";
  process.env.LOG_LEVEL = "silent";
  const root = join(import.meta.dirname, "../../..");
  execFileSync("pnpm", ["--filter", "@workspace/db", "run", "push"], { cwd: root });

  // Bundle current source outside dist and bind a fresh loopback port, independent of any dev server.
  dir = await mkdtemp(join(tmpdir(), "uft-api-"));
  const outfile = join(dir, "app.cjs");
  await build({
    stdin: {
      contents: 'export { default as app } from "./src/app"; export { pool } from "@workspace/db";',
      resolveDir: join(import.meta.dirname, ".."),
    },
    bundle: true, platform: "node", format: "cjs", external: ["pg-native"], outfile,
  });
  const api = require(outfile);
  pool = api.pool;
  assert.equal((await pool.query("SELECT current_database() AS db")).rows[0].db, database);
  server = api.app.set("env", "test").listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const get = async (path) => {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    return response.json();
  };
  const post = (path, body) => fetch(base + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const date = "2026-11-05";
  const set = (weightLbs, setNumber = 1) => ({ weightLbs, setNumber, reps: 5, rpe: null });
  const block = (exerciseName, ...sets) => ({ exerciseName, sets });
  const lifts = "lift-sessions";
  const clientSessionId = randomUUID();

  for (const [path, fields] of [
    [lifts, { name: "Pull", exercises: [block(" Row ", set(65, 2), set(60)), block("ROW", set(70))] }],
    ["runs", { type: "Easy", distanceMiles: 1.25 }],
    ["training-activities", { activityType: "cycling", durationMinutes: 12 }],
  ]) {
    await t.test(`${path} saves once under concurrent retries`, async () => {
      const payload = { date, clientSessionId, durationSeconds: 721, ...fields };
      const responses = await Promise.all(Array.from({ length: 6 }, () => post(path, payload)));
      assert.deepEqual(responses.map(r => r.status).sort(), [200, 200, 200, 200, 200, 201]);
      const records = await Promise.all(responses.map(r => r.json()));
      for (const row of records) assert.deepEqual(row, records[0]);
      const rows = await get(path);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].durationSeconds, 721);
      assert.equal(rows[0].clientSessionId, clientSessionId);
      if (path === lifts) assert.equal(rows[0].setCount, 3);
      assert.equal((await post(path, { ...payload, clientSessionId: "bad" })).status, 400);
    });
  }

  await t.test("history orders repeated blocks, skips empty/future entries and breaks same-day ties", async () => {
    const previous = () => get(lifts + "/previous?date=" + date);
    const log = async (day, ...exercises) => {
      const response = await post(lifts, { date: day, exercises });
      assert.equal(response.status, 201);
      return response.json();
    };
    await log("2026-11-06", block("Row", set(999)));
    await log(date, block("row"), block("Squat", set(225)));
    const [row, squat] = await previous();
    assert.equal(row.exerciseName, "Row");
    assert.deepEqual(row.sets.map(s => s.weightLbs), [60, 65, 70]);
    assert.equal(squat.exerciseName, "Squat");
    const latest = await log(date, block("rOw", set(80)));
    assert.equal(latest.durationSeconds, null);
    assert.equal((await previous())[0].sessionId, latest.id);
    assert.deepEqual(await get(lifts + "/previous?date=2026-11-04"), []);
  });

  await t.test("a failed second exercise rolls back the entire lift and permits a retry", async () => {
    await pool.query("ALTER TABLE lift_sets ADD CONSTRAINT test_failure CHECK (reps <> 777)");
    const first = block("Press", set(95));
    const payload = { date, clientSessionId: randomUUID(), exercises: [first, block("Fail", { ...set(20), reps: 777 })] };
    assert.equal((await post(lifts, payload)).status, 500);
    assert.ok(!(await get(lifts)).some(row => row.clientSessionId === payload.clientSessionId));
    assert.equal((await post(lifts, { ...payload, exercises: [first] })).status, 201);
  });
});
