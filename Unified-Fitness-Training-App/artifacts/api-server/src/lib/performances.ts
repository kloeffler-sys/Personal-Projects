import { and, desc, eq, inArray, isNull, lte } from "drizzle-orm";
import {
  db, exercisesTable, liftSessionsTable as lifts, liftSetsTable as sets,
  performanceResultsTable as results, runsTable as runs, trainingActivitiesTable as activities,
} from "@workspace/db";
import {
  activityDistanceUnit, goalSports, mileMeters, milesToDistance, type ActivityDistanceUnit, type Performance, type WorkoutType,
} from "@workspace/planning";
import { workoutDate } from "./workout-date";

export function performanceDay(input: unknown) {
  if (input === undefined) {
    const now = new Date();
    return new Date(now.valueOf() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  }
  const parsed = workoutDate.safeParse(input);
  return parsed.success ? parsed.data : null;
}

// The same owner and local-day filters apply to manual history, goals and PRs.
export function readResults(userId: number, today: string, sports?: WorkoutType[], includeSessions = false) {
  return db.select().from(results).where(and(
    eq(results.userId, userId), lte(results.date, today), sports && inArray(results.sport, sports),
    includeSessions ? undefined : isNull(results.trainingActivityId),
  )).orderBy(desc(results.date), desc(results.createdAt), desc(results.id));
}

function performanceMeters(miles: number, unit: ActivityDistanceUnit) {
  // Restore whole pool lengths before converting, then compare with the same
  // millimeter precision as manual distances and targets (e.g. 5.2 miles).
  const distance = milesToDistance(miles, unit);
  return Number((distance * (unit === "mi" ? mileMeters : unit === "yd" ? 0.9144 : 1)).toFixed(3));
}

async function runEntries(userId: number, today: string): Promise<Performance[]> {
  const rows = await db.select({
    sourceId: runs.id, date: runs.date, miles: runs.distanceMiles, duration: runs.durationSeconds, runType: runs.type,
  }).from(runs).where(and(eq(runs.userId, userId), lte(runs.date, today)));
  return rows.map(({ miles, ...row }) => ({
    ...row, source: "run", sport: "run", distanceMeters: performanceMeters(Number(miles), "mi"),
  }));
}

async function activityEntries(userId: number, today: string, sports: WorkoutType[]): Promise<Performance[]> {
  const rows = await db.select({
    sourceId: activities.id, date: activities.date, sport: activities.activityType,
    activityDetail: activities.activityDetail, miles: activities.distanceMiles, distanceUnit: activities.distanceUnit,
    seconds: activities.durationSeconds, minutes: activities.durationMinutes, carried_weight: activities.carriedWeightLbs,
    floors: activities.floorsClimbed, steps: activities.stepsClimbed,
  }).from(activities).where(and(
    eq(activities.userId, userId), lte(activities.date, today), inArray(activities.activityType, sports),
  ));
  return rows.map(({ sport, miles, minutes, seconds, ...row }) => {
    const unit = activityDistanceUnit(sport, row.activityDetail, row.distanceUnit);
    const distanceMeters = miles == null ? null : performanceMeters(Number(miles), unit);
    return {
      ...row, source: "activity", sport: sport as WorkoutType, duration: seconds ?? minutes * 60, distanceMeters,
    };
  });
}

export function readLiftSets(userId: number, today: string) {
  return db.select({
    sourceId: lifts.id, date: lifts.date, createdAt: lifts.createdAt,
    exerciseName: exercisesTable.exerciseName, weight: sets.weightLbs, reps: sets.reps,
  }).from(sets)
    .innerJoin(exercisesTable, eq(sets.exerciseId, exercisesTable.id))
    .innerJoin(lifts, eq(exercisesTable.sessionId, lifts.id))
    .where(and(eq(lifts.userId, userId), lte(lifts.date, today)));
}

// At most one query per workout family and one for results, regardless of how
// many goals or benchmarks the athlete has.
export async function loadPerformances(userId: number, today: string, sports: WorkoutType[] = goalSports): Promise<Performance[]> {
  if (!sports.length) return [];
  // Track records are individual attempts. The containing session is never
  // another performance, even when a duration was logged for the workout.
  const timed = sports.filter(sport => sport !== "strength" && sport !== "run" && sport !== "track");
  const [recorded, runs, lifts, activities] = await Promise.all([
    readResults(userId, today, sports, true),
    sports.includes("run") ? runEntries(userId, today) : [],
    sports.includes("strength") ? readLiftSets(userId, today) : [],
    timed.length ? activityEntries(userId, today, timed) : [],
  ]);
  return [
    ...runs,
    ...activities,
    ...lifts.map(({ createdAt, weight, ...set }): Performance => ({
      ...set, source: "lift", sport: "strength", weight: Number(weight),
    })),
    ...recorded.map(({ id, userId, createdAt, updatedAt, notes, trainingActivityId, orderIndex, timing, ...entry }): Performance => ({
      ...entry, ...(entry.sport === "track" && { timing }),
      source: trainingActivityId == null ? "result" : "activity", sourceId: trainingActivityId ?? id,
    })),
  ];
}
