import { Router, type IRouter } from "express";
import { desc, eq, gte, lte, and } from "drizzle-orm";
import { db, runsTable, liftSessionsTable, exercisesTable, liftSetsTable, trainingActivitiesTable } from "@workspace/db";
import { GetRunStatsQueryParams, GetLiftStatsQueryParams } from "@workspace/api-zod";
import { activityLabel, formatActivityDistance, stairStats, trackSummary, type TrackResult } from "@workspace/planning";
import { loadTrackResults } from "../lib/track-results";

const router: IRouter = Router();

// Both endpoints return minutes per mile. Combine the unrounded totals so
// every mile contributes equally, even when the runs differ in length.
function averagePace(runs: (typeof runsTable.$inferSelect)[]) {
  let miles = 0;
  let seconds = 0;
  for (const run of runs) {
    const distance = Number(run.distanceMiles);
    if (distance <= 0) continue;
    miles += distance;
    seconds += run.durationSeconds;
  }
  return miles > 0 ? seconds / 60 / miles : null;
}

function recentActivityLabel(activity: typeof trainingActivitiesTable.$inferSelect, attempts: TrackResult[] = []) {
  const { activityType, activityDetail, distanceMiles, carriedWeightLbs } = activity;
  const name = activityLabel(activityType, activity);
  if (activityType === "track") return trackSummary(attempts, 2) || name;
  if (["sports", "sauna", "conditioning", "mobility"].includes(activityType)) return name;
  const stats = activityType === "stairmaster" ? stairStats(activity) : [];
  if (!stats.length && Number(distanceMiles) > 0) {
    stats.push(formatActivityDistance(Number(distanceMiles), activityType, activityDetail, undefined, activity.distanceUnit));
  }
  if (activityDetail === "ruck" && carriedWeightLbs != null) stats.push(carriedWeightLbs + " lb");
  return [name, ...stats].join(" · ");
}

function startOfWeek(d: Date): Date {
  const day = d.getDay(); // 0=Sun
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Mon
  return new Date(d.getFullYear(), d.getMonth(), diff);
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function startOfYear(d: Date): Date {
  return new Date(d.getFullYear(), 0, 1);
}

function toDateStr(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function addDays(d: Date, n: number): Date {
  const shifted = new Date(d);
  shifted.setDate(d.getDate() + n);
  return shifted;
}

const COMMON_EXERCISES = [
  "Squat", "Deadlift", "Bench Press", "Pull-Up", "Power Clean",
  "Overhead Press", "Romanian Deadlift", "Barbell Row", "Dip",
  "Incline Bench", "Front Squat", "Hang Clean", "Push Press", "Snatch",
  "Lunges", "Hip Thrust", "Bulgarian Split Squat", "Box Jump",
  "Kettlebell Swing", "Farmer's Carry",
];

// Both the overview and lifting reports need the same history. Restrict
// children through lift_sessions before any data reaches the aggregations.
async function liftHistory(userId: number) {
  const owner = eq(liftSessionsTable.userId, userId);
  const [allSessions, allExercises, allSets] = await Promise.all([
    db.select().from(liftSessionsTable).where(owner)
      .orderBy(desc(liftSessionsTable.date), desc(liftSessionsTable.id)),
    db.select({
      id: exercisesTable.id, sessionId: exercisesTable.sessionId, exerciseName: exercisesTable.exerciseName,
    }).from(exercisesTable)
      .innerJoin(liftSessionsTable, eq(liftSessionsTable.id, exercisesTable.sessionId))
      .where(owner),
    db.select({
      exerciseId: liftSetsTable.exerciseId, weightLbs: liftSetsTable.weightLbs, reps: liftSetsTable.reps,
    }).from(liftSetsTable)
      .innerJoin(exercisesTable, eq(exercisesTable.id, liftSetsTable.exerciseId))
      .innerJoin(liftSessionsTable, eq(liftSessionsTable.id, exercisesTable.sessionId))
      .where(owner),
  ]);
  return { allSessions, allExercises, allSets };
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

router.get("/dashboard", async (req, res): Promise<void> => {
  const now = new Date();
  const weekStart = toDateStr(startOfWeek(now));
  const monthStart = toDateStr(startOfMonth(now));
  const yearStart = toDateStr(startOfYear(now));

  const allRuns = await db.select().from(runsTable).where(eq(runsTable.userId, req.userId))
    .orderBy(desc(runsTable.date), desc(runsTable.id));
  const { allSessions, allExercises, allSets } = await liftHistory(req.userId);
  const allTrainingActivities = await db
    .select()
    .from(trainingActivitiesTable)
    .where(eq(trainingActivitiesTable.userId, req.userId))
    .orderBy(desc(trainingActivitiesTable.date), desc(trainingActivitiesTable.id));

  const runsThisWeek = allRuns.filter(r => r.date >= weekStart);
  const runsThisMonth = allRuns.filter(r => r.date >= monthStart);
  const runsThisYear = allRuns.filter(r => r.date >= yearStart);

  const sessionsThisWeek = allSessions.filter(s => s.date >= weekStart);
  const sessionsThisMonth = allSessions.filter(s => s.date >= monthStart);
  const activitiesThisWeek = allTrainingActivities.filter(a => a.date >= weekStart);
  const activitiesThisMonth = allTrainingActivities.filter(a => a.date >= monthStart);

  const sum = (arr: typeof allRuns) => arr.reduce((t, r) => t + parseFloat(String(r.distanceMiles)), 0);

  const exBySession = new Map<number, number[]>();
  for (const ex of allExercises) {
    if (!exBySession.has(ex.sessionId)) exBySession.set(ex.sessionId, []);
    exBySession.get(ex.sessionId)!.push(ex.id);
  }

  const setsByEx = new Map<number, typeof allSets>();
  for (const s of allSets) {
    if (!setsByEx.has(s.exerciseId)) setsByEx.set(s.exerciseId, []);
    setsByEx.get(s.exerciseId)!.push(s);
  }

  function sessionTonnage(sessionId: number): number {
    const exIds = exBySession.get(sessionId) ?? [];
    return exIds.flatMap(id => setsByEx.get(id) ?? [])
      .reduce((t, s) => t + parseFloat(String(s.weightLbs)) * s.reps, 0);
  }

  const tonnageThisWeek = sessionsThisWeek.reduce((t, s) => t + sessionTonnage(s.id), 0);
  const tonnageThisMonth = sessionsThisMonth.reduce((t, s) => t + sessionTonnage(s.id), 0);

  const longestRun = allRuns.length > 0
    ? Math.max(...allRuns.map(r => parseFloat(String(r.distanceMiles))))
    : null;

  // Recent activity feed: last 10 entries interleaved
  const runItems = allRuns.slice(0, 20).map(r => ({
    id: r.id,
    type: "run" as const,
    date: r.date,
    createdAt: r.createdAt,
    durationSeconds: r.durationSeconds,
    summary: `${parseFloat(String(r.distanceMiles)).toFixed(2)} mi ${r.type} run`,
    detail: r.notes ?? null,
  }));

  const liftItems = allSessions.slice(0, 20).map(s => ({
    id: s.id,
    type: "lift" as const,
    date: s.date,
    createdAt: s.createdAt,
    name: s.name,
    durationSeconds: s.durationSeconds,
    summary: `${s.name ?? "Strength session"} — ${(exBySession.get(s.id) ?? []).length} exercise${exBySession.get(s.id)?.length === 1 ? "" : "s"}`,
    detail: s.notes ?? null,
  }));

  const recent = allTrainingActivities.slice(0, 20);
  const attempts = await loadTrackResults(req.userId, recent);
  const trainingActivityItems = recent.map(activity => ({
    id: activity.id,
    type: "activity" as const,
    date: activity.date,
    createdAt: activity.createdAt,
    durationSeconds: activity.durationSeconds ?? (activity.durationMinutes ? activity.durationMinutes * 60 : null),
    summary: recentActivityLabel(activity, attempts.get(activity.id)),
    detail: activity.notes ?? null,
  }));

  const recentActivity = [...runItems, ...liftItems, ...trainingActivityItems]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 10)
    .map(({ createdAt, ...item }) => item);

  res.json({
    runMileageThisWeek: Math.round(sum(runsThisWeek) * 100) / 100,
    runMileageThisMonth: Math.round(sum(runsThisMonth) * 100) / 100,
    runMileageThisYear: Math.round(sum(runsThisYear) * 100) / 100,
    tonnageThisWeek: Math.round(tonnageThisWeek),
    tonnageThisMonth: Math.round(tonnageThisMonth),
    workoutsThisWeek: runsThisWeek.length + sessionsThisWeek.length + activitiesThisWeek.length,
    workoutsThisMonth: runsThisMonth.length + sessionsThisMonth.length + activitiesThisMonth.length,
    longestRunEver: longestRun ? Math.round(longestRun * 100) / 100 : null,
    avgPaceThisMonth: averagePace(runsThisMonth),
    recentActivity,
  });
});

// ─── Run Stats ────────────────────────────────────────────────────────────────

router.get("/stats/runs", async (req, res): Promise<void> => {
  const parsed = GetRunStatsQueryParams.safeParse(req.query);
  const weeks = parsed.success && parsed.data.weeks ? parsed.data.weeks : 12;

  const now = new Date();
  const weekStart = startOfWeek(now);
  const cutoff = toDateStr(addDays(weekStart, -7 * (weeks - 1)));

  const runs = await db.select().from(runsTable)
    .where(and(eq(runsTable.userId, req.userId), gte(runsTable.date, cutoff), lte(runsTable.date, toDateStr(now))))
    .orderBy(desc(runsTable.date));

  // Weekly buckets
  const weekMap = new Map<string, { mileage: number; count: number }>();
  for (let i = 0; i < weeks; i++) {
    const wk = toDateStr(addDays(weekStart, -7 * (weeks - 1 - i)));
    weekMap.set(wk, { mileage: 0, count: 0 });
  }

  for (const r of runs) {
    const wk = toDateStr(startOfWeek(new Date(r.date + "T12:00:00")));
    if (weekMap.has(wk)) {
      const entry = weekMap.get(wk)!;
      entry.mileage += parseFloat(String(r.distanceMiles));
      entry.count += 1;
    }
  }

  const allRuns = await db.select().from(runsTable).where(eq(runsTable.userId, req.userId));
  const totalMiles = allRuns.reduce((t, r) => t + parseFloat(String(r.distanceMiles)), 0);
  const longestRun = allRuns.length > 0 ? Math.max(...allRuns.map(r => parseFloat(String(r.distanceMiles)))) : null;

  // Type breakdown
  const typeMap = new Map<string, { count: number; miles: number }>();
  for (const r of allRuns) {
    const entry = typeMap.get(r.type) ?? { count: 0, miles: 0 };
    entry.count += 1;
    entry.miles += parseFloat(String(r.distanceMiles));
    typeMap.set(r.type, entry);
  }

  res.json({
    weeklyMileage: Array.from(weekMap.entries()).map(([week, v]) => ({
      week,
      mileage: Math.round(v.mileage * 100) / 100,
      runCount: v.count,
    })),
    totalRuns: allRuns.length,
    totalMiles: Math.round(totalMiles * 100) / 100,
    longestRun: longestRun ? Math.round(longestRun * 100) / 100 : null,
    avgPace: averagePace(allRuns),
    typeBreakdown: Array.from(typeMap.entries()).map(([type, v]) => ({
      type,
      count: v.count,
      totalMiles: Math.round(v.miles * 100) / 100,
    })),
  });
});

// ─── Lift Stats ───────────────────────────────────────────────────────────────

router.get("/stats/lifts", async (req, res): Promise<void> => {
  const parsed = GetLiftStatsQueryParams.safeParse(req.query);
  const weeks = parsed.success && parsed.data.weeks ? parsed.data.weeks : 12;
  const filterExercise = parsed.success ? parsed.data.exerciseName : undefined;

  const now = new Date();
  const weekStart = startOfWeek(now);
  const cutoff = toDateStr(addDays(weekStart, -7 * (weeks - 1)));

  const { allSessions, allExercises, allSets } = await liftHistory(req.userId);
  const today = toDateStr(now);
  const recentSessions = allSessions.filter(s => s.date >= cutoff && s.date <= today);

  const exById = new Map(allExercises.map(e => [e.id, e]));
  const setsByEx = new Map<number, typeof allSets>();
  for (const s of allSets) {
    if (!setsByEx.has(s.exerciseId)) setsByEx.set(s.exerciseId, []);
    setsByEx.get(s.exerciseId)!.push(s);
  }

  const exBySession = new Map<number, typeof allExercises>();
  for (const ex of allExercises) {
    if (!exBySession.has(ex.sessionId)) exBySession.set(ex.sessionId, []);
    exBySession.get(ex.sessionId)!.push(ex);
  }

  // Weekly tonnage buckets
  const weekMap = new Map<string, { tonnage: number; count: number }>();
  for (let i = 0; i < weeks; i++) {
    const wk = toDateStr(addDays(weekStart, -7 * (weeks - 1 - i)));
    weekMap.set(wk, { tonnage: 0, count: 0 });
  }

  for (const s of recentSessions) {
    const wk = toDateStr(startOfWeek(new Date(s.date + "T12:00:00")));
    if (!weekMap.has(wk)) continue;

    const exercises = exBySession.get(s.id) ?? [];
    const relevant = filterExercise ? exercises.filter(e => e.exerciseName === filterExercise) : exercises;
    const sessionTonnage = relevant.flatMap(e => setsByEx.get(e.id) ?? [])
      .reduce((t, set) => t + parseFloat(String(set.weightLbs)) * set.reps, 0);

    const entry = weekMap.get(wk)!;
    entry.tonnage += sessionTonnage;
    // A logged bodyweight workout or a timer-only session still counts.
    if (!filterExercise || relevant.length > 0) entry.count += 1;
  }

  // Exercise bests (Epley 1RM: w * (1 + r/30))
  const exerciseBestMap = new Map<string, { bestWeight: number; bestReps: number; volume: number }>();
  for (const set of allSets) {
    const ex = exById.get(set.exerciseId);
    if (!ex) continue;
    const w = parseFloat(String(set.weightLbs));
    const entry = exerciseBestMap.get(ex.exerciseName) ?? { bestWeight: 0, bestReps: 0, volume: 0 };
    const oneRM = w * (1 + set.reps / 30);
    const existingOneRM = entry.bestWeight * (1 + entry.bestReps / 30);
    if (oneRM > existingOneRM) {
      entry.bestWeight = w;
      entry.bestReps = set.reps;
    }
    entry.volume += w * set.reps;
    exerciseBestMap.set(ex.exerciseName, entry);
  }

  const totalTonnage = allSets.reduce((t, s) => t + parseFloat(String(s.weightLbs)) * s.reps, 0);

  res.json({
    weeklyTonnage: Array.from(weekMap.entries()).map(([week, v]) => ({
      week,
      tonnage: Math.round(v.tonnage),
      sessionCount: v.count,
    })),
    totalSessions: allSessions.length,
    totalTonnage: Math.round(totalTonnage),
    exerciseBests: Array.from(exerciseBestMap.entries()).map(([name, v]) => ({
      exerciseName: name,
      bestWeightLbs: v.bestWeight,
      bestReps: v.bestReps,
      estimatedOneRepMax: Math.round(v.bestWeight * (1 + v.bestReps / 30)),
      totalVolume: Math.round(v.volume),
    })).sort((a, b) => b.totalVolume - a.totalVolume),
  });
});

// ─── Exercise Names ───────────────────────────────────────────────────────────

router.get("/exercise-names", async (req, res): Promise<void> => {
  const userExercises = await db
    .selectDistinct({ name: exercisesTable.exerciseName })
    .from(exercisesTable)
    .innerJoin(liftSessionsTable, eq(liftSessionsTable.id, exercisesTable.sessionId))
    .where(eq(liftSessionsTable.userId, req.userId));
  const userNames = userExercises.map(e => e.name);
  const merged = Array.from(new Set([...COMMON_EXERCISES, ...userNames])).sort();
  res.json(merged);
});

export default router;
