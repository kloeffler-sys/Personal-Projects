import { Router, type IRouter } from "express";
import { nextRevision, preserveImport, revision, staleEdit } from "../lib/session-edit";
import { eventIdFor, syncEventResult } from "../lib/event-results";
import { workoutDate } from "../lib/workout-date";
import { eq, and, gte, lte, desc, getTableColumns } from "drizzle-orm";
import { deviceMarker } from "@workspace/devices";
import { db, runsTable } from "@workspace/db";
import {
  ListRunsQueryParams,
  CreateRunBody,
  GetRunParams,
  UpdateRunParams,
  UpdateRunBody,
  DeleteRunParams,
} from "@workspace/api-zod";

const router: IRouter = Router();
const workoutFields = { ...getTableColumns(runsTable), eventId: eventIdFor("runId") };
const createBody = CreateRunBody.extend({ date: workoutDate });
const editBody = UpdateRunBody.extend({ updatedAt: revision, date: workoutDate.optional() })
  .refine(body => !body.typePicked || !!body.type, "Choose a run type.");

function computePace(distanceMiles: string | number, durationSeconds: number): number | null {
  const d = typeof distanceMiles === "string" ? parseFloat(distanceMiles) : distanceMiles;
  if (!d || d <= 0) return null;
  return durationSeconds / 60 / d;
}

function serializeRun(run: typeof runsTable.$inferSelect & { eventId: number | null }) {
  return {
    id: run.id,
    eventId: run.eventId,
    clientSessionId: run.clientSessionId,
    date: run.date,
    distanceMiles: parseFloat(run.distanceMiles as string),
    durationSeconds: run.durationSeconds,
    paceMinsPerMile: computePace(run.distanceMiles, run.durationSeconds),
    avgHr: run.avgHr,
    maxHr: run.maxHr,
    type: run.type,
    typeSource: run.typeSource,
    typeConfirmed: run.typeConfirmed,
    treadmill: run.treadmill,
    inclinePercent: run.inclinePercent != null ? parseFloat(String(run.inclinePercent)) : null,
    elevationGainFeet: run.elevationGainFeet,
    notes: run.notes,
    rpe: run.rpe,
    stravaId: run.stravaId ?? null,
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
  };
}

router.get("/runs", async (req, res): Promise<void> => {
  const parsed = ListRunsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { dateFrom, dateTo, type, limit } = parsed.data;

  const conditions = [eq(runsTable.userId, req.userId)];
  if (dateFrom) conditions.push(gte(runsTable.date, dateFrom));
  if (dateTo) conditions.push(lte(runsTable.date, dateTo));
  if (type) conditions.push(eq(runsTable.type, type));

  const query = db
    .select(workoutFields)
    .from(runsTable)
    .where(and(...conditions))
    .orderBy(desc(runsTable.date), desc(runsTable.id));

  const runs = limit
    ? await query.limit(limit)
    : await query;

  res.json(runs.map(serializeRun));
});

router.post("/runs", async (req, res): Promise<void> => {
  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { eventId, typeSource, distanceMiles, durationSeconds, inclinePercent, ...rest } = parsed.data;
  const result = await db.transaction(async tx => {
    const [run] = await tx.insert(runsTable).values({
      ...rest,
      userId: req.userId,
      typeSource: typeSource === "plan" ? "plan"
        : typeSource === "import" && rest.notes?.match(deviceMarker) ? "import" : "athlete",
      distanceMiles: String(distanceMiles),
      durationSeconds,
      inclinePercent: inclinePercent != null ? String(inclinePercent) : null,
    }).onConflictDoNothing({ target: [runsTable.userId, runsTable.clientSessionId] }).returning();
    if (run) {
      const linked = eventId == null ? null : await syncEventResult(tx, run, eventId);
      return { status: 201, data: serializeRun({ ...run, eventId: linked }) };
    }

    // A retry reads the committed workout, including its current event.
    const [existing] = await tx.select(workoutFields).from(runsTable)
      .where(and(eq(runsTable.userId, req.userId), eq(runsTable.clientSessionId, rest.clientSessionId!)));
    return existing ? { status: 200, data: serializeRun(existing) } : null;
  });
  if (!result) {
    res.status(409).json({ error: "Run removed during retry" });
    return;
  }
  res.status(result.status).json(result.data);
});

router.get("/runs/:id", async (req, res): Promise<void> => {
  const params = GetRunParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [run] = await db.select(workoutFields).from(runsTable).where(and(eq(runsTable.userId, req.userId), eq(runsTable.id, params.data.id)));
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }
  res.json(serializeRun(run));
});

router.patch("/runs/:id", async (req, res): Promise<void> => {
  const params = UpdateRunParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const body = editBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const { eventId, updatedAt, distanceMiles, inclinePercent, notes, type, typePicked, ...rest } = body.data;
  const run = await db.transaction(async tx => {
    const where = and(eq(runsTable.userId, req.userId), eq(runsTable.id, params.data.id));
    const [current] = await tx.select().from(runsTable).where(where).for("update");
    if (!current) return null;
    // The only revision an edit may cross is automatic classification.
    // An unchanged picker in that older form must not undo detection.
    const previous = updatedAt !== current.updatedAt.toISOString();
    if (previous && updatedAt !== current.detectedFromAt?.toISOString()) return "stale";
    const picked = type !== undefined && (typePicked || type !== (previous ? current.detectedFromType : current.type));
    const [saved] = await tx.update(runsTable).set({
      ...rest,
      ...(picked && { type, typeSource: "athlete" as const, typeConfirmed: true }),
      detectedFromAt: null,
      detectedFromType: null,
      updatedAt: nextRevision(current.updatedAt),
      distanceMiles: distanceMiles?.toString(),
      inclinePercent: rest.treadmill === false ? null : inclinePercent == null ? inclinePercent : String(inclinePercent),
      notes: preserveImport(current.notes, notes),
    }).where(where).returning();
    return { ...saved, eventId: await syncEventResult(tx, saved, eventId) };
  });
  if (run === "stale") { res.status(409).json(staleEdit); return; }
  if (!run) { res.status(404).json({ error: "Run not found" }); return; }
  res.json(serializeRun(run));
});

router.delete("/runs/:id", async (req, res): Promise<void> => {
  const params = DeleteRunParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [run] = await db.delete(runsTable).where(and(eq(runsTable.userId, req.userId), eq(runsTable.id, params.data.id))).returning();
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }
  res.sendStatus(204);
});

// CSV export
router.get("/export/runs", async (req, res): Promise<void> => {
  const runs = await db.select().from(runsTable).where(eq(runsTable.userId, req.userId)).orderBy(desc(runsTable.date));
  const headers = ["id","date","distance_miles","duration_seconds","avg_hr","max_hr","type","treadmill","incline_percent","elevation_gain_feet","notes","rpe"];
  const rows = runs.map(r => [
    r.id, r.date, r.distanceMiles, r.durationSeconds,
    r.avgHr ?? "", r.maxHr ?? "", r.type, r.treadmill, r.inclinePercent ?? "",
    r.elevationGainFeet ?? "", (r.notes ?? "").replace(/,/g, ";"), r.rpe ?? ""
  ].join(","));
  const csv = [headers.join(","), ...rows].join("\n");
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=runs.csv");
  res.send(csv);
});

export default router;
