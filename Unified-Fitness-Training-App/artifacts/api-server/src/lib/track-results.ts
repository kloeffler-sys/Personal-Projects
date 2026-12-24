import { and, eq, inArray } from "drizzle-orm";
import { db, performanceResultsTable as results, type TrainingActivity } from "@workspace/db";
import { trackEvent, trackMeasure, type TrackResult, type TrackTiming } from "@workspace/planning";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Activity = Pick<TrainingActivity, "id" | "activityType">;
export type SavedAttempt = TrackResult & { id: number; timing: TrackTiming | null };

// All activity lists, calendar days and plan comparisons share one ordered
// query. Never include a manual PR, even for a matching event and day.
export async function loadTrackResults(userId: number, activities: Activity[], query: Transaction | typeof db = db) {
  const grouped = new Map<number, SavedAttempt[]>();
  const ids = activities.filter(a => a.activityType === "track").map(a => a.id);
  if (!ids.length) return grouped;
  const rows = await query.select({
    id: results.id, activityId: results.trainingActivityId, event: results.activityDetail,
    value: results.value, timing: results.timing,
  }).from(results).where(and(eq(results.userId, userId), inArray(results.trainingActivityId, ids)))
    .orderBy(results.trainingActivityId, results.orderIndex, results.id);
  for (const { activityId, id, event, value, timing } of rows) {
    const definition = trackEvent(event);
    if (activityId == null || !definition) continue;
    const attempts = grouped.get(activityId) ?? [];
    attempts.push({ id, event: definition.key, value, timing });
    grouped.set(activityId, attempts);
  }
  return grouped;
}

export async function writeTrackResults(tx: Transaction, activity: TrainingActivity, attempts: TrackResult[],
  replace = false) {
  const { userId, id: trainingActivityId, date } = activity;
  if (replace) await tx.delete(results).where(and(
    eq(results.userId, userId), eq(results.trainingActivityId, trainingActivityId),
  ));
  if (!attempts.length) return [];
  const saved = await tx.insert(results).values(attempts.map(({ event, value, timing }, orderIndex) => ({
    ...trackMeasure(event), userId, trainingActivityId, date, value, timing, orderIndex,
  }))).returning({ id: results.id, orderIndex: results.orderIndex });
  return saved.sort((a, b) => a.orderIndex! - b.orderIndex!).map(({ id, orderIndex }): SavedAttempt => {
    const attempt = attempts[orderIndex!]!;
    return { id, event: attempt.event, value: attempt.value, timing: attempt.timing ?? null };
  });
}
