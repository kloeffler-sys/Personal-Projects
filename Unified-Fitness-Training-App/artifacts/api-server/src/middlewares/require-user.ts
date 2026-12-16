import { trustedOrigin } from "../lib/origin";
import { createHash, randomBytes } from "node:crypto";
import type { CookieOptions, Request, RequestHandler, Response } from "express";
import { and, eq, gt, lte, or } from "drizzle-orm";
import { db, usersTable, userSessionsTable } from "@workspace/db";

const sessionCookie = "uft_session";
const oneMonth = 30 * 24 * 60 * 60 * 1000;
const cookieOptions = (): CookieOptions => ({
  httpOnly: true, sameSite: "lax", path: "/api", secure: process.env.NODE_ENV === "production",
});
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export const checkOrigin: RequestHandler = (req, res, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !trustedOrigin(req)) {
    res.status(403).json({ error: "Open the app at its configured address before saving." });
    return;
  }
  next();
};

function requestHash(req: Request) {
  const token = req.cookies?.[sessionCookie];
  return typeof token === "string" && /^[\w-]{43}$/.test(token) ? digest(token) : null;
}

export const requireUser: RequestHandler = async (req, res, next) => {
  const token = requestHash(req);
  const [user] = token ? await db.select({ id: usersTable.id, email: usersTable.email })
    .from(userSessionsTable).innerJoin(usersTable, eq(usersTable.id, userSessionsTable.userId))
    .where(and(eq(userSessionsTable.tokenHash, token), gt(userSessionsTable.expiresAt, new Date()))) : [];
  const expected = req.get("X-UFT-Athlete");
  if (!user || !token || (expected !== undefined && String(user.id) !== expected)) {
    res.status(401).json({ error: "Sign in to continue." });
    return;
  }
  req.userId = user.id;
  req.userEmail = user.email;
  req.sessionHash = token;
  next();
};

// OAuth callbacks use the server-side state issued at authorization time.
// A changed, expired or signed-out browser session must never accept the grant.
export const callbackSession: RequestHandler = async (req, _res, next) => {
  const token = requestHash(req);
  if (token) {
    const [match] = await db.select({ hash: userSessionsTable.tokenHash }).from(userSessionsTable)
      .where(and(eq(userSessionsTable.tokenHash, token), gt(userSessionsTable.expiresAt, new Date())));
    if (match) req.sessionHash = match.hash;
  }
  next();
};

// Future password recovery must invalidate every session for the affected user.
export async function revokeUserSessions(userId: number) {
  await db.delete(userSessionsTable).where(eq(userSessionsTable.userId, userId));
}

export async function startSession(req: Request, res: Response, userId: number) {
  const old = requestHash(req);
  const token = randomBytes(32).toString("base64url");
  await db.transaction(async tx => {
    await tx.delete(userSessionsTable).where(or(lte(userSessionsTable.expiresAt, new Date()),
      old ? eq(userSessionsTable.tokenHash, old) : undefined));
    await tx.insert(userSessionsTable).values({
      tokenHash: digest(token), userId, expiresAt: new Date(Date.now() + oneMonth),
    });
  });
  res.cookie(sessionCookie, token, { ...cookieOptions(), maxAge: oneMonth });
}

export async function endSession(req: Request, res: Response) {
  const token = requestHash(req);
  if (token) await db.delete(userSessionsTable).where(eq(userSessionsTable.tokenHash, token));
  res.clearCookie(sessionCookie, cookieOptions());
}
