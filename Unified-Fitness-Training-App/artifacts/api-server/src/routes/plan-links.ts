import { Router, type Request, type Response } from "express";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db, runsTable as runs, liftSessionsTable as lifts, trainingActivitiesTable as activities,
  trainingPlansTable as plans, planSessionLinksTable as links, exercisesTable, liftSetsTable,
} from "@workspace/db";
import { sportMatches, type Programming, type ScheduledWorkout, type SessionOutcome } from "@workspace/planning";

const router = Router();
const route = "/plans/:id/sessions/:sessionId";
const id = z.number().int().positive().max(2147483647);
const paramsSchema = z.object({ id: z.coerce.number().pipe(id), sessionId: z.string().uuid() });
const linkSchema = z.object({ kind: z.enum(["run", "lift", "activity"]), workoutId: id });
const skipSchema = z.object({ reason: z.string().trim().max(500).optional() });
type Action = { type: "unlink" } | { type: "skip"; reason?: string } | ({ type: "link" } & z.infer<typeof linkSchema>);

// The joins read current metrics, so subsequent edits do not leave stale snapshots.
export async function withOutcomes(userId: number, planId: number, programming: Programming) {
  if (!programming.sessions.length) return programming;
  const rows = await db.select({
    sessionId: links.sessionId, status: links.status, skipReason: links.skipReason,
    run: { id: runs.id, date: runs.date, seconds: runs.durationSeconds, miles: runs.distanceMiles },
    activity: {
      id: activities.id, date: activities.date, seconds: activities.durationSeconds,
      minutes: activities.durationMinutes, miles: activities.distanceMiles,
      activityType: activities.activityType, activityDetail: activities.activityDetail,
    },
    lift: { id: lifts.id, date: lifts.date, seconds: lifts.durationSeconds },
    tonnage: sql<number>`(select coalesce(sum(${liftSetsTable.weightLbs} * ${liftSetsTable.reps}), 0)
      from ${exercisesTable} join ${liftSetsTable} on ${liftSetsTable.exerciseId} = ${exercisesTable.id}
      where ${exercisesTable.sessionId} = ${lifts.id})`.mapWith(Number),
  }).from(links)
    // Check both sides of existing associations. A stale link to a workout
    // from another account must never expose its ID, metrics or lift volume.
    .innerJoin(plans, and(eq(links.planId, plans.id), eq(plans.userId, userId)))
    .leftJoin(runs, and(eq(links.runId, runs.id), eq(runs.userId, userId)))
    .leftJoin(lifts, and(eq(links.liftSessionId, lifts.id), eq(lifts.userId, userId)))
    .leftJoin(activities, and(eq(links.trainingActivityId, activities.id), eq(activities.userId, userId)))
    .where(eq(links.planId, planId));
  const outcomes = new Map<string, SessionOutcome>();
  for (const { sessionId, status, run, lift, activity, skipReason, tonnage } of rows) {
    if (status === "skipped") outcomes.set(sessionId, { status, skipReason, workout: null });
    else if (run) outcomes.set(sessionId, { status, skipReason: null, workout: {
      kind: "run", workoutId: run.id, date: run.date, durationSeconds: run.seconds, distanceMiles: Number(run.miles),
    } });
    else if (lift) outcomes.set(sessionId, { status, skipReason: null, workout: {
      kind: "lift", workoutId: lift.id, date: lift.date, durationSeconds: lift.seconds, tonnage,
    } });
    else if (activity) outcomes.set(sessionId, { status, skipReason: null, workout: {
      kind: "activity", workoutId: activity.id, date: activity.date, durationSeconds: activity.seconds ?? activity.minutes * 60,
      activityType: activity.activityType, activityDetail: activity.activityDetail,
      distanceMiles: activity.miles == null ? null : Number(activity.miles),
    } });
  }
  const planned: SessionOutcome = { status: "planned", workout: null, skipReason: null };
  return { ...programming, sessions: programming.sessions.map((session): ScheduledWorkout => ({
    ...session, ...(outcomes.get(session.id.toLowerCase()) ?? planned),
  })) };
}

async function change(req: Request, res: Response, action: Action) {
  const params = paramsSchema.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid plan or session ID." }); return; }
  const { userId } = req;
  const { id: planId } = params.data;
  const sessionId = params.data.sessionId.toLowerCase();
  const result = await db.transaction(async tx => {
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

    const field = { run: "runId", lift: "liftSessionId", activity: "trainingActivityId" } as const;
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
  });
  if (result) res.status(result.status).json({ error: result.error });
  else res.sendStatus(204);
}

router.put(route + "/link", async (req, res) => {
  const body = linkSchema.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Choose a valid saved workout." }); return; }
  await change(req, res, { type: "link", ...body.data });
});

router.put(route + "/skip", async (req, res) => {
  const body = skipSchema.safeParse(req.body ?? {});
  if (!body.success) { res.status(400).json({ error: "Use a reason of up to 500 characters." }); return; }
  await change(req, res, { type: "skip", ...body.data });
});

router.delete(route + "/link", async (req, res) => change(req, res, { type: "unlink" }));

export default router;
