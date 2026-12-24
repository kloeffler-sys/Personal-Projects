import { Router, type IRouter } from "express";
import { nextRevision, preserveImport, revision, staleEdit } from "../lib/session-edit";
import { workoutDate } from "../lib/workout-date";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db, trainingActivitiesTable, planSessionLinksTable } from "@workspace/db";
import { detailOptions } from "@workspace/planning";
import {
  CreateTrainingActivityBody,
  CreateTrainingActivityResponse,
  DeleteTrainingActivityParams,
  GetTrainingActivityParams,
  UpdateTrainingActivityParams,
  UpdateTrainingActivityBody,
  ListTrainingActivitiesQueryParams,
  ListTrainingActivitiesResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();
function ownedActivity(userId: number, id: number) {
  return and(eq(trainingActivitiesTable.userId, userId), eq(trainingActivitiesTable.id, id));
}

// Validate these fields after resolving the activity type. A partial edit may
// omit the type, and switching activities must discard even stale inputs.
const detailFields = {
  activityDetail: true, carriedWeightLbs: true, distanceUnit: true,
  sportType: true, sportName: true, sportSession: true, floorsClimbed: true, stepsClimbed: true,
} as const;
const detailBody = CreateTrainingActivityBody.pick(detailFields);
const createBody = CreateTrainingActivityBody.omit(detailFields).extend({ date: workoutDate });
const editBody = UpdateTrainingActivityBody.omit(detailFields).extend({ updatedAt: revision, date: workoutDate.optional() })
  .refine(({ durationMinutes, durationSeconds }) => {
    if (durationSeconds != null) return true;
    if (durationMinutes != null) return durationMinutes * 60 <= 2147483647;
    return durationSeconds === undefined;
  }, "Provide a positive duration within the supported range.");

function activityDetails(activityType: string, input: Record<string, unknown>, saved?: typeof trainingActivitiesTable.$inferSelect) {
  // Undefined keeps the stored value on PATCH. Explicit null clears it.
  const {
    activityDetail = saved?.activityType === activityType ? saved.activityDetail : null,
    distanceUnit = saved?.distanceUnit,
    carriedWeightLbs = saved?.carriedWeightLbs,
    sportType = saved?.sportType, sportName = saved?.sportName, sportSession = saved?.sportSession,
    floorsClimbed = saved?.floorsClimbed, stepsClimbed = saved?.stepsClimbed,
  } = input;
  if (activityDetail != null && !detailOptions(activityType).some(option => option.value === activityDetail)) {
    return { error: "Choose a type that belongs to this activity." };
  }
  const sports = activityType === "sports";
  const stairs = activityType === "stairmaster";
  if (sports && !sportType) return { error: "Choose which sport you played." };
  const name = typeof sportName === "string" ? sportName.trim() || null : sportName;
  const result = detailBody.safeParse({
    activityDetail,
    distanceUnit: activityType === "swimming" ? distanceUnit ?? null : null,
    carriedWeightLbs: activityDetail === "ruck" ? carriedWeightLbs ?? null : null,
    sportType: sports ? sportType : null,
    sportName: sports && sportType === "other" ? name ?? null : null,
    sportSession: sports && sportSession !== "" ? sportSession ?? null : null,
    floorsClimbed: stairs ? floorsClimbed ?? null : null,
    stepsClimbed: stairs ? stepsClimbed ?? null : null,
  });
  return result.success ? { data: result.data } : { error: result.error.message };
}

function serializeActivity(activity: typeof trainingActivitiesTable.$inferSelect) {
  return {
    id: activity.id,
    clientSessionId: activity.clientSessionId,
    durationSeconds: activity.durationSeconds,
    date: activity.date,
    activityType: activity.activityType,
    activityDetail: activity.activityDetail,
    distanceUnit: activity.distanceUnit,
    carriedWeightLbs: activity.carriedWeightLbs,
    sportType: activity.sportType,
    sportName: activity.sportName,
    sportSession: activity.sportSession,
    floorsClimbed: activity.floorsClimbed,
    stepsClimbed: activity.stepsClimbed,
    competition: activity.competition,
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

  const details = activityDetails(parsed.data.activityType, req.body);
  if (details.error) { res.status(400).json({ error: details.error }); return; }
  const [activity] = await db
    .insert(trainingActivitiesTable)
    .values({
      ...parsed.data,
      ...details.data,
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

router.get("/training-activities/:id", async (req, res): Promise<void> => {
  const params = GetTrainingActivityParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid activity ID" }); return; }
  const [activity] = await db.select().from(trainingActivitiesTable).where(ownedActivity(req.userId, params.data.id));
  if (!activity) { res.status(404).json({ error: "Training activity not found" }); return; }
  res.json(serializeActivity(activity));
});

router.patch("/training-activities/:id", async (req, res): Promise<void> => {
  const params = UpdateTrainingActivityParams.safeParse(req.params);
  const body = editBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: body.error?.message ?? "Invalid activity ID" });
    return;
  }
  const { updatedAt, durationSeconds, durationMinutes, distanceMiles, notes, ...rest } = body.data;
  const seconds = durationSeconds ?? (durationMinutes === undefined ? undefined : durationMinutes * 60);
  const activity = await db.transaction(async tx => {
    const where = ownedActivity(req.userId, params.data.id);
    const [current] = await tx.select().from(trainingActivitiesTable).where(where).for("update");
    if (!current) return null;
    if (updatedAt !== current.updatedAt.toISOString()) return "stale";
    if (rest.activityType !== undefined && rest.activityType !== current.activityType) {
      // Linking locks this same workout FOR SHARE before checking the sport.
      // With the UPDATE lock held, a new link cannot race the sport change.
      const [link] = await tx.select({ id: planSessionLinksTable.id }).from(planSessionLinksTable)
        .where(eq(planSessionLinksTable.trainingActivityId, current.id));
      if (link) return "linked";
    }
    const details = activityDetails(rest.activityType ?? current.activityType, req.body, current);
    if (details.error) return { error: details.error };
    const [saved] = await tx.update(trainingActivitiesTable).set({
      ...rest,
      ...details.data,
      updatedAt: nextRevision(current.updatedAt),
      durationSeconds: seconds,
      durationMinutes: seconds === undefined ? undefined : Math.max(1, Math.round(seconds / 60)),
      distanceMiles: distanceMiles == null ? distanceMiles : String(distanceMiles),
      notes: preserveImport(current.notes, notes),
    }).where(where).returning();
    return saved;
  });
  if (activity === "linked") {
    res.status(409).json({ code: "linked_sport", error: "Unlink this workout from its planned session before changing the sport." });
    return;
  }
  if (activity === "stale") { res.status(409).json(staleEdit); return; }
  if (!activity) { res.status(404).json({ error: "Training activity not found" }); return; }
  if ("error" in activity) { res.status(400).json(activity); return; }
  res.json(serializeActivity(activity));
});

router.delete("/training-activities/:id", async (req, res): Promise<void> => {
  const parsed = DeleteTrainingActivityParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [activity] = await db
    .delete(trainingActivitiesTable)
    .where(ownedActivity(req.userId, parsed.data.id))
    .returning();
  if (!activity) {
    res.status(404).json({ error: "Training activity not found" });
    return;
  }
  res.sendStatus(204);
});

export default router;
