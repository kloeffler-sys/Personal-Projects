import { randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { hash, verify } from "@node-rs/argon2";
import { eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, usersTable } from "@workspace/db";
import { checkOrigin, digest, endSession, requireUser, startSession } from "../middlewares/require-user";

const router = Router();
const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(12).max(256),
  claimCode: z.string().max(256).optional(),
});
const hashPassword = (password: string) => hash(password, {
  // 2 = Argon2id in @node-rs/argon2 (its ambient const enum cannot be imported with isolatedModules).
  algorithm: 2, memoryCost: 65536, timeCost: 3, parallelism: 1,
});
// Spend the same password-verification work for unknown and unclaimed users.
let fallback: Promise<string> | undefined;

const period = 15 * 60_000;
const buckets = new Map<string, { count: number; until: number }>();
setInterval(() => {
  for (const [key, value] of buckets) if (value.until <= Date.now()) buckets.delete(key);
}, period).unref();

function exceeded(key: string, max: number) {
  let entry = buckets.get(key);
  if (!entry || entry.until <= Date.now()) {
    if (buckets.size >= 50_000) return true;
    entry = { count: 0, until: Date.now() + period };
    buckets.set(key, entry);
  }
  return ++entry.count > max;
}
const limit: RequestHandler = (req, res, next) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (exceeded("ip/" + req.ip, 40) || exceeded("email/" + digest(email), 8)) {
    res.set("Retry-After", String(period / 1000)).status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
    return;
  }
  return next();
};

function canClaim(code: string | undefined) {
  const expected = process.env.UFT_BOOTSTRAP_TOKEN;
  return !!expected && expected.length >= 32 && !!code &&
    timingSafeEqual(Buffer.from(digest(expected)), Buffer.from(digest(code)));
}

router.use("/auth", checkOrigin);
router.get("/auth/me", requireUser, (req, res) => {
  res.json({ id: req.userId, email: req.userEmail });
});

router.post("/auth/signup", limit, async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Use a valid email and a password between 12 and 256 characters." });
    return;
  }
  const { email, password, claimCode } = parsed.data;
  const passwordHash = await hashPassword(password);
  const result = await db.transaction(async tx => {
    // Hold the unclaimed owner row until a single signup has claimed its data.
    const [owner] = await tx.select().from(usersTable).where(isNull(usersTable.passwordHash)).for("update");
    if (owner) {
      if ((owner.email !== "owner@bootstrap.invalid" && owner.email !== email) || !canClaim(claimCode)) {
        return { claimRequired: true } as const;
      }
      const [claimed] = await tx.update(usersTable).set({ passwordHash, email })
        .where(eq(usersTable.id, owner.id)).returning({ id: usersTable.id, email: usersTable.email });
      return claimed;
    }
    const [created] = await tx.insert(usersTable).values({ email, passwordHash }).onConflictDoNothing()
      .returning({ id: usersTable.id, email: usersTable.email });
    return created;
  });
  if (!result) {
    res.status(409).json({ error: "Unable to create that account. Try signing in." });
    return;
  }
  if ("claimRequired" in result) {
    res.status(409).json({ code: "claim_required", error: "The original athlete must claim this log first. Enter the configured email and one-time setup code." });
    return;
  }
  await startSession(req, res, result.id);
  res.status(201).json(result);
});

router.post("/auth/login", limit, async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  const [user] = parsed.success ? await db.select().from(usersTable).where(eq(usersTable.email, parsed.data.email)) : [];
  const stored = user?.passwordHash ?? await (fallback ??= hashPassword(randomBytes(32).toString("hex")));
  const valid = await verify(stored, parsed.success ? parsed.data.password : "");
  if (!user?.passwordHash || !valid || !parsed.success) {
    res.status(401).json({ error: "Email or password is incorrect." });
    return;
  }
  await startSession(req, res, user.id);
  res.json({ id: user.id, email: user.email });
});

router.post("/auth/logout", (req, res, next) => {
  if (req.get("X-UFT-Athlete") !== undefined) return requireUser(req, res, next);
  return next();
}, async (req, res) => {
  await endSession(req, res);
  res.sendStatus(204);
});

export default router;
