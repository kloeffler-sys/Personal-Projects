import assert from "node:assert/strict";
import test from "node:test";
import { trustedOrigin } from "../src/lib/origin.ts";

const phone = "http://192.168.1.23:5173";
const computer = "http://localhost:5173";
const tailnet = "https://training.example.ts.net";
const check = value => trustedOrigin({ get: name => name === "Origin" ? value : undefined });

test("phone access is opt-in and requires a private HTTP origin on the web port", t => {
  t.mock.property(process, "env", { NODE_ENV: "development" });
  assert.equal(check(phone), undefined);
  assert.equal(check("http://training.local:5173"), undefined);
  assert.equal(check(computer), computer);
  process.env.UFT_LAN = "1";
  for (const host of ["10.0.0.1", "172.16.0.1", "172.31.255.254", "192.168.1.23", "training.local", "gym.mac.local"]) {
    const origin = "http://" + host + ":5173";
    assert.equal(check(origin), origin);
  }
  for (const origin of [undefined, "null", "invalid", "https://10.1.2.3:5173", "http://8.8.8.8:5173",
    "http://172.15.0.1:5173", "http://172.32.0.1:5173", "http://192.169.0.1:5173", "http://10.2.3.4:8080",
    "http://training.local.evil:5173", "http://.local:5173", "http://10.example:5173", "http://10.0.0.555:5173",
    "http://other@10.0.0.1:5173", phone + "/path", phone + "?query"]) {
    assert.equal(check(origin), undefined, origin);
  }
  process.env.UFT_WEB_PORT = "5200";
  assert.equal(check(phone), undefined);
  for (const origin of ["http://192.168.1.23:5200", "http://localhost:5200", "http://127.0.0.1:5200"]) {
    assert.equal(check(origin), origin);
  }
});

test("an exact development HTTPS origin supplements localhost without enabling LAN", t => {
  t.mock.property(process, "env", { NODE_ENV: "development", UFT_APP_ORIGIN: tailnet });
  assert.equal(check(computer), computer);
  assert.equal(check("http://127.0.0.1:5173"), "http://127.0.0.1:5173");
  assert.equal(check(tailnet), tailnet);
  assert.equal(check(tailnet + ".evil"), undefined);
  assert.equal(check(phone), undefined);
  process.env.UFT_APP_ORIGIN = phone;
  assert.equal(check(phone), undefined);
});

test("production ignores the LAN flag and preserves the existing configured-only or default origins", t => {
  t.mock.property(process, "env", { NODE_ENV: "production" });
  for (const flag of ["0", "1"]) {
    process.env.UFT_LAN = flag;
    delete process.env.UFT_APP_ORIGIN;
    assert.equal(check(computer), computer);
    assert.equal(check(phone), undefined);
    assert.equal(check("http://training.local:5173"), undefined);
    process.env.UFT_APP_ORIGIN = tailnet;
    assert.equal(check(tailnet), tailnet);
    assert.equal(check(computer), undefined);
    assert.equal(check(phone), undefined);
  }
});
