import { Router, type IRouter } from "express";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, runsTable, liftSessionsTable, trainingActivitiesTable } from "@workspace/db";
import type { CalendarDay } from "@workspace/api-zod";
import { loadTrackResults } from "../lib/track-results";

const router: IRouter = Router();

// GET /calendar?year=2026&month=7
router.get("/calendar", async (req, res): Promise<void> => {
  const year = parseInt(String(req.query["year"] ?? new Date().getFullYear()), 10);
  const month = parseInt(String(req.query["month"] ?? new Date().getMonth() + 1), 10);

  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) {
    res.status(400).json({ error: "Invalid year or month" });
    return;
  }

  const firstDay = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDayDate = new Date(year, month, 0);
  const lastDay = `${year}-${String(month).padStart(2, "0")}-${String(lastDayDate.getDate()).padStart(2, "0")}`;

  const [runs, liftSessions, trainingActivities] = await Promise.all([
    db.select().from(runsTable).where(and(eq(runsTable.userId, req.userId), gte(runsTable.date, firstDay), lte(runsTable.date, lastDay))),
    db.select().from(liftSessionsTable).where(and(eq(liftSessionsTable.userId, req.userId), gte(liftSessionsTable.date, firstDay), lte(liftSessionsTable.date, lastDay))),
    db.select().from(trainingActivitiesTable)
      .where(and(eq(trainingActivitiesTable.userId, req.userId), gte(trainingActivitiesTable.date, firstDay), lte(trainingActivitiesTable.date, lastDay))),
  ]);

  // Fetch exercises+sets for all sessions using raw SQL for simplicity
  let exercisesBySession: Record<number, { exerciseName: string; weightLbs: string | null; reps: number }[]> = {};

  if (liftSessions.length > 0) {
    const rows = await db.execute(sql`
      SELECT e.session_id, e.exercise_name, s.weight_lbs, s.reps
      FROM exercises e
      JOIN lift_sessions l ON l.id = e.session_id
      LEFT JOIN lift_sets s ON s.exercise_id = e.id
      WHERE l.user_id = ${req.userId} AND l.date BETWEEN ${firstDay}::date AND ${lastDay}::date
      ORDER BY e.session_id, e.order_index, e.id, s.set_number, s.id
    `) as { rows: { session_id: number; exercise_name: string; weight_lbs: string | null; reps: number }[] };

    for (const row of rows.rows) {
      if (!exercisesBySession[row.session_id]) exercisesBySession[row.session_id] = [];
      exercisesBySession[row.session_id]!.push({
        exerciseName: row.exercise_name,
        weightLbs: row.weight_lbs,
        reps: row.reps ?? 0,
      });
    }
  }

  // Build day map
  const dayMap: Record<string, CalendarDay> = {};

  const ensureDay = (d: string) => {
    if (!dayMap[d]) dayMap[d] = { runs: [], lifts: [], activities: [], totalMiles: 0, totalTonnage: 0, totalActivityMinutes: 0 };
  };

  for (const run of runs) {
    const d = run.date;
    ensureDay(d);
    const miles = parseFloat(String(run.distanceMiles));
    dayMap[d]!.totalMiles += miles;
    dayMap[d]!.runs.push({
      id: run.id,
      type: run.type,
      distanceMiles: miles,
      durationSeconds: run.durationSeconds,
      treadmill: run.treadmill,
      inclinePercent: run.inclinePercent != null ? parseFloat(String(run.inclinePercent)) : null,
      notes: run.notes,
      avgHr: run.avgHr,
      rpe: run.rpe,
    });
  }

  for (const session of liftSessions) {
    const d = session.date;
    ensureDay(d);
    const exRows = exercisesBySession[session.id] ?? [];
    const tonnage = exRows.reduce((sum, r) => sum + parseFloat(String(r.weightLbs ?? 0)) * (r.reps ?? 0), 0);
    dayMap[d]!.totalTonnage += tonnage;
    const names = [...new Set(exRows.map((r) => r.exerciseName))];
    dayMap[d]!.lifts.push({
      id: session.id,
      name: session.name,
      competition: session.competition,
      durationSeconds: session.durationSeconds,
      notes: session.notes,
      exerciseNames: names,
      tonnage: Math.round(tonnage),
    });
  }

  const attempts = await loadTrackResults(req.userId, trainingActivities);
  for (const activity of trainingActivities) {
    const d = activity.date;
    ensureDay(d);
    dayMap[d]!.totalActivityMinutes += activity.durationMinutes;
    dayMap[d]!.activities.push({
      id: activity.id,
      results: attempts.get(activity.id) ?? [],
      durationSeconds: activity.durationSeconds,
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
    });
  }

  res.json({ year, month, days: dayMap });
});

export default router;
