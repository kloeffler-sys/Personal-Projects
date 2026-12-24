import { Router, type IRouter } from "express";
import { nextRevision, preserveImport, revision, staleEdit } from "../lib/session-edit";
import { eventIdFor, syncEventResult } from "../lib/event-results";
import { workoutDate } from "../lib/workout-date";
import { competitionFilter } from "../lib/workout-filters";
import { loadTrackResults, writeTrackResults, type SavedAttempt } from "../lib/track-results";
import { and, desc, eq, gte, lte, getTableColumns } from "drizzle-orm";
import { db, trainingActivitiesTable, planSessionLinksTable, performanceResultsTable as results } from "@workspace/db";
import { detailOptions, trackResultSchema } from "@workspace/planning";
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
const listQuery = ListTrainingActivitiesQueryParams.extend({ competition: competitionFilter });
const workoutFields = { ...getTableColumns(trainingActivitiesTable), eventId: eventIdFor("trainingActivityId") };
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
const resultsSchema = trackResultSchema.array().max(100).optional();
const createBody = CreateTrainingActivityBody.omit(detailFields).extend({ date: workoutDate, results: resultsSchema });
const editBody = UpdateTrainingActivityBody.omit(detailFields).extend({
  updatedAt: revision, date: workoutDate.optional(), results: resultsSchema,
});

function roundedMinutes(seconds: number | null) {
  return seconds == null ? 0 : Math.max(1, Math.round(seconds / 60));
}

function invalidSession(activityType: string, durationMinutes: number, resultCount: number) {
  if (activityType !== "track" && resultCount) return { error: "Only Track & Jumps accepts results." };
  if (!durationMinutes && !resultCount) return { error: activityType === "track"
    ? "Add a result or a duration." : "Provide a positive duration." };
  return null;
}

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

function serializeActivity(activity: typeof trainingActivitiesTable.$inferSelect & { eventId: number | null }, results: SavedAttempt[] = []) {
  return {
    id: activity.id,
    eventId: activity.eventId,
    results,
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
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { competition, dateFrom, dateTo } = parsed.data;
  const conditions = [eq(trainingActivitiesTable.userId, req.userId)];
  if (competition !== undefined) conditions.push(eq(trainingActivitiesTable.competition, competition));
  if (dateFrom) conditions.push(gte(trainingActivitiesTable.date, dateFrom));
  if (dateTo) conditions.push(lte(trainingActivitiesTable.date, dateTo));

  const activities = await db
    .select(workoutFields)
    .from(trainingActivitiesTable)
    .where(and(...conditions))
    .orderBy(desc(trainingActivitiesTable.date), desc(trainingActivitiesTable.createdAt));

  const grouped = await loadTrackResults(req.userId, activities);
  res.json(ListTrainingActivitiesResponse.parse(activities.map(a => serializeActivity(a, grouped.get(a.id)))));
});

router.post("/training-activities", async (req, res): Promise<void> => {
  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { eventId, results: attempts = [], durationMinutes, durationSeconds, distanceMiles, ...fields } = parsed.data;
  const minutes = durationSeconds == null ? durationMinutes ?? 0 : roundedMinutes(durationSeconds);
  const invalid = invalidSession(fields.activityType, minutes, attempts.length);
  if (invalid) { res.status(400).json(invalid); return; }
  const details = activityDetails(fields.activityType, req.body);
  if (details.error) { res.status(400).json({ error: details.error }); return; }
  const saved = await db.transaction(async tx => {
    const [activity] = await tx.insert(trainingActivitiesTable).values({
      ...fields,
      ...details.data,
      userId: req.userId,
      durationMinutes: minutes,
      durationSeconds,
      distanceMiles: fields.activityType !== "track" && distanceMiles != null ? String(distanceMiles) : null,
    }).onConflictDoNothing({ target: [trainingActivitiesTable.userId, trainingActivitiesTable.clientSessionId] }).returning();
    if (activity) {
      const rows = await writeTrackResults(tx, activity, attempts);
      const linked = eventId == null ? null : await syncEventResult(tx, activity, eventId);
      return { status: 201, data: serializeActivity({ ...activity, eventId: linked }, rows) };
    }
    // A retry returns the committed activity, never the retried attempt list.
    const [existing] = await tx.select(workoutFields).from(trainingActivitiesTable)
      .where(and(eq(trainingActivitiesTable.userId, req.userId), eq(trainingActivitiesTable.clientSessionId, fields.clientSessionId!)))
      .for("share");
    if (!existing) return;
    const grouped = await loadTrackResults(req.userId, [existing], tx);
    return { status: 200, data: serializeActivity(existing, grouped.get(existing.id)) };
  });
  if (!saved) {
    res.status(409).json({ error: "Activity removed during retry" });
    return;
  }
  res.status(saved.status).json(CreateTrainingActivityResponse.parse(saved.data));
});

router.get("/training-activities/:id", async (req, res): Promise<void> => {
  const params = GetTrainingActivityParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid activity ID" }); return; }
  const [activity] = await db.select(workoutFields).from(trainingActivitiesTable).where(ownedActivity(req.userId, params.data.id));
  if (!activity) { res.status(404).json({ error: "Training activity not found" }); return; }
  const grouped = await loadTrackResults(req.userId, [activity]);
  res.json(serializeActivity(activity, grouped.get(activity.id)));
});

router.patch("/training-activities/:id", async (req, res): Promise<void> => {
  const params = UpdateTrainingActivityParams.safeParse(req.params);
  const body = editBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: body.error?.message ?? "Invalid activity ID" });
    return;
  }
  const { eventId, updatedAt, durationSeconds, durationMinutes, distanceMiles, notes, results: attempts, ...rest } = body.data;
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
    const activityType = rest.activityType ?? current.activityType;
    const details = activityDetails(activityType, req.body, current);
    if (details.error) return { error: details.error };
    const editedDuration = durationSeconds !== undefined || durationMinutes !== undefined;
    const seconds = editedDuration ? durationSeconds ?? (durationMinutes ? durationMinutes * 60 : null) : current.durationSeconds;
    if (seconds != null && seconds > 2147483647) return { error: "Duration is too long." };
    const minutes = editedDuration ? roundedMinutes(seconds) : current.durationMinutes;
    // Resolve both omitted fields before checking the result-only duration exception.
    const keep = activityType === "track" && attempts === undefined;
    const prior = keep ? (await loadTrackResults(req.userId, [current], tx)).get(current.id) ?? [] : [];
    const invalid = invalidSession(activityType, minutes, attempts?.length ?? prior.length);
    if (invalid) return invalid;
    const [saved] = await tx.update(trainingActivitiesTable).set({
      ...rest,
      ...details.data,
      updatedAt: nextRevision(current.updatedAt),
      durationSeconds: seconds,
      durationMinutes: minutes,
      distanceMiles: activityType === "track" ? null : distanceMiles == null ? distanceMiles : String(distanceMiles),
      notes: preserveImport(current.notes, notes),
    }).where(where).returning();
    if (!saved) return null;
    if (keep && saved.date !== current.date) {
      await tx.update(results).set({ date: saved.date }).where(and(
        eq(results.userId, req.userId), eq(results.trainingActivityId, current.id),
      ));
    }
    const rows = keep ? prior : await writeTrackResults(tx, saved, attempts ?? [], current.activityType === "track");
    return serializeActivity({ ...saved, eventId: await syncEventResult(tx, saved, eventId) }, rows);
  });
  if (activity === "linked") {
    res.status(409).json({ code: "linked_sport", error: "Unlink this workout from its planned session before changing the sport." });
    return;
  }
  if (activity === "stale") { res.status(409).json(staleEdit); return; }
  if (!activity) { res.status(404).json({ error: "Training activity not found" }); return; }
  if ("error" in activity) { res.status(400).json(activity); return; }
  res.json(activity);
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
