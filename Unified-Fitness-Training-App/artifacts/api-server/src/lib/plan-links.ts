import { and, eq, isNull, sql } from "drizzle-orm";
import {
  db, runsTable as runs, liftSessionsTable as lifts, trainingActivitiesTable as activities,
  trainingPlansTable as plans, planSessionLinksTable as links,
} from "@workspace/db";
import { addDays, sportMatches, type PlanTarget, type WorkoutKind } from "@workspace/planning";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type PlanAction = { type: "unlink" } | { type: "skip"; reason?: string } |
  { type: "link"; kind: WorkoutKind; workoutId: number };
const field = { run: "runId", lift: "liftSessionId", activity: "trainingActivityId" } as const;

export async function changePlanLink(tx: Tx, userId: number, { planId, sessionId }: PlanTarget, action: PlanAction) {
  // Serialize with savePlan so a simultaneous schedule edit can't leave an
  // orphan. Workout locks also exclude deletion while binding the target.
  const [plan] = await tx.select({ id: plans.id, programming: plans.programming }).from(plans)
    .where(and(eq(plans.id, planId), eq(plans.userId, userId))).for("update");
  const session = plan?.programming.sessions.find(s => s.id.toLowerCase() === sessionId);
  if (!plan || !session) return { status: 404, error: "Scheduled session not found." };
  const filter = and(eq(links.planId, plan.id), eq(links.sessionId, sessionId));
  if (action.type === "unlink") {
    await tx.delete(links).where(filter);
    return;
  }

  const record = { planId: plan.id, sessionId };
  if (action.type === "skip") {
    const skip = { status: "skipped" as const, skipReason: action.reason || null };
    const [saved] = await tx.insert(links).values({ ...record, ...skip }).onConflictDoUpdate({
      target: [links.planId, links.sessionId], set: { ...skip, updatedAt: new Date() },
      setWhere: eq(links.status, "skipped"),
    }).returning({ id: links.id });
    if (!saved) return { status: 409, error: "Unlink the completed workout before skipping this session." };
    return;
  }

  const { kind, workoutId } = action;
  const [workout] = kind === "run"
    ? await tx.select({ id: runs.id }).from(runs).where(and(eq(runs.id, workoutId), eq(runs.userId, userId))).for("share")
    : kind === "lift"
      ? await tx.select({ id: lifts.id }).from(lifts).where(and(eq(lifts.id, workoutId), eq(lifts.userId, userId))).for("share")
      : await tx.select({ id: activities.id, activityType: activities.activityType }).from(activities)
        .where(and(eq(activities.id, workoutId), eq(activities.userId, userId))).for("share");
  if (!workout) return { status: 404, error: "Saved workout not found." };
  if (!sportMatches(session.sport, kind, "activityType" in workout ? String(workout.activityType) : undefined)) {
    return { status: 400, error: "Choose a workout of the same sport." };
  }

  // The unique indexes arbitrate races between *different* plans too.
  const [inserted] = await tx.insert(links).values({
    ...record, status: "completed", [field[kind]]: workoutId,
  }).onConflictDoNothing().returning({ id: links.id });
  if (inserted) return;
  const [current] = await tx.select().from(links).where(filter);
  if (current?.[field[kind]] === workoutId) return; // Retry after a lost response.
  return { status: 409, error: current
    ? "This session has already been resolved. Return it to planned before linking."
    : "That workout is already linked to another session." };
}

export async function autoLinkWorkout(tx: Tx, userId: number, kind: WorkoutKind, workoutId: number, date: string, sport: string) {
  if (kind === "lift") return;
  // Match plans active on the recording day, even if the watch uploaded late.
  // Lock in a consistent order before checking outcomes across multiple plans.
  const candidates = await tx.select().from(plans).where(and(eq(plans.userId, userId),
    sql`${plans.programming}->'sessions' @> ${JSON.stringify([{ date, sport }])}::jsonb`))
    .orderBy(plans.id).for("update");
  const matching = candidates.flatMap(plan => {
    const start = plan.startDate ?? plan.createdAt.toISOString().slice(0, 10);
    const end = plan.targetDate ?? addDays(start, plan.totalWeeks * 7 - 1);
    if (date < start || date > end) return [];
    return plan.programming.sessions.filter(s => s.date === date && s.sport === sport)
      .map(session => ({ planId: plan.id, sessionId: session.id.toLowerCase(), session }));
  });
  if (!matching.length) return;
  const outcomes = await tx.select({ planId: links.planId, sessionId: links.sessionId })
    .from(links).innerJoin(plans, eq(links.planId, plans.id)).where(eq(plans.userId, userId));
  const open = matching.filter(m => !outcomes.some(o => o.planId === m.planId && o.sessionId === m.sessionId));
  if (open.length !== 1) return;

  const available = kind === "run"
    ? await tx.select({ id: runs.id }).from(runs).leftJoin(links, eq(links.runId, runs.id))
      .where(and(eq(runs.userId, userId), eq(runs.date, date), isNull(links.id))).limit(2)
    : await tx.select({ id: activities.id }).from(activities).leftJoin(links, eq(links.trainingActivityId, activities.id))
      .where(and(eq(activities.userId, userId), eq(activities.date, date), eq(activities.activityType, sport), isNull(links.id))).limit(2);
  if (available.length !== 1 || available[0].id !== workoutId) return;
  const problem = await changePlanLink(tx, userId, open[0], { type: "link", kind, workoutId });
  return problem ? undefined : open[0].session;
}

// Called with both owned workouts locked. If the target already has a link,
// deleting the watch copy leaves its previous planned session open.
export async function moveWatchLink(tx: Tx, userId: number, kind: WorkoutKind, watchId: number, otherId: number) {
  const column = links[field[kind]];
  const owned = (id: number) => tx.select({ planId: links.planId, sessionId: links.sessionId })
    .from(links).innerJoin(plans, eq(plans.id, links.planId))
    .where(and(eq(plans.userId, userId), eq(column, id))).for("update");
  const [source] = await owned(watchId);
  if (!source) return;
  const [other] = await owned(otherId);
  await changePlanLink(tx, userId, source, { type: "unlink" });
  if (!other) {
    const conflict = await changePlanLink(tx, userId, source, { type: "link", kind, workoutId: otherId });
    if (conflict) throw new Error("Could not transfer the plan link.");
  }
}
