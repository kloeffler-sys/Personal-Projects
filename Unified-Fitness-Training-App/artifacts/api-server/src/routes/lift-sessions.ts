import { Router, type IRouter } from "express";
import { workoutDate } from "../lib/workout-date";
import { eq, and, gte, lte, desc, sql, inArray } from "drizzle-orm";
import { db, liftSessionsTable, exercisesTable, liftSetsTable } from "@workspace/db";
import {
  ListLiftSessionsQueryParams,
  GetPreviousLiftSetsQueryParams,
  GetPreviousLiftSetsResponse,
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
const createBody = CreateLiftSessionBody.extend({ date: workoutDate });

// ─── Helpers ──────────────────────────────────────────────────────────────────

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

function ownedSession(userId: number, sessionId: number) {
  return and(eq(liftSessionsTable.userId, userId), eq(liftSessionsTable.id, sessionId));
}

// Keep ownership in the write predicate as well as the parent lookup. Neither
// a set id nor an exercise id alone grants access to its parent session.
function ownedExercise(userId: number, exerciseId: number) {
  const sessions = db.select({ id: liftSessionsTable.id }).from(liftSessionsTable)
    .where(eq(liftSessionsTable.userId, userId));
  return and(eq(exercisesTable.id, exerciseId), inArray(exercisesTable.sessionId, sessions));
}

function ownedSet(userId: number, setId: number) {
  const exercises = db.select({ id: exercisesTable.id }).from(exercisesTable)
    .innerJoin(liftSessionsTable, eq(liftSessionsTable.id, exercisesTable.sessionId))
    .where(eq(liftSessionsTable.userId, userId));
  return and(eq(liftSetsTable.id, setId), inArray(liftSetsTable.exerciseId, exercises));
}

async function getSessionDetail(userId: number, sessionId: number, reader: Pick<typeof db, "select"> = db) {
  const [session] = await reader.select().from(liftSessionsTable).where(ownedSession(userId, sessionId));
  if (!session) return null;

  const exercises = await reader
    .select()
    .from(exercisesTable)
    .where(eq(exercisesTable.sessionId, session.id))
    .orderBy(exercisesTable.orderIndex, exercisesTable.id);

  const sets = exercises.length
    ? await reader
        .select()
        .from(liftSetsTable)
        .where(inArray(liftSetsTable.exerciseId, exercises.map(e => e.id)))
        .orderBy(liftSetsTable.exerciseId, liftSetsTable.setNumber, liftSetsTable.id)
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
    name: session.name,
    durationSeconds: session.durationSeconds,
    clientSessionId: session.clientSessionId,
    date: session.date,
    notes: session.notes,
    totalTonnage,
    exercises: exerciseDetails,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };
}

async function getSessionSummaries(sessions: (typeof liftSessionsTable.$inferSelect)[]) {
  if (!sessions.length) return [];
  // Aggregate once for the whole page, including exercises that have no sets yet.
  const exercises = await db.select({
    sessionId: exercisesTable.sessionId,
    name: exercisesTable.exerciseName,
    setCount: sql<number>`count(${liftSetsTable.id})`.mapWith(Number),
    tonnage: sql<number>`coalesce(sum(${liftSetsTable.weightLbs} * ${liftSetsTable.reps}), 0)`.mapWith(Number),
  })
    .from(exercisesTable)
    .leftJoin(liftSetsTable, eq(liftSetsTable.exerciseId, exercisesTable.id))
    .where(inArray(exercisesTable.sessionId, sessions.map((s) => s.id)))
    .groupBy(exercisesTable.id)
    .orderBy(exercisesTable.sessionId, exercisesTable.orderIndex, exercisesTable.id);

  const bySession = new Map<number, typeof exercises>();
  for (const exercise of exercises) {
    if (!bySession.has(exercise.sessionId)) bySession.set(exercise.sessionId, []);
    bySession.get(exercise.sessionId)!.push(exercise);
  }

  return sessions.map((session) => {
    const rows = bySession.get(session.id) ?? [];
    return {
      id: session.id,
      date: session.date,
      name: session.name,
      durationSeconds: session.durationSeconds,
      clientSessionId: session.clientSessionId,
      notes: session.notes,
      totalTonnage: rows.reduce((sum, row) => sum + row.tonnage, 0),
      exerciseCount: rows.length,
      exerciseNames: rows.map((row) => row.name),
      setCount: rows.reduce((sum, row) => sum + row.setCount, 0),
      createdAt: session.createdAt.toISOString(),
      updatedAt: session.updatedAt.toISOString(),
    };
  });
}

// ─── Lift Sessions ────────────────────────────────────────────────────────────

router.get("/lift-sessions", async (req, res): Promise<void> => {
  const parsed = ListLiftSessionsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { dateFrom, dateTo, exerciseName, limit } = parsed.data;

  const conditions = [eq(liftSessionsTable.userId, req.userId)];
  if (dateFrom) conditions.push(gte(liftSessionsTable.date, dateFrom));
  if (dateTo) conditions.push(lte(liftSessionsTable.date, dateTo));

  if (exerciseName) {
    const matchingIds = db.select({ id: exercisesTable.sessionId })
      .from(exercisesTable)
      .innerJoin(liftSessionsTable, eq(liftSessionsTable.id, exercisesTable.sessionId))
      .where(and(eq(liftSessionsTable.userId, req.userId), eq(exercisesTable.exerciseName, exerciseName)));
    conditions.push(inArray(liftSessionsTable.id, matchingIds));
  }

  const query = db.select().from(liftSessionsTable)
    .where(and(...conditions))
    .orderBy(desc(liftSessionsTable.date), desc(liftSessionsTable.id));
  const sessions = limit ? await query.limit(limit) : await query;
  res.json(await getSessionSummaries(sessions));
});

router.post("/lift-sessions", async (req, res): Promise<void> => {
  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { exercises: exercisesInput, ...sessionData } = parsed.data;

  const result = await db.transaction(async (tx) => {
    const [session] = await tx.insert(liftSessionsTable)
      .values({ ...sessionData, userId: req.userId, name: sessionData.name?.trim() ?? null })
      .onConflictDoNothing({ target: [liftSessionsTable.userId, liftSessionsTable.clientSessionId] })
      .returning();

    // A concurrent retry waits for the first transaction and reads its complete session.
    if (!session) {
      const [saved] = await tx.select({ id: liftSessionsTable.id }).from(liftSessionsTable)
        .where(and(eq(liftSessionsTable.userId, req.userId),
          eq(liftSessionsTable.clientSessionId, sessionData.clientSessionId!)));
      return { created: false, detail: saved ? await getSessionDetail(req.userId, saved.id, tx) : null };
    }

    for (const [i, exIn] of (exercisesInput ?? []).entries()) {
      const [exercise] = await tx.insert(exercisesTable).values({
        sessionId: session.id,
        exerciseName: exIn.exerciseName,
        orderIndex: exIn.orderIndex ?? i,
        notes: exIn.notes,
      }).returning();

      if (exIn.sets?.length) {
        await tx.insert(liftSetsTable).values(
          exIn.sets.map((set, j) => ({
            exerciseId: exercise.id,
            setNumber: set.setNumber ?? j + 1,
            weightLbs: String(set.weightLbs),
            reps: set.reps,
            rpe: set.rpe,
          }))
        );
      }
    }
    return { created: true, detail: await getSessionDetail(req.userId, session.id, tx) };
  });

  if (!result.detail) {
    res.status(409).json({ error: "Session removed during retry" });
    return;
  }
  res.status(result.created ? 201 : 200).json(result.detail);
});

const previousQuery = GetPreviousLiftSetsQueryParams.extend({
  date: workoutDate,
});

router.get("/lift-sessions/previous", async (req, res): Promise<void> => {
  const parsed = previousQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Supply a valid date in YYYY-MM-DD format" });
    return;
  }

  // Rank sessions before joining their sets. Repeated blocks of the same exercise
  // in one session share a rank, and an empty block cannot hide an earlier workout.
  const result = await db.execute(sql`
    WITH candidates AS (
      SELECT e.id, e.order_index, e.session_id, l.date,
             trim(regexp_replace(e.exercise_name, '[[:space:]]+', ' ', 'g')) AS name
      FROM exercises e
      JOIN lift_sessions l ON l.id = e.session_id
      WHERE l.user_id = ${req.userId} AND l.date <= ${parsed.data.date}::date
        AND EXISTS (SELECT 1 FROM lift_sets s WHERE s.exercise_id = e.id)
    ), ranked AS (
      SELECT *, dense_rank() OVER (
        PARTITION BY lower(name) ORDER BY date DESC, session_id DESC
      ) AS recency
      FROM candidates WHERE name <> ''
    )
    SELECT (array_agg(r.name ORDER BY r.order_index, r.id))[1] AS "exerciseName",
           r.date::text AS date, r.session_id AS "sessionId",
           json_agg(json_build_object(
             'weightLbs', s.weight_lbs, 'reps', s.reps, 'rpe', s.rpe
           ) ORDER BY r.order_index, r.id, s.set_number, s.id) AS sets
    FROM ranked r
    JOIN lift_sets s ON s.exercise_id = r.id
    WHERE r.recency = 1
    GROUP BY lower(r.name), r.date, r.session_id
    ORDER BY lower(r.name)
  `);
  res.json(GetPreviousLiftSetsResponse.parse(result.rows));
});

router.get("/lift-sessions/:id", async (req, res): Promise<void> => {
  const params = GetLiftSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const detail = await getSessionDetail(req.userId, params.data.id);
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
    .set({ ...body.data, name: body.data.name?.trim() ?? body.data.name })
    .where(ownedSession(req.userId, params.data.id))
    .returning();
  if (!session) {
    res.status(404).json({ error: "Lift session not found" });
    return;
  }
  const [summary] = await getSessionSummaries([session]);
  res.json(summary);
});

router.delete("/lift-sessions/:id", async (req, res): Promise<void> => {
  const params = DeleteLiftSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [session] = await db.delete(liftSessionsTable).where(ownedSession(req.userId, params.data.id)).returning();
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

  const [session] = await db.select().from(liftSessionsTable).where(ownedSession(req.userId, params.data.sessionId));
  if (!session) {
    res.status(404).json({ error: "Lift session not found" });
    return;
  }

  const { sets: setsInput, ...exerciseData } = body.data;
  const [exercise] = await db.insert(exercisesTable).values({
    sessionId: session.id,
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
    .where(ownedExercise(req.userId, params.data.id))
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
  const [exercise] = await db.delete(exercisesTable).where(ownedExercise(req.userId, params.data.id)).returning();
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

  const [exercise] = await db.select().from(exercisesTable).where(ownedExercise(req.userId, params.data.exerciseId));
  if (!exercise) {
    res.status(404).json({ error: "Exercise not found" });
    return;
  }

  // Auto-assign set number if not provided
  const [lastSet] = await db
    .select({ max: sql<number>`MAX(set_number)` })
    .from(liftSetsTable)
    .where(eq(liftSetsTable.exerciseId, exercise.id));
  const nextSetNumber = body.data.setNumber ?? ((lastSet?.max ?? 0) + 1);

  const [liftSet] = await db.insert(liftSetsTable).values({
    exerciseId: exercise.id,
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
    .where(ownedSet(req.userId, params.data.id))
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
  const [liftSet] = await db.delete(liftSetsTable).where(ownedSet(req.userId, params.data.id)).returning();
  if (!liftSet) {
    res.status(404).json({ error: "Set not found" });
    return;
  }
  res.sendStatus(204);
});

// ─── CSV Export ───────────────────────────────────────────────────────────────

router.get("/export/lifts", async (req, res): Promise<void> => {
  const sets = await db.select({
    sessionId: liftSessionsTable.id,
    date: liftSessionsTable.date,
    notes: liftSessionsTable.notes,
    exerciseName: exercisesTable.exerciseName,
    setNumber: liftSetsTable.setNumber,
    weightLbs: liftSetsTable.weightLbs,
    reps: liftSetsTable.reps,
    rpe: liftSetsTable.rpe,
  }).from(liftSessionsTable)
    .innerJoin(exercisesTable, eq(exercisesTable.sessionId, liftSessionsTable.id))
    .innerJoin(liftSetsTable, eq(liftSetsTable.exerciseId, exercisesTable.id))
    .where(eq(liftSessionsTable.userId, req.userId))
    .orderBy(desc(liftSessionsTable.date), desc(liftSessionsTable.id),
      exercisesTable.orderIndex, exercisesTable.id, liftSetsTable.setNumber, liftSetsTable.id);

  const headers = ["session_id","session_date","session_notes","exercise_name","set_number","weight_lbs","reps","rpe","tonnage"];
  const rows = sets.map(s => [
    s.sessionId, s.date, (s.notes ?? "").replace(/,/g, ";"),
    s.exerciseName, s.setNumber, s.weightLbs, s.reps, s.rpe ?? "",
    (Number(s.weightLbs) * s.reps).toFixed(1),
  ].join(","));

  const csv = [headers.join(","), ...rows].join("\n");
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=lifts.csv");
  res.send(csv);
});

export default router;
