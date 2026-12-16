import { Router, type IRouter } from "express";
import { desc, eq } from "drizzle-orm";
import { db, runsTable, liftSetsTable, exercisesTable, liftSessionsTable } from "@workspace/db";

const router: IRouter = Router();

// ─── Standard race distances ───────────────────────────────────────────────────

const STANDARD_DISTANCES = [
  { label: "1 Mile",        targetMiles: 1.0,    toleranceMiles: 0.06 },
  { label: "2 Mile",        targetMiles: 2.0,    toleranceMiles: 0.1  },
  { label: "5K",            targetMiles: 3.107,  toleranceMiles: 0.2  },
  { label: "10K",           targetMiles: 6.214,  toleranceMiles: 0.35 },
  { label: "Half Marathon", targetMiles: 13.109, toleranceMiles: 0.6  },
  { label: "Marathon",      targetMiles: 26.219, toleranceMiles: 0.8  },
] as const;

// ─── GET /prs/runs ─────────────────────────────────────────────────────────────

router.get("/prs/runs", async (req, res): Promise<void> => {
  const allRuns = await db.select().from(runsTable).where(eq(runsTable.userId, req.userId)).orderBy(desc(runsTable.date));

  if (allRuns.length === 0) {
    res.json({
      longestRun: null,
      fastestDistances: STANDARD_DISTANCES.map((d) => ({ label: d.label, targetMiles: d.targetMiles, run: null })),
    });
    return;
  }

  // Longest run by distance
  const longestRun = allRuns.reduce((best, r) =>
    parseFloat(String(r.distanceMiles)) > parseFloat(String(best.distanceMiles)) ? r : best,
  );

  // Fastest at each standard distance (minimum durationSeconds within tolerance band)
  const fastestDistances = STANDARD_DISTANCES.map(({ label, targetMiles, toleranceMiles }) => {
    const candidates = allRuns.filter((r) => {
      const dist = parseFloat(String(r.distanceMiles));
      return dist >= targetMiles - toleranceMiles && dist <= targetMiles + toleranceMiles;
    });
    if (candidates.length === 0) return { label, targetMiles, run: null };

    const fastest = candidates.reduce((best, r) =>
      r.durationSeconds < best.durationSeconds ? r : best,
    );
    return {
      label,
      targetMiles,
      run: {
        id: fastest.id,
        date: fastest.date,
        durationSeconds: fastest.durationSeconds,
        distanceMiles: parseFloat(String(fastest.distanceMiles)),
        type: fastest.type,
      },
    };
  });

  res.json({
    longestRun: {
      id: longestRun.id,
      date: longestRun.date,
      distanceMiles: parseFloat(String(longestRun.distanceMiles)),
      durationSeconds: longestRun.durationSeconds,
      type: longestRun.type,
    },
    fastestDistances,
  });
});

// ─── GET /prs/lifts ────────────────────────────────────────────────────────────

router.get("/prs/lifts", async (req, res): Promise<void> => {
  // Single joined query: sets → exercises → sessions
  const rows = await db
    .select({
      exerciseName: exercisesTable.exerciseName,
      sessionId: liftSessionsTable.id,
      sessionDate: liftSessionsTable.date,
      setId: liftSetsTable.id,
      weightLbs: liftSetsTable.weightLbs,
      reps: liftSetsTable.reps,
    })
    .from(liftSetsTable)
    .innerJoin(exercisesTable, eq(liftSetsTable.exerciseId, exercisesTable.id))
    .innerJoin(liftSessionsTable, eq(exercisesTable.sessionId, liftSessionsTable.id))
    .where(eq(liftSessionsTable.userId, req.userId));

  if (rows.length === 0) {
    res.json([]);
    return;
  }

  // Group by exercise name
  const byExercise = new Map<string, typeof rows>();
  for (const row of rows) {
    if (!byExercise.has(row.exerciseName)) byExercise.set(row.exerciseName, []);
    byExercise.get(row.exerciseName)!.push(row);
  }

  const result: unknown[] = [];

  for (const [exerciseName, sets] of byExercise) {
    // Max weight lifted in a single set
    let maxWeightRow = sets[0]!;
    for (const s of sets) {
      if (parseFloat(String(s.weightLbs)) > parseFloat(String(maxWeightRow.weightLbs))) {
        maxWeightRow = s;
      }
    }

    // Best estimated 1RM — Epley: weight × (1 + reps / 30)
    let best1RMRow = sets[0]!;
    let best1RMValue = parseFloat(String(sets[0]!.weightLbs)) * (1 + sets[0]!.reps / 30);
    for (const s of sets) {
      const est = parseFloat(String(s.weightLbs)) * (1 + s.reps / 30);
      if (est > best1RMValue) {
        best1RMValue = est;
        best1RMRow = s;
      }
    }

    // Best single-session tonnage for this exercise
    const sessionTonnage = new Map<number, { tonnage: number; date: string }>();
    for (const s of sets) {
      const prev = sessionTonnage.get(s.sessionId) ?? { tonnage: 0, date: s.sessionDate };
      prev.tonnage += parseFloat(String(s.weightLbs)) * s.reps;
      sessionTonnage.set(s.sessionId, prev);
    }
    let maxTonnageSessId = sets[0]!.sessionId;
    let maxTonnageValue = 0;
    for (const [sid, { tonnage }] of sessionTonnage) {
      if (tonnage > maxTonnageValue) { maxTonnageValue = tonnage; maxTonnageSessId = sid; }
    }
    const maxTonnageSess = sessionTonnage.get(maxTonnageSessId)!;

    result.push({
      exerciseName,
      maxWeight: {
        weightLbs: parseFloat(String(maxWeightRow.weightLbs)),
        reps: maxWeightRow.reps,
        date: maxWeightRow.sessionDate,
        sessionId: maxWeightRow.sessionId,
      },
      best1RM: {
        estimated: Math.round(best1RMValue),
        weightLbs: parseFloat(String(best1RMRow.weightLbs)),
        reps: best1RMRow.reps,
        date: best1RMRow.sessionDate,
        sessionId: best1RMRow.sessionId,
      },
      maxSessionTonnage: {
        tonnage: Math.round(maxTonnageValue),
        date: maxTonnageSess.date,
        sessionId: maxTonnageSessId,
      },
    });
  }

  result.sort((a: any, b: any) => a.exerciseName.localeCompare(b.exerciseName));
  res.json(result);
});

export default router;
