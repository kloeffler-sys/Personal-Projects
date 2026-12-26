import { Router, type IRouter, type Request } from "express";
import { desc, eq, gte, lte, and, min } from "drizzle-orm";
import { db, trainingProfileTable, runsTable, liftSessionsTable, exercisesTable, liftSetsTable, trainingActivitiesTable } from "@workspace/db";
import { GetRunStatsQueryParams, GetLiftStatsQueryParams } from "@workspace/api-zod";
import { z } from "zod";
import { athleteDay, serverDay } from "../lib/plan-lifecycle";
import { addDays, weekOf, type WeekStart, weeksBetween, activityLabel, formatActivityDistance, stairStats, trackSummary, type TrackResult } from "@workspace/planning";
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

async function weekStartFor(userId: number): Promise<WeekStart> {
  const [profile] = await db.select({ day: trainingProfileTable.weekStartsOn }).from(trainingProfileTable)
    .where(eq(trainingProfileTable.userId, userId));
  return profile?.day === 0 || profile?.day === 6 ? profile.day : 1;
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

const COMMON_EXERCISES = [
  "Squat", "Deadlift", "Bench Press", "Pull-Up", "Power Clean",
  "Overhead Press", "Romanian Deadlift", "Barbell Row", "Dip",
  "Incline Bench", "Front Squat", "Hang Clean", "Push Press", "Snatch",
  "Lunges", "Hip Thrust", "Bulgarian Split Squat", "Box Jump",
  "Kettlebell Swing", "Farmer's Carry",
];

// Both the overview and lifting reports need the same history. Restrict
// children through lift_sessions before any data reaches the aggregations.
async function liftHistory(userId: number, range?: { start: string; today: string }) {
  const owner = and(
    eq(liftSessionsTable.userId, userId),
    range && gte(liftSessionsTable.date, range.start),
    range && lte(liftSessionsTable.date, range.today),
  );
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
  const weekStart = weekOf(toDateStr(now), await weekStartFor(req.userId));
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

// ─── Progress stats ─────────────────────────────────────────────────────────

// Query values arrive as strings. Zod's boolean coercion treats "false" as true.
const periodFields = { allTime: z.enum(["true", "false"]).optional(), today: z.string().optional() };
const runQuery = GetRunStatsQueryParams.extend(periodFields);
const liftQuery = GetLiftStatsQueryParams.extend(periodFields);
const invalidPeriod = { error: "Check the number of weeks, allTime and today's date." };

function periodQuery(query: Request["query"]) {
  return query.allTime === "true" ? { ...query, weeks: undefined } : query;
}

// Keep the precision of the stored measurements. Rounding individual weeks
// to whole pounds or hundredths of a mile can distort the overall sum.
const mileage = (value: number) => Number(value.toFixed(3));
const tonnage = (value: number) => Number(value.toFixed(2));

async function statsPeriod(table: typeof runsTable | typeof liftSessionsTable, userId: number,
  { today: localDay, weeks = 12, allTime }: z.infer<typeof runQuery>) {
  const today = localDay === undefined ? serverDay() : athleteDay(localDay);
  if (!today || (allTime !== "true" && (!Number.isInteger(weeks) || weeks > weeksBetween("0001-01-01", today)))) return;

  // The first actual workout distinguishes an empty timeframe from a new
  // athlete, and supplies the exact date for the All time caption.
  const [{ firstWorkoutDate }] = await db.select({ firstWorkoutDate: min(table.date) }).from(table)
    .where(and(eq(table.userId, userId), lte(table.date, today)));
  const firstDay = await weekStartFor(userId);
  const start = allTime === "true" ? weekOf(firstWorkoutDate ?? today, firstDay) : weekOf(today, firstDay, weeks - 1);
  const buckets = new Map<string, { total: number; count: number }>();
  for (let week = start; week <= today; week = addDays(week, 7)) {
    buckets.set(week, { total: 0, count: 0 });
  }
  return { firstWorkoutDate, today, start, buckets, firstDay };
}

router.get("/stats/runs", async (req, res): Promise<void> => {
  const parsed = runQuery.safeParse(periodQuery(req.query));
  const period = parsed.success && await statsPeriod(runsTable, req.userId, parsed.data);
  if (!period) { res.status(400).json(invalidPeriod); return; }

  const { firstWorkoutDate, today, start, buckets } = period;
  const runs = await db.select().from(runsTable)
    .where(and(eq(runsTable.userId, req.userId), gte(runsTable.date, start), lte(runsTable.date, today)))
    .orderBy(desc(runsTable.date));

  let totalMiles = 0;
  let longestRun = 0;
  const typeMap = new Map<string, { count: number; miles: number }>();
  for (const run of runs) {
    const miles = Number(run.distanceMiles);
    totalMiles += miles;
    longestRun = Math.max(longestRun, miles);
    const week = buckets.get(weekOf(run.date, period.firstDay))!;
    week.total += miles;
    week.count += 1;
    const entry = typeMap.get(run.type) ?? { count: 0, miles: 0 };
    entry.count += 1;
    entry.miles += miles;
    typeMap.set(run.type, entry);
  }

  res.json({
    firstWorkoutDate,
    weeklyMileage: Array.from(buckets.entries()).map(([week, v]) => ({
      week,
      mileage: mileage(v.total),
      runCount: v.count,
    })),
    totalRuns: runs.length,
    totalMiles: mileage(totalMiles),
    longestRun: longestRun || null,
    avgPace: averagePace(runs),
    typeBreakdown: Array.from(typeMap.entries()).map(([type, v]) => ({
      type,
      count: v.count,
      totalMiles: mileage(v.miles),
    })),
  });
});

// ─── Lift Stats ───────────────────────────────────────────────────────────────

router.get("/stats/lifts", async (req, res): Promise<void> => {
  const parsed = liftQuery.safeParse(periodQuery(req.query));
  const period = parsed.success && await statsPeriod(liftSessionsTable, req.userId, parsed.data);
  if (!parsed.success || !period) { res.status(400).json(invalidPeriod); return; }

  const { exerciseName } = parsed.data;
  const { buckets, firstWorkoutDate } = period;
  const { allSessions, allExercises, allSets } = await liftHistory(req.userId, period);
  // Count unweighted and timer-only sessions too. The exercise filter
  // affects only weekly tonnage, never the cards or per-exercise bests.
  const sessionWeeks = new Map(allSessions.map(session => {
    const week = buckets.get(weekOf(session.date, period.firstDay))!;
    week.count++;
    return [session.id, week];
  }));
  const exById = new Map(allExercises.map(e => [e.id, e]));
  const exerciseBestMap = new Map<string, { bestWeight: number; bestReps: number; volume: number }>();
  let totalTonnage = 0;
  for (const set of allSets) {
    const ex = exById.get(set.exerciseId);
    const week = ex && sessionWeeks.get(ex.sessionId);
    if (!ex || !week) continue;
    const weight = Number(set.weightLbs);
    const volume = weight * set.reps;
    totalTonnage += volume;
    if (!exerciseName || ex.exerciseName === exerciseName) week.total += volume;

    // Keep the set with the highest Epley estimate in this period.
    const entry = exerciseBestMap.get(ex.exerciseName) ?? { bestWeight: weight, bestReps: set.reps, volume: 0 };
    if (weight * (1 + set.reps / 30) > entry.bestWeight * (1 + entry.bestReps / 30)) {
      entry.bestWeight = weight;
      entry.bestReps = set.reps;
    }
    entry.volume += volume;
    exerciseBestMap.set(ex.exerciseName, entry);
  }

  res.json({
    firstWorkoutDate,
    weeklyTonnage: Array.from(buckets.entries()).map(([week, v]) => ({
      week,
      tonnage: tonnage(v.total),
      sessionCount: v.count,
    })),
    totalSessions: allSessions.length,
    totalTonnage: tonnage(totalTonnage),
    exerciseBests: Array.from(exerciseBestMap.entries()).map(([name, v]) => ({
      exerciseName: name,
      bestWeightLbs: v.bestWeight,
      bestReps: v.bestReps,
      estimatedOneRepMax: Math.round(v.bestWeight * (1 + v.bestReps / 30)),
      totalVolume: tonnage(v.volume),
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
