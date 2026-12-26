import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";

const scope = "https://www.googleapis.com/auth/calendar.app.created";
const origin = "https://training.example";
const callback = origin + "/api/google-calendar/callback";
const zone = "America/Chicago";
const setup = { GOOGLE_CLIENT_ID: "fixture-client", GOOGLE_CLIENT_SECRET: "privateSecret" };
const token = { access_token: "privateAccess", refresh_token: "privateRefresh", expires_in: 3600, scope };
const authCookie = () => randomBytes(32).toString("base64url");
const hash = (s, format) => createHash("sha256").update(s).digest(format);

// Only the disposable Express server is reachable. No OAuth code or activity
// can reach a real provider in this suite, even on an unexpected fetch.
function googleServer(t, local) {
  const send = globalThis.fetch;
  const calls = { codes: [], created: [], deleted: [], revoked: [], requests: [], account: "one" };
  const calendars = new Map();
  const deny = status => Response.json({ error: "privateProviderBody" }, { status });
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    if (url.origin === local) return send(input, init);
    calls.requests.push(url.origin);
    assert.equal(init.redirect, "error");
    if (calls.offline) throw new Error("privateProviderBody");
    if (url.href === "https://oauth2.googleapis.com/token") {
      const body = Object.fromEntries(init.body);
      calls.codes.push(body);
      if (calls.delayGrant) await calls.delayGrant();
      return Response.json(calls.grant ?? token);
    }
    if (url.href === "https://oauth2.googleapis.com/revoke") {
      calls.revoked.push(init.body.get("token"));
      return new Response();
    }
    assert.equal(url.origin, "https://www.googleapis.com");
    const root = "/calendar/v3/calendars";
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer privateAccess");
    if (calls.disabled) return Response.json({
      error: { message: "privateProviderBody", errors: [{ reason: "accessNotConfigured" }] },
    }, { status: 403 });
    if (url.pathname === root && init.method === "POST") {
      const id = "privateCalendar" + calls.created.length + "@group.calendar.google.com";
      calls.created.push({ id, ...JSON.parse(init.body) });
      calendars.set(id, calls.account);
      return Response.json({ id });
    }
    const [id, kind] = url.pathname.slice(root.length + 1).split("/").map(decodeURIComponent);
    if (calendars.get(id) !== calls.account) return deny(404);
    if (kind === "events") return new Response(null, { status: 204 });
    if (init.method === "GET") return Response.json({ id });
    assert.equal(init.method, "DELETE");
    calls.deleted.push(id);
    calendars.delete(id);
    return new Response(null, { status: 204 });
  });
  return calls;
}

export async function testGoogleAuth(parent, { pool, api, a, b, base }) {
  await parent.test("Google Calendar connection and privacy", async t => {
    const alice = (await (await a("auth/me")).json()).id;
    const bob = (await (await b("auth/me")).json()).id;
    const sessions = [];
    const own = async (id = alice) => {
      const value = authCookie();
      const digest = hash(value, "hex");
      await pool.query("INSERT INTO user_sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '2 days')", [digest, id]);
      sessions.push(digest);
      return "uft_session=" + value;
    };
    const owner = await own(), other = await own(bob);
    const calls = googleServer(t, new URL(base).origin);
    t.mock.property(process, "env", {
      ...process.env, ...setup, UFT_APP_ORIGIN: origin, UFT_CREDENTIAL_KEY: Buffer.alloc(32, 81).toString("base64"),
    });
    t.after(async () => {
      await pool.query("DELETE FROM user_sessions WHERE token_hash = ANY($1)", [sessions]);
      for (const table of ["calendar_entries", "calendar_connections"])
        await pool.query("DELETE FROM " + table + " WHERE user_id = ANY($1)", [[alice, bob]]);
    });
    const row = async (id = alice) =>
      (await pool.query("SELECT * FROM calendar_connections WHERE user_id=$1", [id])).rows[0];
    const count = async () =>
      (await pool.query("SELECT * FROM calendar_entries WHERE user_id=$1", [alice])).rows.length;
    const settle = async () => {
      for (let attempt = 0; attempt < 50; attempt++) {
        await pause(10);
        const result = await row();
        if (result && !result.lease_id) return result;
      }
      assert.fail("Calendar lease was not released");
    };
    async function request(path, body, { actor = owner, flow, status = 200, headers } = {}) {
      const response = await fetch(base + "google-calendar/" + path, {
        method: body ? (path === "time-zone" ? "PATCH" : "POST") : "GET", redirect: "manual",
        headers: { "Content-Type": "application/json", Origin: origin, Cookie: [actor, flow].filter(Boolean).join("; "), ...headers },
        body: body && JSON.stringify(body),
      });
      const text = await response.text();
      assert.equal(response.status, status, path);
      assert.doesNotMatch(text + JSON.stringify([...response.headers]),
        /private[A-Z]|access_token|refresh_token|code_verifier|client_secret|Bearer /);
      return { data: text && response.headers.get("content-type")?.includes("application/json") ? JSON.parse(text) : null,
        cookie: response.headers.get("set-cookie"), location: response.headers.get("location") };
    }
    const start = async (actor = owner) => {
      const { cookie, data } = await request("connect", { timeZone: zone }, { actor });
      assert.match(cookie, /^uft_google_calendar=[\w-]{43};/);
      for (const part of ["Max-Age=600", "Secure", "HttpOnly", "Path=/api/google-calendar", "SameSite=Lax"])
        assert.ok(cookie.includes(part), part);
      const url = new URL(data.url);
      assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
      const params = Object.fromEntries(url.searchParams);
      assert.deepEqual(params, {
        client_id: setup.GOOGLE_CLIENT_ID, redirect_uri: callback, scope, response_type: "code", state: params.state,
        access_type: "offline", prompt: "consent", code_challenge: params.code_challenge, code_challenge_method: "S256",
      });
      assert.match(params.state, /^[\w-]{43}$/);
      return { actor, flow: cookie.split(";")[0], state: params.state, challenge: params.code_challenge };
    };
    async function finish({ actor, flow, state }, outcome = "connected", query = "code=privateCode") {
      const result = await request("callback?state=" + state + "&" + query, null, { actor, flow, status: 302 });
      assert.equal(result.location, "/settings/connected-apps?google=" + outcome + "#google-calendar");
      if (outcome === "connected") await settle();
    }
    const disconnect = async (remove, actor) => (await request("disconnect", { remove }, { actor })).data;

    await t.test("watch ciphertext from before the calendar upgrade remains account- and provider-bound", async () => {
      // Synthetic version-1 envelopes generated with the pre-upgrade byte layout.
      const garmin = "v1.SEhISEhISEhISEhI6FBHwkGt8gL0C8RvcSv730s3kCy5Z6EPZ1eei9G+0283cHmM8gAr";
      const coros = "v1.PDw8PDw8PDw8PDw84xIKS3dEcgtIx0HII3y+0qGbhZNCrpC0PEriLwB/q8Vr7FC0OakB1j+XNSRr9ax30d6XEUh2vwo6VOejA2Dm55sM0VQMig0GRfHGVa85ifM8QlWmx7olEG1GLCjAXZGwBP3xm4PTUsJAxfgum5Ng4V86FY0MLzUvpc840a/tw17NdwS7Q0quvgsNKrK+hg==";
      assert.equal((await api.keys.unseal(234, "garmin", garmin)).key, "watch-fixture");
      assert.equal((await api.keys.unseal(234, "coros", coros)).accessToken, "coros-fixture");
      await assert.rejects(api.keys.unseal(234, "google", coros));
    });

    await t.test("both server settings required, bad origins and invalid zones refused", async () => {
      for (const field of Object.keys(setup)) {
        delete process.env[field];
        assert.equal((await request("status")).data.configured, false);
        await request("connect", { timeZone: zone }, { status: 503 });
        process.env[field] = setup[field];
      }
      for (const headers of [{ Origin: "https://untrusted.example" }, { Origin: "" }, { "Content-Type": "text/plain" }])
        await request("connect", { timeZone: zone }, { headers, status: 403 });
      for (const timeZone of [null, "CST", "+03:00", "Missing/City", 5])
        await request("connect", { timeZone }, { status: 400 });
      assert.equal(calls.requests.length, 0);
    });

    await t.test("a local Tailscale app connects only through the Mac's loopback addresses", async t => {
      const runtime = ["NODE_ENV", "REPL_ID", "REPLIT_DEPLOYMENT", "REPLIT_DEV_DOMAIN"];
      const prior = Object.fromEntries(runtime.map(k => [k, process.env[k]]));
      Object.assign(process.env, { NODE_ENV: "development", REPL_ID: "", REPLIT_DEPLOYMENT: "", REPLIT_DEV_DOMAIN: "" });
      t.after(() => Object.assign(process.env, prior));
      assert.equal((await request("status")).data.local, true);
      assert.match((await request("connect", { timeZone: zone }, { status: 403 })).data.error, /localhost/);
      for (const host of ["localhost", "127.0.0.1"]) {
        const Origin = "http://" + host + ":5173";
        const { data, cookie } = await request("connect", { timeZone: zone }, { headers: { Origin } });
        assert.equal(new URL(data.url).searchParams.get("redirect_uri"), Origin + "/api/google-calendar/callback");
        assert.doesNotMatch(cookie, /Secure/);
      }
    });

    await t.test("wrong cookie, state, user, signed-out or alternate session, denial and expiry never redeem a code", async t => {
      const first = await start();
      await finish({ ...first, state: "different" }, "failed");
      await finish({ ...first, flow: "" }, "failed");
      await finish({ ...first, actor: other }, "failed");
      await finish({ ...first, actor: await own() }, "failed");
      await finish(first, "canceled", "error=access_denied");
      await finish(first, "failed");
      const signedOut = await start(await own());
      await pool.query("DELETE FROM user_sessions WHERE token_hash=$1", [sessions.at(-1)]);
      await finish(signedOut, "failed");
      const expired = await start();
      const now = Date.now();
      t.mock.method(Date, "now", () => now + 600_001);
      await finish(expired, "failed");
      assert.equal(calls.codes.length, 0);
    });

    await t.test("missing refresh token or scope never saves credentials or creates a calendar", async () => {
      for (const change of [{ refresh_token: undefined }, { scope: scope + ".other" }, { scope: undefined }]) {
        calls.grant = { ...token, ...change };
        await finish(await start(), "failed");
      }
      delete calls.grant;
      assert.equal(calls.created.length, 0);
      assert.equal(await row(), undefined);
      calls.disabled = true;
      await finish(await start(), "disabled");
      calls.disabled = false;
      assert.equal(await row(), undefined);
    });

    await t.test("a database failure after creation removes just the newly created calendar", async () => {
      await pool.query("ALTER TABLE calendar_connections ADD CONSTRAINT fail_save CHECK (status <> 'active')");
      try { await finish(await start(), "failed"); }
      finally { await pool.query("ALTER TABLE calendar_connections DROP CONSTRAINT fail_save"); }
      assert.equal(calls.created.length, 1);
      assert.deepEqual(calls.deleted, [calls.created[0].id]);
      assert.equal(await row(), undefined);
    });

    await t.test("concurrent replay and a disconnect during the authorization exchange cannot restore access", async () => {
      const flow = await start();
      const entered = Promise.withResolvers(), resume = Promise.withResolvers();
      calls.delayGrant = () => { entered.resolve(); return resume.promise; };
      const before = calls.codes.length;
      const pending = finish(flow, "failed");
      try {
        await Promise.race([entered.promise, pending.then(() => assert.fail("Expected token exchange"))]);
        await finish(flow, "failed");
        await disconnect(false);
      } finally {
        delete calls.delayGrant;
        resume.resolve();
      }
      await pending;
      assert.equal(calls.codes.length, before + 1);
      assert.equal(await row(), undefined);
      assert.deepEqual(calls.revoked, ["privateRefresh"]);
    });

    await t.test("PKCE, encrypted credentials and status are scoped to one athlete", async () => {
      const flow = await start();
      await finish(flow);
      await finish(flow, "failed");
      const code = calls.codes.at(-1);
      assert.equal(hash(code.code_verifier, "base64url"), flow.challenge);
      assert.deepEqual(code, { code: "privateCode", code_verifier: code.code_verifier, grant_type: "authorization_code",
        redirect_uri: callback, client_id: setup.GOOGLE_CLIENT_ID, client_secret: setup.GOOGLE_CLIENT_SECRET });
      const result = await row();
      assert.deepEqual(calls.created.at(-1), { id: result.calendar_id, summary: "Unified Fitness", timeZone: zone });
      assert.equal(result.status, "active");
      assert.doesNotMatch(result.credentials, /private/);
      assert.equal((await api.keys.unseal(alice, "google", result.credentials)).refreshToken, token.refresh_token);
      await assert.rejects(api.keys.unseal(bob, "google", result.credentials));
      assert.equal((await request("status")).data.status, "active");
      assert.equal((await request("status", null, { actor: other })).data.status, "disconnected");
      await request("time-zone", { timeZone: "Europe/Paris" }, { actor: other });
      await disconnect(true, other);
      await request("time-zone", { timeZone: "Invalid" }, { status: 400 });
      assert.equal((await row()).time_zone, zone);
      await request("time-zone", { timeZone: "America/Denver" });
      assert.equal((await settle()).time_zone, "America/Denver");
    });

    await t.test("keep and reconnect reuse the calendar and entries, changing Google accounts starts over", async () => {
      const id = (await row()).calendar_id;
      await pool.query(`INSERT INTO calendar_entries (user_id,plan_id,session_id,event_id,date,hash)
        VALUES ($1,52,$2,'abcde','2000-01-01',$3)`, [alice, randomUUID(), "f".repeat(64)]);
      assert.deepEqual(await disconnect(false), { warning: false });
      assert.equal((await row()).credentials, null);
      assert.equal((await row()).calendar_id, id);
      assert.equal(calls.revoked.at(-1), "privateRefresh");
      assert.ok(!calls.deleted.includes(id));
      await finish(await start());
      assert.equal((await row()).calendar_id, id);
      assert.equal((await row()).time_zone, "America/Denver");
      assert.equal(await count(), 1);
      calls.account = "two";
      await finish(await start());
      assert.notEqual((await row()).calendar_id, id);
      assert.equal(await count(), 0);
      assert.ok(!calls.deleted.includes(id));
    });

    await t.test("remove deletes the app calendar and revokes access, offline disconnect still clears local tokens", async () => {
      const id = (await row()).calendar_id;
      assert.deepEqual(await disconnect(true), { warning: false });
      assert.equal((await row()).calendar_id, null);
      assert.equal(calls.deleted.at(-1), id);
      await finish(await start());
      assert.notEqual((await row()).calendar_id, id);
      calls.offline = true;
      assert.deepEqual(await disconnect(true), { warning: true });
      assert.equal((await row()).credentials, null);
      assert.equal((await row()).status, "disconnected");
    });
  });
}
