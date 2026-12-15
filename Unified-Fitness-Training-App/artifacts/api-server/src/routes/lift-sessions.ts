import { Router, type IRouter } from "express";
import { eq, and, gte, lte, desc, sql, inArray } from "drizzle-orm";
import { db, liftSessionsTable, exercisesTable, liftSetsTable } from "@workspace/db";
import {
  ListLiftSessionsQueryParams,
  CreateLiftSessionBody,
  GetLiftSessionParams,
  UpdateLiftSessionParams,
  UpdateLiftSessionBody,
  DeleteLiftSessionParams,
  CreateExerciseParams,
  CreateExerciseBody,
  UpdateExerciseParams,
  UpdateExerciseBody,
  DeleteExerciseParams,
  CreateSetParams,
  CreateSetBody,
  UpdateSetParams,
  UpdateSetBody,
  DeleteSetParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

// ─── Helpers ──────────────────────────────────────────────────────────────────

function computeTonnage(weightLbs: string | number, reps: number): number {
  return parseFloat(String(weightLbs)) * reps;
}

function serializeSet(s: typeof liftSetsTable.$inferSelect) {
  const weight = parseFloat(String(s.weightLbs));
  return {
    id: s.id,
    exerciseId: s.exerciseId,
    setNumber: s.setNumber,
    weightLbs: weight,
    reps: s.reps,
    rpe: s.rpe,
    tonnage: weight * s.reps,
    createdAt: s.createdAt.toISOString(),
  };
}

async function getSessionDetail(sessionId: number) {
  const [session] = await db.select().from(liftSessionsTable).where(eq(liftSessionsTable.id, sessionId));
  if (!session) return null;

  const exercises = await db
    .select()
    .from(exercisesTable)
    .where(eq(exercisesTable.sessionId, sessionId))
    .orderBy(exercisesTable.orderIndex);

  const sets = exercises.length
    ? await db
        .select()
        .from(liftSetsTable)
        .where(inArray(liftSetsTable.exerciseId, exercises.map(e => e.id)))
        .orderBy(liftSetsTable.exerciseId, liftSetsTable.setNumber)
    : [];

  const setsByExercise = new Map<number, typeof sets>();
  for (const s of sets) {
    if (!setsByExercise.has(s.exerciseId)) setsByExercise.set(s.exerciseId, []);
    setsByExercise.get(s.exerciseId)!.push(s);
  }

  const exerciseDetails = exercises.map(e => {
    const exSets = (setsByExercise.get(e.id) ?? []).map(serializeSet);
    const tonnage = exSets.reduce((sum, s) => sum + s.tonnage, 0);
    return {
      id: e.id,
      sessionId: e.sessionId,
      exerciseName: e.exerciseName,
      orderIndex: e.orderIndex,
      notes: e.notes,
      tonnage,
      sets: exSets,
      createdAt: e.createdAt.toISOString(),
    };
  });

  const totalTonnage = exerciseDetails.reduce((sum, e) => sum + e.tonnage, 0);

  return {
    id: session.id,
    date: session.date,
    notes: session.notes,
    totalTonnage,
    exercises: exerciseDetails,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };
}

async function getSessionSummary(s: typeof liftSessionsTable.$inferSelect) {
  const exercises = await db.select().from(exercisesTable).where(eq(exercisesTable.sessionId, s.id));
  const sets = exercises.length
    ? await db.select().from(liftSetsTable).where(inArray(liftSetsTable.exerciseId, exercises.map(e => e.id)))
    : [];
  const totalTonnage = sets.reduce((sum, set) => sum + computeTonnage(set.weightLbs, set.reps), 0);
  return {
    id: s.id,
    date: s.date,
    notes: s.notes,
    totalTonnage,
    exerciseCount: exercises.length,
    setCount: sets.length,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

// ─── Lift Sessions ────────────────────────────────────────────────────────────

router.get("/lift-sessions", async (req, res): Promise<void> => {
  const parsed = ListLiftSessionsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { dateFrom, dateTo, exerciseName, limit } = parsed.data;

  const conditions = [];
  if (dateFrom) conditions.push(gte(liftSessionsTable.date, dateFrom));
  if (dateTo) conditions.push(lte(liftSessionsTable.date, dateTo));

  let sessions = await db
    .select()
    .from(liftSessionsTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(liftSessionsTable.date));

  if (exerciseName) {
    const filtered: typeof sessions = [];
    for (const s of sessions) {
      const exs = await db.select().from(exercisesTable).where(
        and(eq(exercisesTable.sessionId, s.id), eq(exercisesTable.exerciseName, exerciseName))
      );
      if (exs.length) filtered.push(s);
    }
    sessions = filtered;
  }

  if (limit) sessions = sessions.slice(0, limit);

  const summaries = await Promise.all(sessions.map(getSessionSummary));
  res.json(summaries);
});

router.post("/lift-sessions", async (req, res): Promise<void> => {
  const parsed = CreateLiftSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { exercises: exercisesInput, ...sessionData } = parsed.data;

  const [session] = await db.insert(liftSessionsTable).values(sessionData).returning();

  if (exercisesInput && exercisesInput.length > 0) {
    for (let i = 0; i < exercisesInput.length; i++) {
      const exIn = exercisesInput[i];
      const [exercise] = await db.insert(exercisesTable).values({
        sessionId: session.id,
        exerciseName: exIn.exerciseName,
        orderIndex: exIn.orderIndex ?? i,
        notes: exIn.notes,
      }).returning();

      if (exIn.sets && exIn.sets.length > 0) {
        await db.insert(liftSetsTable).values(
          exIn.sets.map((s, j) => ({
            exerciseId: exercise.id,
            setNumber: s.setNumber ?? j + 1,
            weightLbs: String(s.weightLbs),
            reps: s.reps,
            rpe: s.rpe,
          }))
        );
      }
    }
  }

  const detail = await getSessionDetail(session.id);
  res.status(201).json(detail);
});

router.get("/lift-sessions/:id", async (req, res): Promise<void> => {
  const params = GetLiftSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const detail = await getSessionDetail(params.data.id);
  if (!detail) {
    res.status(404).json({ error: "Lift session not found" });
    return;
  }
  res.json(detail);
});

router.patch("/lift-sessions/:id", async (req, res): Promise<void> => {
  const params = UpdateLiftSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const body = UpdateLiftSessionBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const [session] = await db
    .update(liftSessionsTable)
    .set(body.data)
    .where(eq(liftSessionsTable.id, params.data.id))
    .returning();
  if (!session) {
    res.status(404).json({ error: "Lift session not found" });
    return;
  }
  const summary = await getSessionSummary(session);
  res.json(summary);
});

router.delete("/lift-sessions/:id", async (req, res): Promise<void> => {
  const params = DeleteLiftSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [session] = await db.delete(liftSessionsTable).where(eq(liftSessionsTable.id, params.data.id)).returning();
  if (!session) {
    res.status(404).json({ error: "Lift session not found" });
    return;
  }
  res.sendStatus(204);
});

// ─── Exercises ────────────────────────────────────────────────────────────────

router.post("/lift-sessions/:sessionId/exercises", async (req, res): Promise<void> => {
  const params = CreateExerciseParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const body = CreateExerciseBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }

  const [session] = await db.select().from(liftSessionsTable).where(eq(liftSessionsTable.id, params.data.sessionId));
  if (!session) {
    res.status(404).json({ error: "Lift session not found" });
    return;
  }

  const { sets: setsInput, ...exerciseData } = body.data;
  const [exercise] = await db.insert(exercisesTable).values({
    sessionId: params.data.sessionId,
    exerciseName: exerciseData.exerciseName,
    orderIndex: exerciseData.orderIndex ?? 0,
    notes: exerciseData.notes,
  }).returning();

  if (setsInput && setsInput.length > 0) {
    await db.insert(liftSetsTable).values(
      setsInput.map((s, j) => ({
        exerciseId: exercise.id,
        setNumber: s.setNumber ?? j + 1,
        weightLbs: String(s.weightLbs),
        reps: s.reps,
        rpe: s.rpe,
      }))
    );
  }

  const exSets = await db.select().from(liftSetsTable).where(eq(liftSetsTable.exerciseId, exercise.id)).orderBy(liftSetsTable.setNumber);
  const serializedSets = exSets.map(serializeSet);
  const tonnage = serializedSets.reduce((sum, s) => sum + s.tonnage, 0);

  res.status(201).json({
    id: exercise.id,
    sessionId: exercise.sessionId,
    exerciseName: exercise.exerciseName,
    orderIndex: exercise.orderIndex,
    notes: exercise.notes,
    tonnage,
    sets: serializedSets,
    createdAt: exercise.createdAt.toISOString(),
  });
});

router.patch("/exercises/:id", async (req, res): Promise<void> => {
  const params = UpdateExerciseParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const body = UpdateExerciseBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const [exercise] = await db
    .update(exercisesTable)
    .set(body.data)
    .where(eq(exercisesTable.id, params.data.id))
    .returning();
  if (!exercise) {
    res.status(404).json({ error: "Exercise not found" });
    return;
  }
  res.json({
    id: exercise.id,
    sessionId: exercise.sessionId,
    exerciseName: exercise.exerciseName,
    orderIndex: exercise.orderIndex,
    notes: exercise.notes,
    createdAt: exercise.createdAt.toISOString(),
  });
});

router.delete("/exercises/:id", async (req, res): Promise<void> => {
  const params = DeleteExerciseParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [exercise] = await db.delete(exercisesTable).where(eq(exercisesTable.id, params.data.id)).returning();
  if (!exercise) {
    res.status(404).json({ error: "Exercise not found" });
    return;
  }
  res.sendStatus(204);
});

// ─── Sets ─────────────────────────────────────────────────────────────────────

router.post("/exercises/:exerciseId/sets", async (req, res): Promise<void> => {
  const params = CreateSetParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const body = CreateSetBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }

  const [exercise] = await db.select().from(exercisesTable).where(eq(exercisesTable.id, params.data.exerciseId));
  if (!exercise) {
    res.status(404).json({ error: "Exercise not found" });
    return;
  }

  // Auto-assign set number if not provided
  const [lastSet] = await db
    .select({ max: sql<number>`MAX(set_number)` })
    .from(liftSetsTable)
    .where(eq(liftSetsTable.exerciseId, params.data.exerciseId));
  const nextSetNumber = body.data.setNumber ?? ((lastSet?.max ?? 0) + 1);

  const [liftSet] = await db.insert(liftSetsTable).values({
    exerciseId: params.data.exerciseId,
    setNumber: nextSetNumber,
    weightLbs: String(body.data.weightLbs),
    reps: body.data.reps,
    rpe: body.data.rpe,
  }).returning();

  res.status(201).json(serializeSet(liftSet));
});

router.patch("/sets/:id", async (req, res): Promise<void> => {
  const params = UpdateSetParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const body = UpdateSetBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: body.error.message });
    return;
  }
  const { weightLbs, ...rest } = body.data;
  const updateData: Record<string, unknown> = { ...rest };
  if (weightLbs !== undefined) updateData.weightLbs = String(weightLbs);

  const [liftSet] = await db
    .update(liftSetsTable)
    .set(updateData)
    .where(eq(liftSetsTable.id, params.data.id))
    .returning();
  if (!liftSet) {
    res.status(404).json({ error: "Set not found" });
    return;
  }
  res.json(serializeSet(liftSet));
});

router.delete("/sets/:id", async (req, res): Promise<void> => {
  const params = DeleteSetParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [liftSet] = await db.delete(liftSetsTable).where(eq(liftSetsTable.id, params.data.id)).returning();
  if (!liftSet) {
    res.status(404).json({ error: "Set not found" });
    return;
  }
  res.sendStatus(204);
});

// ─── CSV Export ───────────────────────────────────────────────────────────────

router.get("/export/lifts", async (_req, res): Promise<void> => {
  const sessions = await db.select().from(liftSessionsTable).orderBy(desc(liftSessionsTable.date));
  const exercises = await db.select().from(exercisesTable);
  const sets = await db.select().from(liftSetsTable);

  const exerciseMap = new Map(exercises.map(e => [e.id, e]));
  const sessionMap = new Map(sessions.map(s => [s.id, s]));

  const headers = ["session_id","session_date","session_notes","exercise_name","set_number","weight_lbs","reps","rpe","tonnage"];
  const rows = sets.map(s => {
    const ex = exerciseMap.get(s.exerciseId);
    const sess = ex ? sessionMap.get(ex.sessionId) : null;
    const t = parseFloat(String(s.weightLbs)) * s.reps;
    return [
      sess?.id ?? "", sess?.date ?? "", (sess?.notes ?? "").replace(/,/g, ";"),
      ex?.exerciseName ?? "", s.setNumber, s.weightLbs, s.reps, s.rpe ?? "", t.toFixed(1)
    ].join(",");
  });

  const csv = [headers.join(","), ...rows].join("\n");
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=lifts.csv");
  res.send(csv);
});

export default router;
