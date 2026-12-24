import { randomBytes } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import {
  db, planFollowsTable as follows, planInvitesTable as invites, planSessionLinksTable as links,
  trainingPlansTable as plans, trainingProfileTable as profiles,
} from "@workspace/db";
import { compareSessions, planSessionCounts, planStatus, type PlanSession } from "@workspace/planning";
import type { Tx } from "../lib/plan-links";
import { athleteDay, conflictingPlan, lockPlanSlots, overlapError, serverDay } from "../lib/plan-lifecycle";
import { detachFollow, isFollowed, joinPlan, readonlyPlanError, sharingName } from "../lib/plan-sync";

const router = Router();
const capacity = 50;
const idSchema = z.coerce.number().int().positive().max(2147483647);
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const inactive = { status: 404, error: "This invite link isn't active. Ask for a new one." };
const notFound = { status: 404, error: "Plan or follower not found." };
const needsName = { status: 400, error: "Choose a display name before sharing a plan." };
const invalidDay = { status: 400, error: "Check today's date and try again." };

function active(plan: typeof plans.$inferSelect, today: string) {
  const status = planStatus(plan, today);
  return plan.startDate && (status === "active" || status === "upcoming");
}

async function displayName(tx: Tx, userId: number) {
  const [profile] = await tx.select({ name: profiles.displayName }).from(profiles).where(eq(profiles.userId, userId));
  return sharingName(profile?.name);
}

async function ownedPlan(tx: Tx, userId: number, id: string, mode: "share" | "update" = "update") {
  const planId = idSchema.safeParse(id);
  if (!planId.success) return;
  const [plan] = await tx.select().from(plans).where(and(eq(plans.userId, userId), eq(plans.id, planId.data))).for(mode);
  return plan;
}

async function invitedPlan(tx: Tx, value: unknown, today: string, mode: "share" | "update") {
  const token = tokenSchema.safeParse(value);
  if (!token.success) return;
  const [invite] = await tx.select({ planId: invites.planId }).from(invites).where(eq(invites.token, token.data));
  if (!invite) return;
  const [source] = await tx.select().from(plans).where(eq(plans.id, invite.planId)).for(mode);
  if (!source || !active(source, today)) return;
  // A save or link rotation can finish while we wait for the source lock.
  const [current] = await tx.select({ token: invites.token }).from(invites).where(eq(invites.planId, source.id));
  return current?.token === token.data ? source : undefined;
}

async function membership(tx: Tx, planId: number, userId: number) {
  const rows = await tx.select({ copyPlanId: follows.copyPlanId, userId: follows.userId })
    .from(follows).where(eq(follows.sourcePlanId, planId));
  return { copyPlanId: rows.find(row => row.userId === userId)?.copyPlanId ?? null, full: rows.length >= capacity };
}

type Progress = Pick<PlanSession, "id" | "date" | "title" | "sport"> & {
  status: "planned" | "completed" | "skipped";
};

async function followersFor(tx: Tx, planId: number) {
  const people = await tx.select({
    id: follows.id, displayName: profiles.displayName, shareProgress: follows.shareProgress,
  }).from(follows).leftJoin(profiles, eq(profiles.userId, follows.userId))
    .where(eq(follows.sourcePlanId, planId)).orderBy(follows.id);
  const sharing = people.filter(p => p.shareProgress).map(p => p.id);
  const sessions = new Map<number, Progress[]>();
  if (sharing.length) {
    // Do not read any private follower's sessions. Project just the permitted
    // fields from schedule JSON and status from links, never workout details.
    const rows = await tx.select({
      followId: follows.id, endedOn: plans.endedOn, id: sql<string>`session->>'id'`, date: sql<string>`session->>'date'`,
      title: sql<string>`session->>'title'`, sport: sql<PlanSession["sport"]>`session->>'sport'`, status: links.status,
    }).from(follows)
      .innerJoin(plans, and(eq(plans.id, follows.copyPlanId), eq(plans.userId, follows.userId)))
      .crossJoin(sql`lateral jsonb_array_elements(${plans.programming}->'sessions') with ordinality as schedule(session, position)`)
      .leftJoin(links, and(eq(links.planId, plans.id), eq(links.sessionId, sql`(session->>'id')::uuid`)))
      .where(and(eq(follows.sourcePlanId, planId), inArray(follows.id, sharing), eq(follows.shareProgress, true),
        sql`(session->>'date')::date >= ${follows.joinedOn}`))
      .orderBy(follows.id, sql`schedule.position`);
    for (const { followId, endedOn, id, date, title, sport, status } of rows) {
      if (!planSessionCounts({ endedOn }, { date, status: status ?? "planned" })) continue;
      const list = sessions.get(followId) ?? [];
      list.push({ id, date, title, sport, status: status ?? "planned" });
      sessions.set(followId, list);
    }
  }
  return people.map(({ id, displayName, shareProgress }) => {
    const name = sharingName(displayName) ?? "Athlete";
    return shareProgress ? { id, displayName: name, shareProgress, sessions: sessions.get(id) ?? [] }
      : { id, displayName: name, shareProgress };
  });
}

router.get("/plans/:id/sharing", async (req, res) => {
  const state = await db.transaction(async tx => {
    const plan = await ownedPlan(tx, req.userId, req.params.id, "share");
    if (!plan || await isFollowed(tx, plan.id)) return;
    const [invite] = await tx.select({ token: invites.token }).from(invites).where(eq(invites.planId, plan.id));
    return { token: invite?.token ?? null, followers: await followersFor(tx, plan.id) };
  });
  if (!state) return res.status(404).json({ error: notFound.error });
  return res.json(state);
});

router.post("/plans/:id/invite", async (req, res) => {
  const result = await db.transaction(async tx => {
    const plan = await ownedPlan(tx, req.userId, req.params.id);
    if (!plan) return notFound;
    if (await isFollowed(tx, plan.id)) return { status: 409, error: readonlyPlanError };
    if (!active(plan, serverDay())) return { status: 400, error: "Choose a plan with a start date that hasn't ended." };
    if (!await displayName(tx, req.userId)) return needsName;
    const [existing] = await tx.select({ token: invites.token }).from(invites).where(eq(invites.planId, plan.id));
    if (existing) return existing;
    const token = randomBytes(32).toString("base64url");
    await tx.insert(invites).values({ planId: plan.id, token });
    return { token };
  });
  if ("error" in result) return res.status(result.status).json({ error: result.error });
  return res.json({ token: result.token });
});

router.delete("/plans/:id/invite", async (req, res) => {
  const owned = await db.transaction(async tx => {
    const plan = await ownedPlan(tx, req.userId, req.params.id);
    if (!plan || await isFollowed(tx, plan.id)) return false;
    await tx.delete(invites).where(eq(invites.planId, plan.id));
    return true;
  });
  if (!owned) return res.status(404).json({ error: notFound.error });
  return res.sendStatus(204);
});

router.delete("/plans/:id/followers/:followId", async (req, res) => {
  const removed = await db.transaction(async tx => {
    const plan = await ownedPlan(tx, req.userId, req.params.id);
    const id = idSchema.safeParse(req.params.followId);
    if (!plan || !id.success) return false;
    const [follow] = await tx.select().from(follows).where(and(eq(follows.id, id.data), eq(follows.sourcePlanId, plan.id)));
    return follow && detachFollow(tx, follow, true);
  });
  if (!removed) return res.status(404).json({ error: notFound.error });
  return res.sendStatus(204);
});

router.post("/plan-invites/preview", async (req, res) => {
  const result = await db.transaction(async tx => {
    const today = serverDay();
    const plan = await invitedPlan(tx, req.body?.token, today, "share");
    if (!plan) return inactive;
    const from = req.body.today === undefined ? today : athleteDay(req.body.today, today);
    if (!from) return invalidDay;
    const { copyPlanId, full } = await membership(tx, plan.id, req.userId);
    const conflict = copyPlanId || plan.userId === req.userId ? null
      : await conflictingPlan(tx, req.userId, { ...plan, following: true });
    const upcoming = plan.programming.sessions.filter(s => s.date >= from).sort(compareSessions);
    const sessions = upcoming.slice(0, 7).map(({ id, date, time, title, sport, durationMinutes, notes, distanceMiles }) =>
      ({ id, date, time, title, sport, durationMinutes, notes, distanceMiles }));
    return {
      creatorName: await displayName(tx, plan.userId) ?? "Plan creator",
      name: plan.name, eventName: plan.eventName, startDate: plan.startDate, targetDate: plan.targetDate,
      totalWeeks: plan.totalWeeks, sessions, remaining: upcoming.length - sessions.length,
      own: plan.userId === req.userId, copyPlanId, full,
      ...(conflict && { conflict }),
    };
  });
  if ("error" in result) return res.status(result.status).json({ error: result.error });
  return res.json(result);
});

router.post("/plan-invites/join", async (req, res) => {
  const result = await db.transaction(async tx => {
    const today = serverDay();
    const plan = await invitedPlan(tx, req.body?.token, today, "update");
    if (!plan) return inactive;
    if (plan.userId === req.userId) return { status: 409, error: "This is your plan." };
    const joinedOn = athleteDay(req.body.today, today);
    if (!joinedOn) return invalidDay;
    if (typeof req.body.shareProgress !== "boolean") return { status: 400, error: "Choose whether to share your progress." };
    // The same lock serializes joins, capacity checks, saves and removals.
    const { copyPlanId, full } = await membership(tx, plan.id, req.userId);
    if (copyPlanId) return { status: 200, copyPlanId };
    if (full) return { status: 409, error: "This plan is full." };
    if (!await displayName(tx, req.userId)) return needsName;
    await lockPlanSlots(tx, [req.userId]);
    const conflict = await conflictingPlan(tx, req.userId, { ...plan, following: true });
    if (conflict) return overlapError(conflict);
    const id = await joinPlan(tx, plan, req.userId, req.body.shareProgress, joinedOn);
    return { status: 201, copyPlanId: id };
  });
  if ("error" in result) return res.status(result.status).json({ error: result.error });
  return res.status(result.status).json({ copyPlanId: result.copyPlanId });
});

async function ownedFollow(tx: Tx, userId: number, id: string) {
  const planId = idSchema.safeParse(id);
  if (!planId.success) return;
  const [follow] = await tx.select().from(follows).where(and(eq(follows.copyPlanId, planId.data), eq(follows.userId, userId)));
  if (!follow) return;
  const [source] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.id, follow.sourcePlanId)).for("update");
  return source ? follow : undefined;
}

router.patch("/plans/:id/follow", async (req, res) => {
  const result = await db.transaction(async tx => {
    const follow = await ownedFollow(tx, req.userId, req.params.id);
    if (!follow) return notFound;
    if (typeof req.body?.shareProgress !== "boolean") return { status: 400, error: "Choose whether to share your progress." };
    const [saved] = await tx.update(follows).set({ shareProgress: req.body.shareProgress }).where(and(
      eq(follows.id, follow.id), eq(follows.copyPlanId, follow.copyPlanId), eq(follows.userId, req.userId),
    )).returning({ id: follows.id });
    if (!saved) return notFound;
    return null;
  });
  if (result) return res.status(result.status).json({ error: result.error });
  return res.sendStatus(204);
});

router.delete("/plans/:id/follow", async (req, res) => {
  const result = await db.transaction(async tx => {
    const follow = await ownedFollow(tx, req.userId, req.params.id);
    if (!follow) return notFound;
    if (typeof req.body?.keepCopy !== "boolean") return { status: 400, error: "Choose whether to keep a copy." };
    return await detachFollow(tx, follow, req.body.keepCopy) ? null : notFound;
  });
  if (result) return res.status(result.status).json({ error: result.error });
  return res.sendStatus(204);
});

export default router;
