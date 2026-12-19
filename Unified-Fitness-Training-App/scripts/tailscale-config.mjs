export const dnsHelp = "Enable MagicDNS and HTTPS Certificates at https://login.tailscale.com/admin/dns"

export function hostnameFor(status) {
  if (status?.BackendState !== "Running") throw new Error("Open Tailscale, sign in and switch it on, then try again.")
  const name = status.Self?.DNSName
  const host = typeof name === "string" ? name.replace(/\.$/, "").toLowerCase() : ""
  if (!host || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+ts\.net$/.test(host) ||
      status.CurrentTailnet?.MagicDNSEnabled === false) {
    throw new Error(dnsHelp)
  }
  return host
}

export function devEnvironment(env, host) {
  const origin = "https://" + host
  if (env.UFT_APP_ORIGIN && env.UFT_APP_ORIGIN !== origin) {
    throw new Error("UFT_APP_ORIGIN is already set to a different address. Clear it before running pnpm dev:tailscale.")
  }
  if (env.REPL_ID || env.REPLIT_DEPLOYMENT || env.REPLIT_DEV_DOMAIN || env.NODE_ENV === "production") {
    throw new Error("Run pnpm dev:tailscale in local development on your computer.")
  }
  const port = Number(env.PORT ?? 5173)
  if (!Number.isInteger(port) || port < 1 || port > 65535 || port === 8080) {
    throw new Error("Choose a web PORT from 1 to 65535. The API uses 8080.")
  }
  const hosts = new Set((env.UFT_ALLOWED_HOSTS ?? "").split(",").map(item => item.trim()).filter(Boolean))
  hosts.add(host)
  const { UFT_LAN, ...base } = env
  return { ...base, UFT_ALLOWED_HOSTS: [...hosts].join(","), UFT_APP_ORIGIN: origin,
    UFT_TAILSCALE: "1", UFT_WEB_PORT: String(port), PORT: "8080" }
}

// Serve status uses TCP[port] and Web[host:port].Handlers[path]. Never
// overwrite a different root, remove another path, or start on a public route.
export function serveState(config, host, port) {
  if (!config || typeof config !== "object" || Array.isArray(config)) return "conflict"
  const address = host + ":443"
  const web = Object.keys(config.Web ?? {}).filter(key => key.endsWith(":443"))
  const tcp = config.TCP?.["443"]
  if (Object.entries(config.AllowFunnel ?? {}).some(([key, enabled]) => enabled && key.endsWith(":443")) ||
    Object.values(config.Foreground ?? {}).some(entry => entry.TCP?.["443"] || entry.Web?.[address])) return "conflict"
  if (!tcp && !web.length) return "empty"
  const handlers = config.Web?.[address]?.Handlers
  const proxy = handlers?.["/"]?.Proxy
  if (!tcp?.HTTPS || !["127.0.0.1", "localhost"].some(h =>
    proxy === "http://" + h + ":" + port || proxy === "http://" + h + ":" + port + "/")) return "conflict"
  return web.length === 1 && Object.keys(handlers).length === 1 ? "matching" : "shared"
}
