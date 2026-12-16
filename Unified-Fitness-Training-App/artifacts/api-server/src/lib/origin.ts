import type { Request } from "express";

export function trustedOrigin(req: Request) {
  const origin = req.get("Origin");
  const allowed = process.env.UFT_APP_ORIGIN ? [process.env.UFT_APP_ORIGIN]
    : ["http://127.0.0.1:5173", "http://localhost:5173"];
  return origin && allowed.includes(origin) && (origin.startsWith("https://") ||
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) ? origin : undefined;
}
