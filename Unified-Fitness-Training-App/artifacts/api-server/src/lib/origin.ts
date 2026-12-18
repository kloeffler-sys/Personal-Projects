import { isIPv4 } from "node:net";
import type { Request } from "express";

const defaults = ["http://127.0.0.1:5173", "http://localhost:5173"];
export const loopbackOrigin = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

// A phone or tailnet origin can log workouts, but cannot receive OAuth codes.
export function localDevelopment() {
  return process.env.NODE_ENV !== "production" &&
    !process.env.REPL_ID && !process.env.REPLIT_DEPLOYMENT && !process.env.REPLIT_DEV_DOMAIN;
}

function privateHost(host: string) {
  if (!isIPv4(host)) return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+local$/.test(host);
  const [first, second] = host.split(".").map(Number);
  return first === 10 || (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168);
}

export function trustedOrigin(req: Request) {
  const origin = req.get("Origin");
  if (!origin) return;
  const configured = process.env.UFT_APP_ORIGIN;
  if (origin === configured && (origin.startsWith("https://") || loopbackOrigin.test(origin))) return origin;
  if (configured && process.env.NODE_ENV === "production") return;
  if (defaults.includes(origin)) return origin;
  if (!localDevelopment() || process.env.UFT_LAN !== "1") return;

  // Compare the canonical origin too. Reject paths, credentials and malformed addresses.
  const url = URL.parse(origin);
  if (!url || url.origin !== origin || url.protocol !== "http:" ||
      Number(url.port || 80) !== Number(process.env.UFT_WEB_PORT ?? 5173)) return;
  return url.hostname === "localhost" || url.hostname === "127.0.0.1" || privateHost(url.hostname)
    ? origin : undefined;
}
