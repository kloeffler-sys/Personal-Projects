import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { createServer } from "node:net"
import { dirname, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { devEnvironment, dnsHelp, hostnameFor, serveState } from "./tailscale-config.mjs"

const run = (cli, ...args) => spawnSync(cli, args, { encoding: "utf8", timeout: 12000 })
function findTailscale() {
  for (const name of ["tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"]) {
    if (run(name, "version").error?.code !== "ENOENT") return name
  }
  throw new Error("Install Tailscale from https://tailscale.com/download and sign in. On Mac you can also enable the CLI in Tailscale’s menu bar settings.")
}

function readStatus(cli, ...args) {
  const result = run(cli, ...args, "status", "--json")
  if (result.status === 0) {
    try { return JSON.parse(result.stdout) } catch { /* Keep private status data out of the log. */ }
  }
  throw new Error("Couldn’t read Tailscale status. Open Tailscale, sign in and switch it on.")
}

async function checkPort(port) {
  const server = createServer()
  try {
    server.listen(Number(port), "127.0.0.1")
    await once(server, "listening")
  } catch {
    throw new Error("Port " + port + " is unavailable. Stop any earlier fitness app with Ctrl+C and try again.")
  } finally {
    server.close()
  }
}

function showAddress(url) {
  console.log("\n  UNIFIED FITNESS TRAINING\n\n  " + url + "\n")
  console.log("Only devices signed in to your Tailscale account can open this.")
  const qr = spawnSync("qrcode-terminal", [url], { input: url + "\n", encoding: "utf8" })
  if (qr.status === 0 && qr.stdout) console.log(qr.stdout)
  else {
    // Node installations often bundle the QR tool with npm.
    const bundled = resolve(dirname(process.execPath), "../lib/node_modules/npm/node_modules/qrcode-terminal")
    if (existsSync(bundled)) {
      spawnSync(process.execPath, ["-e", "require(process.argv[1]).generate(process.argv[2], {small:true})",
        bundled, url], { stdio: ["ignore", "inherit", "ignore"] })
    }
  }
  console.log("Keep your Mac awake. Press Ctrl+C here to stop.\n")
}

async function main() {
  const cli = findTailscale()
  const status = readStatus(cli)
  const host = hostnameFor(status)
  const url = "https://" + host
  if (process.argv.includes("--check")) {
    console.log("Tailscale is connected. The app would use " + url)
    if (status.CertDomains === null) console.log("If HTTPS is not enabled yet: " + dnsHelp)
    return
  }

  const env = devEnvironment(process.env, host)
  const port = env.UFT_WEB_PORT
  await checkPort(port)
  await checkPort(8080)
  const sharing = () => serveState(readStatus(cli, "serve"), host, port)
  const initial = sharing()
  if (initial === "conflict") {
    throw new Error("Tailscale port 443 is already in use or public. Check tailscale serve status. Nothing was changed.")
  }

  let child, stopping = false, created = false
  function stop() {
    if (stopping) return
    stopping = true
    if (child?.pid) {
      // Signal the whole pnpm process group, including Vite and Express.
      try { process.kill(-child.pid, "SIGTERM") } catch (error) {
        // macOS can return EPERM for an already-exited process group.
        if (error.code !== "ESRCH" && child.exitCode === null && child.signalCode === null) {
          child.kill("SIGTERM")
        }
      }
    }
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop)

  try {
    if (initial === "empty") {
      const result = run(cli, "serve", "--bg", port)
      const link = (result.stderr + "\n" + result.stdout).match(/https:\/\/login\.tailscale\.com\/[^\s]+/)
      if (result.status !== 0 && link) {
        throw new Error("Enable HTTPS for Serve here (leave Funnel unchecked): " + link[0] + "\nThen run pnpm dev:tailscale again.")
      }
      const current = sharing()
      created = current === "matching"
      if (!created) {
        throw new Error("Tailscale Serve could not start. " + (link?.[0] ?? dnsHelp) + "\nThen run pnpm dev:tailscale again.")
      }
    } else {
      console.log("Using your existing Tailscale Serve route. It will be left in place.")
    }
    child = spawn("pnpm", ["dev"], { env, stdio: "inherit", detached: true })
    const exited = once(child, "exit")
    const readiness = async () => {
      while (!stopping) {
        try {
          // Avoid Vite proxy errors while Express is still compiling.
          const health = await fetch("http://127.0.0.1:8080/api/healthz", { signal: AbortSignal.timeout(1500) })
          if (health.ok && (await health.json()).status === "ok") {
            const response = await fetch("http://127.0.0.1:" + port + "/api/healthz", { signal: AbortSignal.timeout(1500) })
            if (response.ok && (await response.json()).status === "ok") return
          }
        } catch { /* Vite and the API start separately. */ }
        await delay(350)
      }
    }
    if (await Promise.race([readiness().then(() => true), exited.then(() => false)]) && !stopping) showAddress(url)
    const [code] = await exited
    if (!stopping && code !== 0) {
      throw new Error("The app stopped unexpectedly. Check your database settings and run pnpm dev to see the server details.")
    }
  } finally {
    stop()
    if (created) {
      const current = sharing()
      if (current === "matching") {
        const off = run(cli, "serve", "--https=443", "off")
        if (off.status !== 0 || sharing() !== "empty") {
          throw new Error("The servers stopped. Check tailscale serve status to confirm that sharing is off.")
        }
      } else if (current !== "empty") {
        throw new Error("The Serve settings changed. They were left in place. Check tailscale serve status.")
      }
    }
    if (child) console.log("Stopped. Your Mac is no longer sharing the app.")
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
