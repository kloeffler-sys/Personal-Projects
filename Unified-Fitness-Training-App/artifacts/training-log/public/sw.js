// Vite stamps the production copy. Other apps (and other UFT base paths)
// can share an origin, so only remove earlier versions of this scope.
const scope = new URL(self.registration.scope)
const prefix = "uft-shell:" + scope.pathname + ":"
const version = prefix + "plex-__UFT_BUILD_ID__"
const shell = new URL("index.html", scope)
const fonts = "__UFT_FONTS__"
const icons = new Set([
  "favicon.svg", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png",
].map(file => new URL(file, scope).href))

function isAsset(url) {
  return url.origin === scope.origin && !url.search && url.pathname.startsWith(scope.pathname) &&
    /^assets\/[^/]+-[\w-]{8}\.[\w.]+$/.test(url.pathname.slice(scope.pathname.length))
}

// Cache only the unrendered shell, icons and hashed assets. Never save a
// navigation response, account page, API response or draft.
async function installShell() {
  const cache = await caches.open(version)
  const options = { credentials: "omit", redirect: "error", cache: "reload" }
  const response = await fetch(shell, options)
  if (!response.ok) throw new Error("Could not load the app shell")
  const html = await response.clone().text()
  const assets = new Set(icons)
  for (const file of fonts) {
    const url = new URL(file, scope)
    if (isAsset(url)) assets.add(url.href)
  }
  for (const [, path] of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
    const url = new URL(path, shell)
    if (isAsset(url)) assets.add(url.href)
  }
  await cache.addAll([...assets].map(url => new Request(url, options)))
  await cache.put(shell, response)
}

self.addEventListener("install", event => event.waitUntil(installShell()))

self.addEventListener("activate", event => event.waitUntil((async () => {
  const keys = await caches.keys()
  await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== version).map(key => caches.delete(key)))
  await self.clients.claim()
})()))

self.addEventListener("message", event => {
  if (event.data === "ACTIVATE_UPDATE") event.waitUntil(self.skipWaiting())
})

async function navigate(request) {
  try {
    return await fetch(request)
  } catch {
    // The cached app checks for a valid draft and requires a new session
    // check before rendering any data. Storage itself may also be unavailable.
    const cached = await caches.match(shell, { cacheName: version }).catch(() => undefined)
    return cached ?? new Response(`<!doctype html><html lang="en">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <title>UFT · Offline</title>
      <style>body{font:1rem system-ui;color-scheme:light dark;margin:15vh auto;padding:1.5rem;max-width:26rem}</style>
      <h1>You're offline.</h1><p>Reconnect and reload to open your training log.</p>
      <a href="">Try again</a></html>`, { headers: { "Content-Type": "text/html; charset=utf-8" } })
  }
}

async function staticAsset(request) {
  const cache = await caches.open(version).catch(() => null)
  // Vite may send Vary: Origin. Module loads send Origin even when the
  // same-origin install fetch didn't. Only versioned public files reach here.
  const cached = await cache?.match(request, { ignoreVary: true })
  if (cached) return cached
  const response = await fetch(request)
  if (cache && response.status === 200 && !response.redirected) {
    await cache.put(request, response.clone()).catch(() => {})
  }
  return response
}

self.addEventListener("fetch", event => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return
  if (/^\/api(?:\/|$)/.test(url.pathname) || /^api(?:\/|$)/.test(url.pathname.slice(scope.pathname.length))) return
  if (request.mode === "navigate") event.respondWith(navigate(request))
  else if ((isAsset(url) || icons.has(url.href)) && !request.headers.has("Range")) event.respondWith(staticAsset(request))
})
