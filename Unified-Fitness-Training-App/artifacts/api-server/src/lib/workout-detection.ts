import { and, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import {
  db, deviceActivitiesTable as receipts, eventResultsTable as events, liftSessionsTable as lifts,
  planSessionLinksTable as plans, runsTable as runs, trainingActivitiesTable as activities,
  trainingProfileTable as profiles, workoutRecordingsTable as recordings,
} from "@workspace/db";
import {
  detectWorkout, detectionLimits, detectionSchema, detectionVersion, deviceMarker, highestSustainedHeartRate,
  isLongRun, type transientDetection, type WorkoutDetection, type WorkoutRecording,
} from "@workspace/devices";
import { addDays, type WorkoutKind } from "@workspace/planning";
import { logger } from "./logger";
import type { Tx } from "./plan-links";
import { recordingSchema } from "./recording-schema";
import { nextRevision } from "./session-edit";

type Run = typeof runs.$inferSelect;
type Target = { kind: WorkoutKind; id: number };
export type DetectionInput = WorkoutDetection | ReturnType<typeof transientDetection>;
export type Analysis = { detection?: WorkoutDetection; runType?: string; runUpdatedAt?: string };

export function savedSeries({ version, stats, laps, readings, splitType }: typeof recordings.$inferSelect) {
  return recordingSchema.parse({ version, stats, laps, readings, splitType });
}

export function currentDetection(value: unknown, version: number | null, sport: string) {
  if (version !== detectionVersion) return;
  const parsed = detectionSchema.safeParse(value);
  return parsed.success && parsed.data.sport === sport ? parsed.data : undefined;
}

async function applyType(tx: Tx, run: Run, result: WorkoutDetection, maxChanged: boolean): Promise<Analysis> {
  const type = result.suggestedType;
  if (!type || !result.reliable || !result.maxHeartRate || result.sport !== "run" ||
    result.pattern !== (type === "Interval" ? "Intervals" : type) || type === run.type) return {};
  if (run.stravaId != null || run.typeConfirmed || !run.notes?.match(deviceMarker) ||
    run.type === "Trail" || run.type === "Race") return {};
  const imported = run.typeSource === "import" && run.type === "Other";
  if (!imported && !(maxChanged && run.typeSource === "detected")) return {};
  if ((await tx.select({ id: plans.runId }).from(plans).where(eq(plans.runId, run.id))).length ||
    (await tx.select({ id: events.runId }).from(events).where(eq(events.runId, run.id))).length) return {};

  // Duplicate review locks the receipt first. If that review is under way,
  // retry on the next open instead of waiting on it while holding the run.
  const receipt = and(eq(receipts.userId, run.userId), eq(receipts.workoutKind, "run"), eq(receipts.workoutId, run.id),
    sql`date_trunc('milliseconds', ${receipts.workoutUpdatedAt}) = ${run.updatedAt.toISOString()}::timestamptz`);
  await tx.select({ id: receipts.id }).from(receipts).where(receipt).for("update", { noWait: true });
  const updatedAt = nextRevision(run.updatedAt);
  await tx.update(runs).set({
    type, typeSource: "detected", updatedAt, detectedFromAt: run.updatedAt, detectedFromType: run.type,
  }).where(and(eq(runs.id, run.id), eq(runs.userId, run.userId)));
  // Advance only receipts that still matched. A real notes edit must keep
  // the duplicate review's "edited" warning even if the type changes later.
  await tx.update(receipts).set({ workoutUpdatedAt: updatedAt }).where(receipt);
  return { runType: type, runUpdatedAt: updatedAt.toISOString() };
}

async function analyze(tx: Tx, userId: number, target: Target, recording: WorkoutRecording, full: DetectionInput, profileChanged: boolean) {
  const [run] = target.kind === "run" ? await tx.select().from(runs)
    .where(and(eq(runs.id, target.id), eq(runs.userId, userId))).for("update") : [];
  const [activity] = target.kind === "activity" ? await tx.select({ sport: activities.activityType }).from(activities)
    .where(and(eq(activities.id, target.id), eq(activities.userId, userId))).for("update") : [];
  const sport = run ? "run" : activity?.sport;
  if (!sport || (sport !== "run" && sport !== "cycling" && sport !== "rowing")) return {};
  const where = and(eq(recordings.userId, userId), eq(recordings.state, "ready"),
    eq(run ? recordings.runId : recordings.trainingActivityId, target.id));
  const [saved] = await tx.select({
    detection: recordings.detection, version: recordings.detectionVersion,
    checked: recordings.heartRateChecked, max: profiles.maxHeartRate,
  }).from(recordings).leftJoin(profiles, eq(profiles.userId, recordings.userId)).where(where);
  if (!saved) return {};
  const previous = currentDetection(saved.detection, saved.version, sport);
  // A deliberate profile change may coincide with an upgrade. Opening
  // the same old-version result on its own only refreshes the card.
  const maxChanged = previous ? previous.maxHeartRate !== saved.max : profileChanged;
  if (previous && !maxChanged) return { detection: previous };

  // Downsampling can hide missing heartbeats or cadence lock. A new maximum
  // cannot make the original sensor signal trustworthy, even if its compact
  // chart looks clean. Preserve any pace-only repeats from the full data.
  if (previous && !previous.reliable) {
    const detection = { ...previous, maxHeartRate: saved.max };
    await tx.update(recordings).set({ detection }).where(where);
    return { detection };
  }

  const miles = run ? (await tx.select({ miles: runs.distanceMiles }).from(runs).where(and(
    eq(runs.userId, userId), gte(runs.date, addDays(run.date, -detectionLimits.historyDays)), lt(runs.date, run.date),
  ))).map(row => Number(row.miles)) : [];
  const distance = run ? Number(run.distanceMiles) : undefined;
  const supplied = typeof full === "function" ? full(saved.max, miles, distance) : full;
  // A browser upload can race a profile edit. Use this athlete's current
  // maximum and actual run history, never another file's sport or history.
  const result = supplied?.sport === sport && (supplied.maxHeartRate === saved.max || !supplied.reliable)
    ? { ...supplied, maxHeartRate: saved.max }
    : detectWorkout(recording, sport, run?.treadmill ?? false, saved.max, miles, distance);
  if (run && (result.pattern === "Easy" || result.pattern === "Long Run")) {
    result.pattern = isLongRun(recording.stats.durationSeconds ?? run.durationSeconds, miles, Number(run.distanceMiles))
      ? "Long Run" : "Easy";
    result.suggestedType = result.pattern;
  }
  const detection = detectionSchema.parse(result);
  await tx.update(recordings).set({
    detection, detectionVersion,
    ...(!saved.checked && { highestHeld: detection.reliable && detection.highestHeld ? Math.floor(detection.highestHeld) : null,
      heartRateChecked: true }),
  }).where(where);
  // Reopening a previously analyzed workout after a rules change may
  // update the card, never the log. A new maximum is a separate decision.
  const change = run && (saved.version == null || maxChanged)
    ? await applyType(tx, run, detection, maxChanged) : {};
  return { detection, ...change };
}

// Within a sync transaction this creates a savepoint, after the recording
// itself was saved. A classifier or classification write failure is retryable
// on the next page open and must never abort the import.
export async function analyzeRecording(store: typeof db | Tx, userId: number, target: Target,
  recording: WorkoutRecording, full?: DetectionInput, profileChanged = false): Promise<Analysis> {
  if (target.kind === "lift") return {};
  try {
    return await store.transaction(tx => analyze(tx, userId, target, recording, full, profileChanged));
  } catch {
    logger.warn("Unable to analyze this recording. Will retry when opened.");
    return {};
  }
}

export async function recheckRunTypes(userId: number) {
  // Keep the chart data out of the lookup and read only eligible runs,
  // one at a time. Lock and recheck the choice before any automatic change.
  const eligible = await db.select({ id: runs.id }).from(runs).innerJoin(recordings, and(
    eq(recordings.runId, runs.id), eq(recordings.userId, userId), eq(recordings.state, "ready"),
  )).where(and(eq(runs.userId, userId), isNull(runs.stravaId), eq(runs.typeConfirmed, false),
    or(eq(runs.typeSource, "detected"), and(eq(runs.typeSource, "import"), eq(runs.type, "Other")))));
  for (const { id } of eligible) {
    const [saved] = await db.select().from(recordings).where(and(eq(recordings.userId, userId), eq(recordings.runId, id)));
    if (!saved) continue;
    try {
      await analyzeRecording(db, userId, { kind: "run", id }, savedSeries(saved), undefined, true);
    } catch {
      logger.warn("Could not read a saved recording for a profile update.");
    }
  }
}

export async function highestHeartRate(userId: number, today: string) {
  const day = sql<string>`coalesce(${runs.date}, ${activities.date}, ${lifts.date})`;
  const recent = await db.select({
    id: recordings.id, date: day, bpm: recordings.highestHeld, checked: recordings.heartRateChecked,
    runId: recordings.runId, sport: activities.activityType,
  }).from(recordings)
    .leftJoin(runs, and(eq(runs.userId, userId), eq(runs.id, recordings.runId)))
    .leftJoin(activities, and(eq(activities.userId, userId), eq(activities.id, recordings.trainingActivityId)))
    .leftJoin(lifts, and(eq(lifts.userId, userId), eq(lifts.id, recordings.liftSessionId)))
    .where(and(eq(recordings.userId, userId), eq(recordings.state, "ready"),
      sql`${day} between (${today}::date - interval '12 months')::date and ${today}::date`));
  let best: { bpm: number | null; date: string | null } = { bpm: null, date: null };
  for (const row of recent) {
    let bpm = row.bpm;
    if (!row.checked) {
      // Legacy recordings only. Cache the ten-second peak independently
      // without classifying the run or changing its type on the profile page.
      const where = and(eq(recordings.userId, userId), eq(recordings.id, row.id));
      const [saved] = await db.select().from(recordings).where(where);
      if (!saved) continue;
      bpm = highestSustainedHeartRate(savedSeries(saved), row.runId ? "run" : row.sport ?? "strength");
      await db.update(recordings).set({ highestHeld: bpm, heartRateChecked: true }).where(where);
    }
    if (bpm != null && (best.bpm == null || bpm > best.bpm || (bpm === best.bpm && row.date > best.date!)))
      best = { bpm, date: row.date };
  }
  return best;
}
