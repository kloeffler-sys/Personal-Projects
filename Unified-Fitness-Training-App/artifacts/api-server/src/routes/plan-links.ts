import { Router, type Request, type Response } from "express";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  db, runsTable as runs, liftSessionsTable as lifts, trainingActivitiesTable as activities,
  trainingPlansTable as plans, planSessionLinksTable as links, exercisesTable, liftSetsTable,
} from "@workspace/db";
import type { Programming, ScheduledWorkout, SessionOutcome } from "@workspace/planning";
import { changePlanLink, type PlanAction } from "../lib/plan-links";
import { loadTrackResults } from "../lib/track-results";

const router = Router();
const route = "/plans/:id/sessions/:sessionId";
const id = z.number().int().positive().max(2147483647);
const paramsSchema = z.object({ id: z.coerce.number().pipe(id), sessionId: z.string().uuid() });
const linkSchema = z.object({ kind: z.enum(["run", "lift", "activity"]), workoutId: id });
const skipSchema = z.object({ reason: z.string().trim().max(500).optional() });

// The joins read current metrics, so subsequent edits do not leave stale snapshots.
// Copies share session IDs. Always key outcomes by both plan ID and session ID.
export async function loadOutcomes(userId: number, planIds: number[]) {
  const outcomes = new Map<string, SessionOutcome>();
  if (!planIds.length) return outcomes;
  const rows = await db.select({
    planId: links.planId, sessionId: links.sessionId, status: links.status, skipReason: links.skipReason,
    run: { id: runs.id, date: runs.date, seconds: runs.durationSeconds, miles: runs.distanceMiles },
    activity: {
      id: activities.id, date: activities.date, seconds: activities.durationSeconds,
      minutes: activities.durationMinutes, miles: activities.distanceMiles, distanceUnit: activities.distanceUnit,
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
    .where(inArray(links.planId, planIds));
  const attempts = await loadTrackResults(userId, rows.flatMap(row => row.activity ?? []));
  for (const { planId, sessionId, status, run, lift, activity, skipReason, tonnage } of rows) {
    const key = planId + "/" + sessionId;
    if (status === "skipped") outcomes.set(key, { status, skipReason, workout: null });
    else if (run) outcomes.set(key, { status, skipReason: null, workout: {
      kind: "run", workoutId: run.id, date: run.date, durationSeconds: run.seconds, distanceMiles: Number(run.miles),
    } });
    else if (lift) outcomes.set(key, { status, skipReason: null, workout: {
      kind: "lift", workoutId: lift.id, date: lift.date, durationSeconds: lift.seconds, tonnage,
    } });
    else if (activity) outcomes.set(key, { status, skipReason: null, workout: {
      kind: "activity", workoutId: activity.id, date: activity.date,
      durationSeconds: activity.seconds ?? (activity.minutes ? activity.minutes * 60 : null),
      ...(activity.activityType === "track" && { results: attempts.get(activity.id) ?? [] }),
      activityType: activity.activityType, activityDetail: activity.activityDetail,
      ...(activity.distanceUnit && { distanceUnit: activity.distanceUnit }),
      distanceMiles: activity.miles == null ? null : Number(activity.miles),
    } });
  }
  return outcomes;
}

export function withOutcomes(planId: number, programming: Programming, outcomes: Map<string, SessionOutcome>) {
  const planned: SessionOutcome = { status: "planned", workout: null, skipReason: null };
  return { ...programming, sessions: programming.sessions.map((session): ScheduledWorkout => ({
    ...session, ...(outcomes.get(planId + "/" + session.id.toLowerCase()) ?? planned),
  })) };
}

async function change(req: Request, res: Response, action: PlanAction) {
  const params = paramsSchema.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid plan or session ID." }); return; }
  const { userId } = req;
  const { id: planId } = params.data;
  const sessionId = params.data.sessionId.toLowerCase();
  const result = await db.transaction(tx =>
    changePlanLink(tx, userId, { planId, sessionId }, action));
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
