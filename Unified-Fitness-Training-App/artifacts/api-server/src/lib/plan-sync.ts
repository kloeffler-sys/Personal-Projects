import { and, asc, eq, inArray } from "drizzle-orm";
import {
  planFollowsTable as follows, planFollowTemplatesTable as mapping, planSessionLinksTable as links,
  templateExercisesTable as exercises, trainingPlanPhasesTable as phases, trainingPlansTable as plans,
  trainingProfileTable as profiles, workoutTemplatesTable as templates, type TrainingPlan,
} from "@workspace/db";
import {
  addDays, compareSessions, personalCopyDates, startOfPlan, weeksBetween, type PlanSession, type Programming,
} from "@workspace/planning";
import type { Tx } from "./plan-links";
import { insertPlanPhases } from "./plan-phases";
import { conflictingPlan, lockPlanSlots, serverDay } from "./plan-lifecycle";

type Follow = typeof follows.$inferSelect;
export const readonlyPlanError = "Leave this shared plan before changing it.";

export function sharingName(name: string | null | undefined) {
  const trimmed = name?.trim();
  return trimmed && !trimmed.includes("@") ? trimmed : null;
}

// Used only after locking the owned plan row.
export async function isFollowed(tx: Tx, planId: number) {
  const [row] = await tx.select({ id: follows.id }).from(follows).where(eq(follows.copyPlanId, planId));
  return !!row;
}

// Only public programming fields cross the account boundary. In particular,
// neither a template ID nor an outcome can enter the copy via a JSON spread.
export function sharedSession(s: PlanSession): PlanSession {
  return {
    id: s.id, date: s.date, time: s.time, title: s.title, notes: s.notes, sport: s.sport,
    durationMinutes: s.durationMinutes, distanceMiles: s.distanceMiles, competition: s.competition,
    activityDetail: s.activityDetail, sportType: s.sportType, sportSession: s.sportSession,
    sportName: s.sportName, runType: s.runType, treadmill: s.treadmill, inclinePercent: s.inclinePercent,
  };
}

async function sourceDetails(tx: Tx, source: TrainingPlan) {
  const outline = await tx.select({
    phaseName: phases.phaseName, weekStart: phases.weekStart, weekEnd: phases.weekEnd, notes: phases.notes,
  }).from(phases).where(eq(phases.planId, source.id)).orderBy(asc(phases.weekStart));
  const [creator] = await tx.select({ name: profiles.displayName }).from(profiles).where(eq(profiles.userId, source.userId));
  return { source, outline, creatorName: sharingName(creator?.name) ?? "Plan creator" };
}

type Source = Awaited<ReturnType<typeof sourceDetails>>;

// A null mapping records a deletion. Never replace it, and never refresh a
// friend's previously copied exercises or their own working weights.
async function templateIds(tx: Tx, { source, creatorName }: Source, follow: Follow, incoming: PlanSession[]) {
  const ids = [...new Set(incoming.flatMap(s => s.sport === "strength" && s.templateId ? [s.templateId] : []))];
  const result = new Map<number, number | null>();
  if (!ids.length) return result;
  const known = await tx.select({ sourceId: mapping.sourceTemplateId, id: templates.id }).from(mapping)
    .leftJoin(templates, and(eq(mapping.templateId, templates.id), eq(templates.userId, follow.userId)))
    .where(and(eq(mapping.followId, follow.id), inArray(mapping.sourceTemplateId, ids)));
  for (const row of known) result.set(row.sourceId, row.id);
  const missing = ids.filter(id => !result.has(id));
  if (!missing.length) return result;

  // Template edits replace the exercise list in the same transaction as
  // updating its parent. Hold a share lock while taking this first snapshot.
  const owned = await tx.select({ id: templates.id, name: templates.name }).from(templates)
    .where(and(eq(templates.userId, source.userId), inArray(templates.id, missing))).orderBy(templates.id).for("share");
  const moves = await tx.select({
    templateId: exercises.templateId, exerciseName: exercises.exerciseName, orderIndex: exercises.orderIndex,
    defaultSets: exercises.defaultSets, defaultReps: exercises.defaultReps,
  }).from(exercises).where(inArray(exercises.templateId, owned.map(t => t.id))).orderBy(exercises.orderIndex, exercises.id);
  const names = await tx.select({ name: templates.name }).from(templates)
    .where(and(eq(templates.userId, follow.userId), inArray(templates.name, owned.map(t => t.name))));
  const used = new Set(names.map(t => t.name));
  for (const t of owned) {
    const name = used.has(t.name) ? t.name + " (" + creatorName + ")" : t.name;
    const [created] = await tx.insert(templates).values({ userId: follow.userId, name }).returning({ id: templates.id });
    used.add(name);
    const rows = moves.filter(ex => ex.templateId === t.id).map(ex => ({
      templateId: created.id, exerciseName: ex.exerciseName, orderIndex: ex.orderIndex,
      defaultSets: ex.defaultSets, defaultReps: ex.defaultReps,
    }));
    if (rows.length) await tx.insert(exercises).values(rows);
    result.set(t.id, created.id);
  }
  await tx.insert(mapping).values(missing.map(sourceTemplateId => ({
    followId: follow.id, sourceTemplateId, templateId: result.get(sourceTemplateId) ?? null,
  })));
  return result;
}

const copyWhere = (follow: Follow) => and(eq(plans.id, follow.copyPlanId), eq(plans.userId, follow.userId));
const revision = (copy: TrainingPlan) => new Date(Math.max(Date.now(), +copy.updatedAt + 1));

// The joining copy is empty and has no outcomes. All subsequent writes keep
// its resolved and historical sessions, even when the source moves their IDs.
async function applySource(tx: Tx, details: Source, copy: TrainingPlan, follow: Follow, today: string, resolved: Set<string>) {
  const { source, outline } = details;
  const prior = copy.programming;
  const next = source.programming;
  const from = today > follow.joinedOn ? today : follow.joinedOn;
  const kept = prior.sessions.filter(s => s.date < today || resolved.has(s.id.toLowerCase()));
  const protectedIds = new Set(kept.map(s => s.id.toLowerCase()));
  const incoming = next.sessions.filter(s => s.date >= from && !protectedIds.has(s.id.toLowerCase()));
  const ids = await templateIds(tx, details, follow, incoming);
  const sessions = kept.concat(incoming.map(s => {
    const session = sharedSession(s);
    const own = s.templateId && ids.get(s.templateId);
    if (own) session.templateId = own;
    return session;
  })).sort(compareSessions);
  const programming: Programming = { interval: next.interval, weeks: next.weeks, savedOn: next.savedOn, sessions };
  if (prior.restDays || next.restDays) {
    const occupied = new Set(sessions.map(s => s.date));
    const rest = [...(prior.restDays ?? []).filter(d => d < today), ...(next.restDays ?? []).filter(d => d >= from)];
    programming.restDays = rest.filter(d => !occupied.has(d)).sort();
  }
  await tx.update(plans).set({
    name: source.name, eventName: source.eventName, startDate: source.startDate, targetDate: source.targetDate,
    endedOn: source.endedOn,
    totalWeeks: source.totalWeeks, focusAreas: source.focusAreas, templateType: source.templateType,
    prebuiltKey: source.prebuiltKey, programming, updatedAt: revision(copy),
  }).where(copyWhere(follow));
  await tx.delete(phases).where(eq(phases.planId, copy.id));
  await insertPlanPhases(tx, copy.id, outline);
}

// The caller has locked the source and checked eligibility, capacity and consent.
export async function joinPlan(tx: Tx, source: TrainingPlan, userId: number, shareProgress: boolean, joinedOn: string) {
  const [copy] = await tx.insert(plans).values({ userId, name: source.name }).returning();
  const [follow] = await tx.insert(follows).values({
    sourcePlanId: source.id, copyPlanId: copy.id, userId, shareProgress, joinedOn,
  }).returning();
  await applySource(tx, await sourceDetails(tx, source), copy, follow, joinedOn, new Set());
  return copy.id;
}

// Lock order is source, then copies in ID order. Recheck membership after a
// wait: the athlete may have detached the copy and begun editing it.
async function lockCopies(tx: Tx, sourcePlanId: number) {
  const rows = await tx.select({ copy: plans }).from(plans)
    .innerJoin(follows, and(eq(plans.id, follows.copyPlanId), eq(plans.userId, follows.userId)))
    .where(eq(follows.sourcePlanId, sourcePlanId)).orderBy(plans.id).for("update", { of: plans });
  if (!rows.length) return [];
  const current = await tx.select().from(follows).where(eq(follows.sourcePlanId, sourcePlanId)).for("update");
  const byCopy = new Map(current.map(f => [f.copyPlanId, f]));
  return rows.flatMap(({ copy }) => {
    const follow = byCopy.get(copy.id);
    return follow?.userId === copy.userId ? [{ copy, follow }] : [];
  });
}

export async function lockPlanAndFollowers(tx: Tx, userId: number, sourceId?: number) {
  const copies = sourceId == null ? [] : await lockCopies(tx, sourceId);
  await lockPlanSlots(tx, [userId, ...copies.map(c => c.copy.userId)]);
  return copies;
}

export async function syncFollowers(tx: Tx, source: TrainingPlan, today: string, copies: Awaited<ReturnType<typeof lockCopies>>) {
  if (!copies.length) return;
  const details = await sourceDetails(tx, source);
  const rows = await tx.select({ planId: links.planId, sessionId: links.sessionId }).from(links)
    .where(inArray(links.planId, copies.map(c => c.copy.id)));
  for (const { copy, follow } of copies) {
    const resolved = new Set(rows.filter(r => r.planId === copy.id).map(r => r.sessionId));
    await applySource(tx, details, copy, follow, today, resolved);
  }
}

// Kept dates can lie outside the creator's revised outline. Extend the
// detached copy only, leaving all its workout IDs and link rows untouched.
async function makeEditable(tx: Tx, follow: Follow, copy: TrainingPlan) {
  const dates = personalCopyDates(copy);
  const extra = dates.totalWeeks - copy.totalWeeks;
  if (extra > 0) {
    const before = Math.min(extra, weeksBetween(dates.startDate, addDays(startOfPlan(copy), -1)));
    const rows = await tx.select({ id: phases.id, weekStart: phases.weekStart, weekEnd: phases.weekEnd })
      .from(phases).where(eq(phases.planId, copy.id)).orderBy(phases.weekStart);
    for (const [i, phase] of rows.entries()) {
      await tx.update(phases).set({
        weekStart: i === 0 ? 1 : phase.weekStart + before,
        weekEnd: i === rows.length - 1 ? dates.totalWeeks : phase.weekEnd + before,
      }).where(and(eq(phases.id, phase.id), eq(phases.planId, copy.id)));
    }
  }
  const conflict = await conflictingPlan(tx, copy.userId, { ...copy, ...dates });
  await tx.update(plans).set({
    ...dates, endedOn: copy.endedOn ?? (conflict ? serverDay() : null), updatedAt: revision(copy),
  }).where(copyWhere(follow));
  await tx.delete(follows).where(eq(follows.id, follow.id));
}

export async function detachFollow(tx: Tx, follow: Follow, keepCopy: boolean) {
  const [copy] = await tx.select().from(plans).where(copyWhere(follow)).for("update");
  if (!copy) return false;
  const [current] = await tx.select().from(follows).where(and(eq(follows.id, follow.id),
    eq(follows.userId, follow.userId), eq(follows.copyPlanId, copy.id), eq(follows.sourcePlanId, follow.sourcePlanId))).for("update");
  if (!current) return false;
  await lockPlanSlots(tx, [copy.userId]);
  if (keepCopy) await makeEditable(tx, current, copy);
  else await tx.delete(plans).where(copyWhere(current));
  return true;
}

export async function detachFollowers(tx: Tx, source: TrainingPlan) {
  for (const { copy, follow } of await lockPlanAndFollowers(tx, source.userId, source.id)) {
    await makeEditable(tx, follow, copy);
  }
}
