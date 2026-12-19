import assert from "node:assert/strict"
import test from "node:test"
import { devEnvironment, hostnameFor, serveState } from "./tailscale-config.mjs"

const host = "training-mac.example.ts.net"
const origin = "https://" + host
const online = { BackendState: "Running", Self: { DNSName: host + "." } }

test("reads an exact Tailscale host with or without the DNS root dot", () => {
  assert.equal(hostnameFor(online), host)
  assert.equal(hostnameFor({ ...online, Self: { DNSName: host } }), host)
})

test("requires an active connection even when a saved name is present", () => {
  for (const BackendState of ["NeedsLogin", "Stopped", undefined]) {
    assert.throws(() => hostnameFor({ ...online, BackendState }), /sign in/)
  }
})

test("missing, invalid or disabled MagicDNS points to the DNS settings", () => {
  for (const DNSName of [undefined, 42, "", "laptop.local.", "nots.net", ".ts.net", "*.ts.net", host + ".example.org", host + ":443"]) {
    assert.throws(() => hostnameFor({ ...online, Self: { DNSName } }), /https:\/\/login\.tailscale\.com\/admin\/dns/)
  }
  assert.throws(() => hostnameFor({ ...online, CurrentTailnet: { MagicDNSEnabled: false } }), /MagicDNS/)
})

test("appends the exact host once and keeps the web and API ports separate", () => {
  const defaults = devEnvironment({}, host)
  assert.equal(defaults.UFT_ALLOWED_HOSTS, host)
  assert.equal(defaults.UFT_APP_ORIGIN, origin)
  assert.equal(defaults.UFT_WEB_PORT, "5173")
  assert.equal(defaults.UFT_TAILSCALE, "1")
  const original = { PORT: "5200", UFT_LAN: "1", UFT_ALLOWED_HOSTS: " lab.example, ,office.example ", UFT_APP_ORIGIN: origin }
  const env = devEnvironment(original, host)
  assert.equal(env.UFT_ALLOWED_HOSTS, "lab.example,office.example," + host)
  assert.equal(devEnvironment({ UFT_ALLOWED_HOSTS: env.UFT_ALLOWED_HOSTS }, host).UFT_ALLOWED_HOSTS, env.UFT_ALLOWED_HOSTS)
  assert.equal(env.UFT_WEB_PORT, "5200")
  assert.equal(env.PORT, "8080")
  assert.equal("UFT_LAN" in env, false)
  assert.equal(original.UFT_LAN, "1")
})

test("rejects conflicting origins, deployments and unusable ports", () => {
  assert.throws(() => devEnvironment({ UFT_APP_ORIGIN: "https://example.com" }, host), /UFT_APP_ORIGIN/)
  assert.throws(() => devEnvironment({ NODE_ENV: "production" }, host), /local development/)
  for (const PORT of ["0", "65536", "8080", "5173.5", "not-a-port"]) {
    assert.throws(() => devEnvironment({ PORT }, host), /PORT/)
  }
})

test("only a private, dedicated matching Serve route can be cleaned up", () => {
  const key = host + ":443"
  const route = { TCP: { 443: { HTTPS: true } }, Web: {
    [key]: { Handlers: { "/": { Proxy: "http://127.0.0.1:5173" } } },
  } }
  const state = config => serveState(config, host, "5173")
  assert.equal(state({}), "empty")
  assert.equal(state(null), "conflict")
  assert.equal(state({ TCP: { 8443: { HTTPS: true } } }), "empty")
  assert.equal(state(route), "matching")
  assert.equal(serveState(route, host, "5200"), "conflict")
  assert.equal(state({ ...route, AllowFunnel: { [key]: true } }), "conflict")
  assert.equal(state({ Foreground: { other: route } }), "conflict")
  assert.equal(state({ TCP: route.TCP }), "conflict")
  route.Web[key].Handlers["/other"] = { Text: "keep" }
  assert.equal(state(route), "shared")
})
