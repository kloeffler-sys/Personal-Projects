import { Router, type IRouter } from "express";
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

function serializeActivity(activity: typeof trainingActivitiesTable.$inferSelect) {
  return {
    id: activity.id,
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
  const conditions = [];
  if (parsed.data.dateFrom) conditions.push(gte(trainingActivitiesTable.date, parsed.data.dateFrom));
  if (parsed.data.dateTo) conditions.push(lte(trainingActivitiesTable.date, parsed.data.dateTo));

  const activities = await db
    .select()
    .from(trainingActivitiesTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(trainingActivitiesTable.date), desc(trainingActivitiesTable.createdAt));

  res.json(ListTrainingActivitiesResponse.parse(activities.map(serializeActivity)));
});

router.post("/training-activities", async (req, res): Promise<void> => {
  const parsed = CreateTrainingActivityBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [activity] = await db
    .insert(trainingActivitiesTable)
    .values({
      ...parsed.data,
      distanceMiles: parsed.data.distanceMiles != null ? String(parsed.data.distanceMiles) : null,
    })
    .returning();

  res.status(201).json(CreateTrainingActivityResponse.parse(serializeActivity(activity!)));
});

router.delete("/training-activities/:id", async (req, res): Promise<void> => {
  const parsed = DeleteTrainingActivityParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [activity] = await db
    .delete(trainingActivitiesTable)
    .where(eq(trainingActivitiesTable.id, parsed.data.id))
    .returning();
  if (!activity) {
    res.status(404).json({ error: "Training activity not found" });
    return;
  }
  res.sendStatus(204);
});

export default router;
