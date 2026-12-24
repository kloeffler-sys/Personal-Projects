import { Router, type IRouter } from "express";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, goalsTable as goals, performanceResultsTable as results } from "@workspace/db";
import { goalInputSchema, goalProgress, resultInputSchema } from "@workspace/planning";
import { loadPerformances, performanceDay, readResults } from "../lib/performances";
import { nextRevision } from "../lib/session-edit";
import { workoutDate } from "../lib/workout-date";

const router: IRouter = Router();
const idSchema = z.coerce.number().int().positive().max(2147483647);
const goalPatch = goalInputSchema.innerType().pick({ targetValue: true, targetDate: true, reps: true })
  .partial().strict().refine(p => Object.keys(p).length > 0 && p.reps !== null);
const resultPatch = resultInputSchema.innerType().partial().strict().refine(p => Object.keys(p).length > 0);
const invalidToday = { error: "Use a valid local day for today." };
const invalidGoal = { error: "Check the goal, its target and its date." };
const invalidResult = { error: "Check the result and choose a date no later than today." };
const missingGoal = { error: "Goal not found." };
const missingResult = { error: "Result not found." };

type Goal = typeof goals.$inferSelect;
type Result = typeof results.$inferSelect;

function publicResult({ userId, trainingActivityId, orderIndex, timing, ...result }: Result) {
  return result.sport === "track" ? { ...result, timing } : result;
}

function manualResult(userId: number, id: number) {
  return and(eq(results.userId, userId), eq(results.id, id), isNull(results.trainingActivityId));
}

async function withProgress(userId: number, rows: Goal[], today: string) {
  const sports = [...new Set(rows.map(goal => goal.sport))];
  const entries = await loadPerformances(userId, today, sports);
  return rows.map(({ userId, ...goal }) => ({ ...goal, ...goalProgress(goal, entries, today) }));
}

router.get("/goals", async (req, res) => {
  const today = performanceDay(req.query.today);
  if (!today) return res.status(400).json(invalidToday);
  const rows = await db.select().from(goals).where(eq(goals.userId, req.userId))
    .orderBy(goals.targetDate, desc(goals.createdAt), desc(goals.id));
  return res.json(await withProgress(req.userId, rows, today));
});

router.post("/goals", async (req, res) => {
  const today = performanceDay(req.query.today);
  const input = goalInputSchema.safeParse(req.body);
  if (!today || !input.success || (input.data.targetDate && input.data.targetDate < today)) {
    return res.status(400).json(invalidGoal);
  }
  const rows = await db.insert(goals).values({ ...input.data, userId: req.userId }).returning();
  return res.status(201).json((await withProgress(req.userId, rows, today))[0]);
});

router.patch("/goals/:id", async (req, res) => {
  const today = performanceDay(req.query.today);
  const id = idSchema.safeParse(req.params.id);
  if (!today || !id.success) return res.status(400).json(invalidGoal);
  const where = and(eq(goals.userId, req.userId), eq(goals.id, id.data));
  const rows = await db.transaction(async tx => {
    const [current] = await tx.select().from(goals).where(where).for("update");
    if (!current) return null;
    const patch = goalPatch.safeParse(req.body);
    if (!patch.success) return [];
    const input = goalInputSchema.safeParse({ ...current, ...patch.data });
    // An expired goal remains editable. Only newly chosen dates must be current.
    if (!input.success || (input.data.targetDate && input.data.targetDate !== current.targetDate &&
        input.data.targetDate < today)) return [];
    return tx.update(goals).set({ ...input.data, updatedAt: nextRevision(current.updatedAt) }).where(where).returning();
  });
  if (!rows) return res.status(404).json(missingGoal);
  if (!rows.length) return res.status(400).json(invalidGoal);
  return res.json((await withProgress(req.userId, rows, today))[0]);
});

router.delete("/goals/:id", async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json(invalidGoal);
  const [removed] = await db.delete(goals)
    .where(and(eq(goals.userId, req.userId), eq(goals.id, id.data))).returning({ id: goals.id });
  if (!removed) return res.status(404).json(missingGoal);
  return res.sendStatus(204);
});

router.get("/results", async (req, res) => {
  const today = performanceDay(req.query.today);
  if (!today) return res.status(400).json(invalidToday);
  return res.json((await readResults(req.userId, today)).map(publicResult));
});

router.post("/results", async (req, res) => {
  const today = performanceDay(req.query.today);
  const input = resultInputSchema.safeParse(req.body);
  if (!today || !input.success || !workoutDate.safeParse(input.data.date).success || input.data.date > today) {
    return res.status(400).json(invalidResult);
  }
  const [saved] = await db.insert(results).values({ ...input.data, userId: req.userId }).returning();
  return res.status(201).json(publicResult(saved!));
});

router.patch("/results/:id", async (req, res) => {
  const today = performanceDay(req.query.today);
  const id = idSchema.safeParse(req.params.id);
  if (!today || !id.success) return res.status(400).json(invalidResult);
  const where = manualResult(req.userId, id.data);
  const saved = await db.transaction(async tx => {
    const [current] = await tx.select().from(results).where(where).for("update");
    if (!current) return null;
    const patch = resultPatch.safeParse(req.body);
    if (!patch.success) return;
    // An edit to a different measure should not carry over a race distance
    // into a lift or a ruck filter into an unrelated activity.
    const changedSport = patch.data.sport !== undefined && patch.data.sport !== current.sport;
    const changedMetric = patch.data.metric !== undefined && patch.data.metric !== current.metric;
    const input = resultInputSchema.safeParse({
      ...current,
      ...(changedSport && { activityDetail: null }),
      ...(changedSport && current.sport === "track" && { distanceMeters: null }),
      ...((changedSport || changedMetric) && { timing: null }),
      ...(changedMetric && { distanceMeters: null, exerciseName: null, reps: null }),
      ...patch.data,
    });
    if (!input.success || !workoutDate.safeParse(input.data.date).success || input.data.date > today) return;
    const [row] = await tx.update(results).set({ ...input.data, updatedAt: nextRevision(current.updatedAt) }).where(where).returning();
    return row;
  });
  if (saved === null) return res.status(404).json(missingResult);
  if (!saved) return res.status(400).json(invalidResult);
  return res.json(publicResult(saved));
});

router.delete("/results/:id", async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json(invalidResult);
  const [removed] = await db.delete(results)
    .where(manualResult(req.userId, id.data)).returning({ id: results.id });
  if (!removed) return res.status(404).json(missingResult);
  return res.sendStatus(204);
});

export default router;
