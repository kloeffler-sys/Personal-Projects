// The real Express router and provider clients run against mock HTTP responses.
// Only the loopback test server is reachable. No DB or provider accounts are needed.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import express from "express";
import { Encoder, Profile, Utils } from "@garmin/fitsdk";

const origin = "https://training.example";
const issuer = "https://mcpus.coros.com";
const returnPath = "/settings/connected-apps?coros=";
const jwt = "privateHeader." + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url") + ".signature";

function providers(t) {
  const calls = { codes: [], revoked: [], revokedGarmin: false, rejectRevoke: false };
  const mocked = t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    const auth = new Headers(init.headers).get("authorization");
    if (url.origin === "https://personal.connectapi.garmin.com") {
      if (url.pathname.endsWith("/token")) {
        assert.equal(auth, "ApiKey privateKey");
        return new Response(jwt);
      }
      assert.equal(auth, "Bearer " + jwt);
      if (calls.revokedGarmin) return new Response("privateProviderDetails", { status: 401 });
      const time = url.searchParams.get("endDate") + " 12:00:00";
      return Response.json([{ activityId: 22, activityType: { typeKey: "cycling" }, duration: 900,
        startTimeGMT: time, startTimeLocal: time, ownerFullName: "privateName", startLatitude: 55.569 }]);
    }
    if (url.href === "https://mcp.coros.com/.well-known/oauth-authorization-server") return Response.json({ issuer });
    assert.equal(url.origin, issuer);
    if (url.pathname === "/connect/register") return Response.json({ client_id: "public-client" });
    if (url.pathname === "/oauth2/token") {
      calls.codes.push(init.body.get("code"));
      if (calls.pause) await calls.pause();
      return Response.json({ access_token: "privateAccess", refresh_token: "privateRefresh", expires_in: 3600 });
    }
    if (url.pathname === "/oauth2/revoke") {
      calls.revoked.push(init.body.get("token"));
      return calls.rejectRevoke ? new Response("privateProviderDetails", { status: 500 }) : new Response();
    }
    assert.equal(url.pathname, "/mcp");
    assert.equal(auth, "Bearer privateAccess");
    if (init.method === "GET") return new Response(null, { status: 405 });
    const { id, method, params } = JSON.parse(init.body);
    const rpc = result => Response.json({ jsonrpc: "2.0", id, result });
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    if (method === "initialize") return rpc({
      protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "mock", version: "1" },
    });
    assert.equal(method, "tools/call");
    if (params.name === "querySportRecords") {
      return rpc({ content: [{ type: "text", text: "1. Multisport — 2026-12-14" }] });
    }
    assert.equal(params.name, "downloadActivityFitFiles");
    const fit = new Encoder();
    let start = Utils.convertDateToDateTime(new Date("2026-12-14T11:00:00Z"));
    for (const [sport, subSport] of [["running", "street"], ["cycling", "road"], ["running", "trail"]]) {
      fit.writeMesg({ mesgNum: Profile.MesgNum.SESSION, startTime: start, sport, subSport, totalTimerTime: 600 });
      start += 600;
    }
    const blob = Buffer.from(fit.close()).toString("base64");
    return rpc({ content: [{ type: "resource", resource: { uri: "file:///privateRoute.fit", blob } }] });
  });
  return Object.assign(calls, { count: () => mocked.mock.callCount() });
}

test("device connection routes", async t => {
  const previous = { NODE_ENV: process.env.NODE_ENV, UFT_APP_ORIGIN: process.env.UFT_APP_ORIGIN };
  process.env.NODE_ENV = "production";
  process.env.UFT_APP_ORIGIN = origin;
  const dir = await mkdtemp(join(tmpdir(), "uft-devices-"));
  const outfile = join(dir, "router.cjs");
  let server;
  t.after(async () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (server) await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  const loopbackFetch = globalThis.fetch;
  const calls = providers(t);
  await build({
    entryPoints: [join(import.meta.dirname, "../src/routes/devices.ts")],
    platform: "node", bundle: true, format: "cjs", outfile,
  });
  const router = createRequire(import.meta.url)(outfile).default;
  server = express().use(express.json()).use((req, _res, next) => {
    // Stand-in for the authenticated user in this provider-only suite.
    req.userId = req.get("X-Test-Athlete") === "B" ? 2 : 1;
    req.sessionHash = "test-session-" + req.userId;
    next();
  }).use("/api", router).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api/devices/";

  async function request(path, cookie, body, headers = {}) {
    const response = await loopbackFetch(base + path, {
      redirect: "manual", method: body ? "POST" : "GET", body: body && JSON.stringify(body),
      headers: { ...(body && { Origin: origin, "Content-Type": "application/json" }), ...(cookie && { Cookie: cookie }), ...headers },
    });
    const text = await response.text();
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    assert.doesNotMatch(JSON.stringify([...response.headers]) + text, /private[A-Z]|code_verifier|access_token|refresh_token|startLatitude/);
    const set = response.headers.get("set-cookie");
    if (set) {
      assert.match(set, /^uft_devices=[\w-]{43};/);
      for (const attr of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/api/devices"]) assert.ok(set.includes(attr));
    }
    return {
      status: response.status, cookie: set?.split(";")[0] ?? cookie, location: response.headers.get("location"),
      data: response.headers.get("content-type")?.includes("application/json") ? JSON.parse(text) : null,
    };
  }
  const status = async (provider, cookie) => (await request(provider + "/status", cookie)).data;
  async function begin(cookie) {
    const response = await request("coros/connect", cookie, {});
    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(response.data), ["url"]);
    const url = new URL(response.data.url);
    assert.equal(url.searchParams.get("redirect_uri"), origin + "/api/devices/coros/callback");
    const state = url.searchParams.get("state");
    assert.ok(state);
    return { cookie: response.cookie, path: "coros/callback?code=privateCode&state=" + state };
  }
  async function callback(path, cookie) {
    const result = await request(path, cookie);
    assert.equal(result.status, 302);
    return result.location;
  }

  await t.test("rejects foreign origins and non-JSON writes before contacting a provider", async () => {
    for (const headers of [{ Origin: "https://other.example" }, { Origin: "" }, { "Content-Type": "text/plain" }]) {
      const denied = await request("garmin/connect", undefined, { key: "privateKey" }, headers);
      assert.equal(denied.status, 403);
      assert.equal(denied.cookie, undefined);
    }
    assert.equal(calls.count(), 0);
  });

  await t.test("local development keeps COROS callbacks off phone and tailnet addresses", async t => {
    t.mock.property(process, "env", {
      ...process.env, REPL_ID: "", REPLIT_DEPLOYMENT: "", REPLIT_DEV_DOMAIN: "",
      NODE_ENV: "development", UFT_LAN: "1", UFT_WEB_PORT: "5173",
    });
    for (const value of ["http://192.168.0.10:5173", origin]) {
      const response = await request("coros/connect", undefined, {}, { Origin: value });
      assert.equal(response.status, 403);
      assert.match(response.data.error, /localhost/);
    }
    assert.equal(calls.count(), 0);
  });

  await t.test("Garmin connects only in its browser, limits exposed fields, and forgets revoked credentials", async () => {
    const res = await request("garmin/connect", "uft_devices=chosen-by-client", { key: "privateKey" });
    assert.deepEqual(res.data, { connected: true });
    assert.notEqual(res.cookie, "uft_devices=chosen-by-client");
    assert.deepEqual(await status("garmin", res.cookie), { connected: true });
    const other = { "X-Test-Athlete": "B" };
    assert.equal((await request("garmin/status", res.cookie, null, other)).data.connected, false);
    assert.equal((await request("garmin/preview", res.cookie, {}, other)).status, 409);
    await request("garmin/disconnect", res.cookie, {}, other);
    assert.deepEqual(await status("garmin", res.cookie), { connected: true });
    assert.deepEqual(await status("garmin"), { connected: false });
    assert.equal((await request("garmin/preview", undefined, {})).status, 409);
    assert.equal((await request("garmin/disconnect", res.cookie, {}, { Origin: "https://other.example" })).status, 403);
    const preview = await request("garmin/preview", res.cookie, {});
    assert.equal(preview.status, 200);
    assert.equal(preview.data.activities[0].sportLabel, "cycling");
    calls.revokedGarmin = true;
    assert.equal((await request("garmin/preview", res.cookie, {})).status, 409);
    assert.deepEqual(await status("garmin", res.cookie), { connected: false });
    calls.revokedGarmin = false;
  });

  await t.test("binds OAuth state to the right cookie, consumes it once, and clears local access even on revoke failure", async () => {
    const owner = await begin();
    const other = await begin();
    assert.notEqual(owner.cookie, other.cookie);
    assert.notEqual(owner.path, other.path);
    assert.equal(await callback(owner.path), returnPath + "failed");
    assert.equal((await request(owner.path, owner.cookie, null, { "X-Test-Athlete": "B" })).location, returnPath + "failed");
    assert.equal(await callback(owner.path, other.cookie), returnPath + "failed");
    assert.equal(await callback(other.path, owner.cookie), returnPath + "failed");
    assert.deepEqual(calls.codes, []);
    assert.equal(await callback(owner.path, owner.cookie), returnPath + "connected");
    assert.equal(await callback(owner.path, owner.cookie), returnPath + "failed");
    assert.deepEqual(calls.codes, ["privateCode"]);
    assert.deepEqual(await status("coros", owner.cookie), { connected: true });
    assert.deepEqual(await status("coros", other.cookie), { connected: false });
    assert.equal((await request("coros/preview", other.cookie, {})).status, 409);
    const preview = await request("coros/preview", owner.cookie, {});
    assert.equal(preview.status, 200);
    assert.deepEqual(preview.data.activities.map(row => row.sportLabel), ["trailRunning", "cycling", "running"]);
    calls.rejectRevoke = true;
    const result = await request("coros/disconnect", owner.cookie, {});
    assert.equal(result.data.connected, false);
    assert.ok(result.data.warning);
    assert.deepEqual(calls.revoked.sort(), ["privateAccess", "privateRefresh"]);
    assert.equal((await request("coros/preview", owner.cookie, {})).status, 409);
    calls.rejectRevoke = false;
  });

  await t.test("a cancelled or expired authorization cannot be redeemed later", async t => {
    const before = calls.codes.length;
    const cancelled = await begin();
    assert.equal(await callback(cancelled.path + "&error=access_denied", cancelled.cookie), returnPath + "failed");
    assert.equal(await callback(cancelled.path, cancelled.cookie), returnPath + "failed");
    const expired = await begin();
    const now = Date.now();
    t.mock.method(Date, "now", () => now + 11 * 60_000);
    assert.equal(await callback(expired.path, expired.cookie), returnPath + "failed");
    assert.equal(calls.codes.length, before);
  });

  for (const disconnect of [false, true]) {
    await t.test(disconnect ? "a disconnect during exchange wins and leaves Garmin intact"
      : "status checks and callback replay during exchange cannot erase or redeem the pending session", async () => {
      const garmin = disconnect && await request("garmin/connect", undefined, { key: "privateKey" });
      const owner = await begin(garmin?.cookie);
      const entered = Promise.withResolvers();
      const resume = Promise.withResolvers();
      const before = calls.codes.length;
      const revocations = calls.revoked.length;
      calls.pause = () => { entered.resolve(); return resume.promise; };
      const pending = callback(owner.path, owner.cookie);
      try {
        await Promise.race([entered.promise, pending.then(() => assert.fail("Expected a token exchange"))]);
        assert.deepEqual(await status("coros", owner.cookie), { connected: false });
        assert.equal(await callback(owner.path, owner.cookie), returnPath + "failed");
        if (disconnect) await request("coros/disconnect", owner.cookie, {});
      } finally {
        calls.pause = undefined;
        resume.resolve();
      }
      const location = await pending;
      assert.equal(calls.codes.length, before + 1);
      assert.deepEqual(await status("coros", owner.cookie), { connected: !disconnect });
      if (disconnect) {
        assert.notEqual(location, returnPath + "connected");
        assert.deepEqual(calls.revoked.slice(revocations).sort(), ["privateAccess", "privateRefresh"]);
        assert.deepEqual(await status("garmin", owner.cookie), { connected: true });
        await request("garmin/disconnect", owner.cookie, {});
        assert.deepEqual(await status("garmin", owner.cookie), { connected: false });
      } else {
        assert.equal(location, returnPath + "connected");
        assert.deepEqual((await request("coros/disconnect", owner.cookie, {})).data, { connected: false });
      }
    });
  }
});
