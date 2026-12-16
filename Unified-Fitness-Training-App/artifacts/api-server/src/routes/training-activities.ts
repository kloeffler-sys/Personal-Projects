import { Router, type IRouter } from "express";
import { workoutDate } from "../lib/workout-date";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db, trainingActivitiesTable } from "@workspace/db";
import {
  CreateTrainingActivityBody,
  CreateTrainingActivityResponse,
  DeleteTrainingActivityParams,
  ListTrainingActivitiesQueryParams,
  ListTrainingActivitiesResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();
const createBody = CreateTrainingActivityBody.extend({ date: workoutDate });

function serializeActivity(activity: typeof trainingActivitiesTable.$inferSelect) {
  return {
    id: activity.id,
    clientSessionId: activity.clientSessionId,
    durationSeconds: activity.durationSeconds,
    date: activity.date,
    activityType: activity.activityType,
    durationMinutes: activity.durationMinutes,
    distanceMiles: activity.distanceMiles != null ? parseFloat(String(activity.distanceMiles)) : null,
    rpe: activity.rpe,
    notes: activity.notes,
    createdAt: activity.createdAt.toISOString(),
    updatedAt: activity.updatedAt.toISOString(),
  };
}

router.get("/training-activities", async (req, res): Promise<void> => {
  const parsed = ListTrainingActivitiesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const conditions = [eq(trainingActivitiesTable.userId, req.userId)];
  if (parsed.data.dateFrom) conditions.push(gte(trainingActivitiesTable.date, parsed.data.dateFrom));
  if (parsed.data.dateTo) conditions.push(lte(trainingActivitiesTable.date, parsed.data.dateTo));

  const activities = await db
    .select()
    .from(trainingActivitiesTable)
    .where(and(...conditions))
    .orderBy(desc(trainingActivitiesTable.date), desc(trainingActivitiesTable.createdAt));

  res.json(ListTrainingActivitiesResponse.parse(activities.map(serializeActivity)));
});

router.post("/training-activities", async (req, res): Promise<void> => {
  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [activity] = await db
    .insert(trainingActivitiesTable)
    .values({
      ...parsed.data,
      userId: req.userId,
      distanceMiles: parsed.data.distanceMiles != null ? String(parsed.data.distanceMiles) : null,
    })
    .onConflictDoNothing({ target: [trainingActivitiesTable.userId, trainingActivitiesTable.clientSessionId] })
    .returning();

  if (activity) {
    res.status(201).json(CreateTrainingActivityResponse.parse(serializeActivity(activity)));
    return;
  }
  const [existing] = await db.select().from(trainingActivitiesTable)
    .where(and(eq(trainingActivitiesTable.userId, req.userId), eq(trainingActivitiesTable.clientSessionId, parsed.data.clientSessionId!)));
  if (!existing) {
    res.status(409).json({ error: "Activity removed during retry" });
    return;
  }
  res.json(CreateTrainingActivityResponse.parse(serializeActivity(existing)));
});

router.delete("/training-activities/:id", async (req, res): Promise<void> => {
  const parsed = DeleteTrainingActivityParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [activity] = await db
    .delete(trainingActivitiesTable)
    .where(and(eq(trainingActivitiesTable.userId, req.userId), eq(trainingActivitiesTable.id, parsed.data.id)))
    .returning();
  if (!activity) {
    res.status(404).json({ error: "Training activity not found" });
    return;
  }
  res.sendStatus(204);
});

export default router;
