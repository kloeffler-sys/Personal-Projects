import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, eq, desc, asc, inArray, count } from "drizzle-orm";
import { loadOutcomes, withOutcomes } from "./plan-links";
import {
  db, trainingPlansTable, trainingPlanPhasesTable as phasesTable, planSessionLinksTable as links,
  planFollowsTable as follows, trainingProfileTable as profile, workoutTemplatesTable, type TrainingPlan,
} from "@workspace/db";
import { detachFollowers, isFollowed, lockPlanAndFollowers, readonlyPlanError, sharedSession, sharingName, syncFollowers } from "../lib/plan-sync";
import { athleteDay, conflictingPlan, lockPlanSlots, overlapError, serverDay } from "../lib/plan-lifecycle";
import { nextRevision } from "../lib/session-edit";
import type { Tx } from "../lib/plan-links";
import { insertPlanPhases } from "../lib/plan-phases";
import { isDeepStrictEqual } from "node:util";
import {
  addDays, compareSessions, dateSchema, dayDifference, endOfPlan, legacyFromTargets, outlineError, plannedEndOfPlan,
  planStatus, programmingSchema, startOfPlan, validDate,
  programmingWindow, targetsFromLegacy, volumeTargetsSchema, weeksBetween, workoutTemplateUnavailable, type VolumeTarget,
} from "@workspace/planning";
import { z } from "zod";

const router: IRouter = Router();

// ─── Validation ───────────────────────────────────────────────────────────────

const phaseSchema = z.object({
  phaseName: z.string().trim().min(1).max(100),
  weekStart: z.number().int().min(1),
  weekEnd: z.number().int().min(1),
  volumeTargets: volumeTargetsSchema.optional(),
  weeklyMileageTarget: z.number().min(0).max(99999.9).nullable().optional(),
  weeklyStrengthSessions: z.number().int().min(0).max(100).nullable().optional(),
  notes: z.string().nullable().optional(),
});

// A modern client may echo rounded compatibility fields from the previous
// response. Ignore those, including when an explicit empty array clears targets.
function preferVolumeTargets(input: unknown) {
  if (input && typeof input === "object" && "volumeTargets" in input) {
    return { ...input, weeklyMileageTarget: undefined, weeklyStrengthSessions: undefined };
  }
  return input;
}

const upsertPlanSchema = z.object({
  name: z.string().trim().min(1, "Plan name is required"),
  eventName: z.string().nullable().optional(),
  targetDate: dateSchema.nullable().optional(),
  startDate: dateSchema.nullable().optional(),
  forGroup: z.boolean().optional(),
  totalWeeks: z.number().int().min(1).default(12),
  focusAreas: z.array(z.string()).default([]),
  templateType: z.enum(["custom", "prebuilt"]).default("custom"),
  prebuiltKey: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  phases: z.array(z.preprocess(preferVolumeTargets, phaseSchema)).optional(),
  programming: programmingSchema.optional(),
  updatedAt: z.string().optional(),
  protectOutcomes: z.boolean().optional(),
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

const phaseColumns = {
  id: phasesTable.id, planId: phasesTable.planId, phaseName: phasesTable.phaseName,
  weekStart: phasesTable.weekStart, weekEnd: phasesTable.weekEnd, notes: phasesTable.notes,
  volumeTargets: phasesTable.volumeTargets, weeklyMileageTarget: phasesTable.weeklyMileageTarget,
  weeklyStrengthSessions: phasesTable.weeklyStrengthSessions,
};
type StoredPhase = Pick<typeof phasesTable.$inferSelect, keyof typeof phaseColumns>;

function readTargets(phase: StoredPhase) {
  // A schema push on an existing database adds the column with an empty
  // default. Preserve old targets even before its SQL backfill has run.
  return phase.volumeTargets.length ? phase.volumeTargets : targetsFromLegacy({
    weeklyMileageTarget: phase.weeklyMileageTarget == null ? null : Number(phase.weeklyMileageTarget),
    weeklyStrengthSessions: phase.weeklyStrengthSessions,
  });
}

function volumeColumns(volumeTargets: VolumeTarget[]) {
  const { weeklyMileageTarget, weeklyStrengthSessions } = legacyFromTargets(volumeTargets);
  return {
    volumeTargets,
    weeklyMileageTarget: weeklyMileageTarget == null ? null : String(weeklyMileageTarget),
    weeklyStrengthSessions,
  };
}

function serializePhase(p: StoredPhase) {
  const volumeTargets = readTargets(p);
  return {
    id: p.id,
    planId: p.planId,
    phaseName: p.phaseName,
    weekStart: p.weekStart,
    weekEnd: p.weekEnd,
    volumeTargets,
    ...legacyFromTargets(volumeTargets),
    notes: p.notes,
  };
}

const endedPlan = { status: 409, error: "Reopen this plan before changing it." };
const stalePlan = { status: 409, error: "This plan has changed. Reopen it before making edits." };
const slotChange = z.object({ forGroup: z.boolean(), updatedAt: z.string().optional() }).strict();

function ownedPlan(userId: number, planId: number) {
  return and(eq(trainingPlansTable.userId, userId), eq(trainingPlansTable.id, planId));
}

async function lockForEdit(tx: Tx, userId: number, id: number, followedError = readonlyPlanError) {
  const [plan] = await tx.select().from(trainingPlansTable).where(ownedPlan(userId, id)).for("update");
  if (!plan) return { status: 404, error: "Plan not found." };
  if (await isFollowed(tx, id)) return { status: 409, error: followedError };
  return { plan };
}
type PlanRevision = Pick<typeof trainingPlansTable.$inferSelect, "updatedAt" | "programming">;

// Older schedules used the plan revision as their best available save date.
// Preserve that date before a quick note or phase edit changes the revision.
function savedSchedule(plan: PlanRevision) {
  return { ...plan.programming, savedOn: plan.programming.savedOn ?? serverDay(plan.updatedAt) };
}

function quickRevision(plan: PlanRevision) {
  return {
    programming: plan.programming.savedOn ? undefined : savedSchedule(plan),
    updatedAt: nextRevision(plan.updatedAt),
  };
}

// Read plan metadata in batches, including for the Plans page and calendar.
async function fullPlans(userId: number, id?: number) {
  const plans = await db.select().from(trainingPlansTable)
    .where(id == null ? eq(trainingPlansTable.userId, userId) : ownedPlan(userId, id))
    .orderBy(desc(trainingPlansTable.createdAt));
  if (!plans.length) return [];
  const ids = plans.map(p => p.id);
  const [phases, outcomes, following, counts] = await Promise.all([
    db.select(phaseColumns).from(phasesTable).where(inArray(phasesTable.planId, ids))
      .orderBy(asc(phasesTable.weekStart)),
    loadOutcomes(userId, plans.filter(p => p.programming.sessions.length).map(p => p.id)),
    db.select({ id: follows.copyPlanId, shareProgress: follows.shareProgress, name: profile.displayName }).from(follows)
      .innerJoin(trainingPlansTable, eq(follows.sourcePlanId, trainingPlansTable.id))
      .leftJoin(profile, eq(profile.userId, trainingPlansTable.userId))
      .where(and(eq(follows.userId, userId), inArray(follows.copyPlanId, ids))),
    db.select({ id: follows.sourcePlanId, count: count() }).from(follows)
      .where(inArray(follows.sourcePlanId, ids)).groupBy(follows.sourcePlanId),
  ]);
  const creators = new Map(following.map(row => [row.id, {
    creatorName: sharingName(row.name) ?? "Plan creator", shareProgress: row.shareProgress,
  }]));
  const followers = new Map(counts.map(row => [row.id, row.count]));
  const outlines = new Map<number, StoredPhase[]>();
  for (const phase of phases) {
    const outline = outlines.get(phase.planId) ?? [];
    outline.push(phase);
    outlines.set(phase.planId, outline);
  }
  return plans.map(plan => {
    const today = serverDay();
    const currentWeek = today > endOfPlan(plan)
      ? plan.totalWeeks + 1 : weeksBetween(startOfPlan(plan), today);
    const daysRemaining = plan.targetDate
      ? Math.max(0, (Date.parse(endOfPlan(plan)) - Date.parse(today)) / 86400000)
      : null;

    return {
      id: plan.id,
      name: plan.name,
      eventName: plan.eventName,
      targetDate: plan.targetDate,
      startDate: plan.startDate,
      // For legacy plans the creation day is server-local. A browser in a
      // different time zone must use the same day for repeats and overlaps.
      ...(!plan.startDate && { inferredStartDate: startOfPlan(plan) }),
      endedOn: plan.endedOn,
      forGroup: plan.forGroup,
      totalWeeks: plan.totalWeeks,
      focusAreas: (plan.focusAreas as string[]) ?? [],
      templateType: plan.templateType,
      prebuiltKey: plan.prebuiltKey,
      notes: plan.notes,
      createdAt: plan.createdAt.toISOString(),
      updatedAt: plan.updatedAt.toISOString(),
      currentWeek,
      programming: withOutcomes(plan.id, plan.programming, outcomes),
      daysRemaining,
      phases: (outlines.get(plan.id) ?? []).map(serializePhase),
      following: creators.get(plan.id) ?? null,
      followerCount: followers.get(plan.id) ?? 0,
    };
  });
}

async function getFullPlan(userId: number, planId: number) {
  return (await fullPlans(userId, planId))[0] ?? null;
}

// ─── Phase generator ──────────────────────────────────────────────────────────

function generatePhases(
  totalWeeks: number,
  focusAreas: string[],
): z.infer<typeof phaseSchema>[] {
  const hasEndurance = focusAreas.includes("Endurance");
  const hasStrength = focusAreas.includes("Strength") || focusAreas.includes("Hypertrophy");

  // Split weeks into Base / Build / Peak / Taper proportions
  const taper = totalWeeks >= 8 ? Math.max(1, Math.round(totalWeeks * 0.1)) : 1;
  const peak = totalWeeks >= 6 ? Math.max(1, Math.round(totalWeeks * 0.15)) : 1;
  const build = Math.min(totalWeeks - taper - peak - 1, Math.max(1, Math.round(totalWeeks * 0.4)));
  const base = totalWeeks - taper - peak - build;

  const phases = totalWeeks < 4
    ? ["Base", "Build", "Taper"].slice(0, totalWeeks).map(name => ({ name, weeks: 1 }))
    : [
    { name: "Base", weeks: Math.max(1, base) },
    { name: "Build", weeks: Math.max(1, build) },
    { name: "Peak", weeks: Math.max(1, peak) },
    { name: "Taper", weeks: Math.max(1, taper) },
  ];

  // Mileage multipliers per phase for an endurance focus
  const mileageMultipliers: Record<string, number> = {
    Base: 0.6,
    Build: 0.85,
    Peak: 1.0,
    Taper: 0.5,
  };

  // Target weekly mileage baseline from focus
  const baseMileage = hasEndurance ? 35 : 15;

  let week = 1;
  return phases.map(({ name, weeks }) => {
    const weekStart = week;
    const weekEnd = week + weeks - 1;
    week += weeks;

    return {
      phaseName: name,
      weekStart,
      weekEnd,
      volumeTargets: targetsFromLegacy({
        weeklyMileageTarget: hasEndurance ? Math.round(baseMileage * mileageMultipliers[name]!) : null,
        weeklyStrengthSessions: hasStrength ? name === "Taper" ? 1 : name === "Base" ? 3 : 2 : null,
      }),
      notes: getPhaseNotes(name, focusAreas),
    };
  });
}

function getPhaseNotes(phase: string, focusAreas: string[]): string {
  const notes: Record<string, string> = {
    Base: `Build aerobic foundation. ${focusAreas.includes("Endurance") ? "Mostly easy aerobic miles." : ""} ${focusAreas.includes("Strength") || focusAreas.includes("Hypertrophy") ? "Establish lift baselines with moderate weights." : ""} Keep intensity low.`,
    Build: `Progressive overload phase. ${focusAreas.includes("Endurance") ? "Add tempo runs and longer long runs." : ""} ${focusAreas.includes("Speed") || focusAreas.includes("Power") ? "Introduce track/speed sessions." : ""} ${focusAreas.includes("Strength") || focusAreas.includes("Hypertrophy") ? "Increase training weights weekly." : ""}`.trim(),
    Peak: `Highest training load. ${focusAreas.includes("Endurance") ? "Longest runs of the cycle." : ""} ${focusAreas.includes("Strength") || focusAreas.includes("Hypertrophy") ? "Heavy compound lifts at max intensity." : ""} Stay sharp but manage fatigue.`,
    Taper: `Reduce volume, maintain intensity. Rest up for the event. Keep legs fresh. Trust the training.`,
  };
  return notes[phase] ?? "";
}

// ─── Pre-built templates ───────────────────────────────────────────────────────

const PREBUILT_TEMPLATES: Record<string, { name: string; totalWeeks: number; focusAreas: string[] }> = {
  "basic-5k": { name: "Basic 5K Plan", totalWeeks: 8, focusAreas: ["Endurance", "Speed"] },
  "half-marathon-build": { name: "Half Marathon Build", totalWeeks: 12, focusAreas: ["Endurance"] },
  "marathon-build": { name: "Marathon Build", totalWeeks: 18, focusAreas: ["Endurance"] },
  "ultra-base": { name: "Ultra Base Builder", totalWeeks: 16, focusAreas: ["Endurance"] },
  "strength-program": { name: "Strength Program", totalWeeks: 12, focusAreas: ["Strength", "Hypertrophy"] },
  "powerlifting-cycle": { name: "Powerlifting Cycle", totalWeeks: 10, focusAreas: ["Strength", "Power"] },
  "hybrid-athlete": { name: "Hybrid Athlete", totalWeeks: 16, focusAreas: ["Endurance", "Strength", "Speed"] },
};

// GET /plans/prebuilt-templates — list available pre-built keys
router.get("/plans/prebuilt-templates", (_req, res): void => {
  res.json(
    Object.entries(PREBUILT_TEMPLATES).map(([key, t]) => ({
      key,
      name: t.name,
      totalWeeks: t.totalWeeks,
      focusAreas: t.focusAreas,
    })),
  );
});

// ─── CRUD ─────────────────────────────────────────────────────────────────────

// GET /plans
router.get("/plans", async (req, res): Promise<void> => {
  res.json(await fullPlans(req.userId));
});

// The schedule and its complete outline are saved together. Never let a
// shorter programming interval erase previously scheduled or past sessions.
async function savePlan(userId: number, body: unknown, id?: number) {
  return db.transaction(async tx => {
    const locked = id === undefined ? undefined : await lockForEdit(tx, userId, id);
    if (locked?.error) return locked;
    const existing = locked?.plan;
    if (existing?.endedOn) return endedPlan;
    // Resolving old overlaps can change only the creator's slot. A partial
    // PUT must not run the outline generator or reset optional plan metadata.
    const change = existing && slotChange.safeParse(body);
    if (existing && change?.success) {
      const { forGroup, updatedAt } = change.data;
      if (updatedAt !== undefined && updatedAt !== existing.updatedAt.toISOString()) return stalePlan;
      await lockPlanSlots(tx, [userId]);
      const conflict = await conflictingPlan(tx, userId, { ...existing, forGroup }, existing);
      if (conflict) return overlapError(conflict);
      await tx.update(trainingPlansTable).set({ forGroup, ...quickRevision(existing) })
        .where(ownedPlan(userId, existing.id));
      return { id: existing.id, status: 200 };
    }
    const parsed = upsertPlanSchema.safeParse(body);
    if (!parsed.success) return { error: parsed.error.issues[0]!.message, status: 400 };
    const { phases, programming, updatedAt, protectOutcomes, ...values } = parsed.data;
    const { startDate, targetDate, templateType, prebuiltKey } = values;
    // A detached copy may be longer after accommodating protected sessions.
    const limit = Math.max(104, existing?.totalWeeks ?? 0);
    if (values.totalWeeks > limit) return { error: "Use at most " + limit + " weeks.", status: 400 };
    if (startDate && targetDate) {
      values.totalWeeks = weeksBetween(startDate, targetDate);
      if (!values.totalWeeks || values.totalWeeks > limit) {
        return { error: "Use a target on or after the start, within " + limit + " weeks.", status: 400 };
      }
    }
    if (templateType === "prebuilt" && prebuiltKey && !values.focusAreas.length) {
      values.focusAreas = PREBUILT_TEMPLATES[prebuiltKey]?.focusAreas ?? [];
    }
    if (phases) {
      const error = outlineError(phases, values.totalWeeks);
      if (error) return { error, status: 400 };
    } else if (templateType === "custom" && programming) {
      return { error: "Include your plan outline.", status: 400 };
    }
    if (existing && updatedAt !== undefined && updatedAt !== existing.updatedAt.toISOString()) return stalePlan;
    const now = existing ? nextRevision(existing.updatedAt) : new Date();
    const candidate = { ...values, forGroup: values.forGroup ?? existing?.forGroup ?? false,
      createdAt: existing?.createdAt ?? now };
    const schedule = programming ? { ...programming, savedOn: serverDay(now) } : existing && savedSchedule(existing);
    let removeLinks: ReturnType<typeof and>;
    const previousRest = existing?.programming.restDays;
    if (schedule && (schedule.sessions.length || existing?.programming.sessions.length || schedule.restDays?.length || previousRest?.length)) {
      if (!startDate) return { error: "Choose a start date to schedule sessions.", status: 400 };
      const end = plannedEndOfPlan(candidate);
      const window = programmingWindow(startDate, end, serverDay(now), schedule);
      if (previousRest || schedule.restDays) {
        // Old clients omit the field. Retain their saved dates, except when
        // shortening the plan itself or scheduling a workout on a marked date.
        const inPlan = (date: string) => date >= startDate && date <= end;
        const old = new Set(previousRest?.filter(inPlan));
        const requested = programming?.restDays ?? [...old];
        if (requested.some(date => !inPlan(date))) {
          return { error: "Keep all rest days within the plan dates.", status: 400 };
        }
        const occupied = new Set(schedule.sessions.map(s => s.date));
        const next = new Set(requested.filter(date => !occupied.has(date)));
        if ([...old, ...next].some(date => !window.contains(date) && old.has(date) !== next.has(date))) {
          return { error: "Only rest days in the selected programming window can change.", status: 400 };
        }
        schedule.restDays = [...next].sort();
      }
      const before = new Map(existing?.programming.sessions.map(s => [s.id.toLowerCase(), s]));
      // Once attached, a template can be deleted without blocking saves or copies within this plan.
      const attached = new Set(existing?.programming.sessions.map(s => s.templateId));
      const newTemplateIds = new Set<number>();
      const changedSports: string[] = [];
      for (const session of schedule.sessions) {
        const previous = before.get(session.id.toLowerCase());
        if (session.date < startDate || session.date > end) {
          return { error: "Keep all sessions within the plan dates.", status: 400 };
        }
        if ((!window.contains(session.date) || (previous && !window.contains(previous.date)))
            && !isDeepStrictEqual(previous, session)) {
          return { error: "Only sessions in the selected programming window can change.", status: 400 };
        }
        if (previous && previous.sport !== session.sport) changedSports.push(session.id);
        if (session.templateId !== undefined && !attached.has(session.templateId)) newTemplateIds.add(session.templateId);
        before.delete(session.id.toLowerCase());
      }
      if ([...before.values()].some(s => !window.contains(s.date))) {
        return { error: "Keep previously saved sessions outside this window.", status: 400 };
      }
      if (newTemplateIds.size) {
        const owned = await tx.select({ id: workoutTemplatesTable.id }).from(workoutTemplatesTable).where(and(
          eq(workoutTemplatesTable.userId, userId), inArray(workoutTemplatesTable.id, [...newTemplateIds]),
        )).for("key share");
        if (owned.length !== newTemplateIds.size) return { error: workoutTemplateUnavailable, status: 400 };
      }
      if (existing && changedSports.length) {
        const [linked] = await tx.select({ id: links.id }).from(links).where(and(
          eq(links.planId, existing.id), inArray(links.sessionId, changedSports), eq(links.status, "completed"),
        )).limit(1);
        if (linked) return { error: "Unlink the workout before changing its sport.", status: 409 };
      }
      if (existing && before.size) {
        const removed = and(eq(links.planId, existing.id), inArray(links.sessionId, [...before.keys()]));
        // Linking and skipping lock this same plan row but do not change its revision.
        // Check again here in case a session was resolved while the builder was open.
        if (protectOutcomes) {
          const [resolved] = await tx.select({ id: links.id }).from(links).where(removed).limit(1);
          if (resolved) return { error: "A session was completed or skipped. Keep its saved details before saving.", status: 409 };
        } else {
          removeLinks = removed;
        }
      }
      schedule.sessions.sort(compareSessions);
    }
    const copies = await lockPlanAndFollowers(tx, userId, existing?.id);
    const conflict = await conflictingPlan(tx, userId, candidate, existing);
    if (conflict) return overlapError(conflict);
    if (removeLinks) await tx.delete(links).where(removeLinks);
    const row = { ...values, forGroup: candidate.forGroup, eventName: values.eventName ?? null, notes: values.notes ?? null,
      startDate: startDate ?? null, targetDate: targetDate ?? null, prebuiltKey: prebuiltKey ?? null,
      programming: schedule, updatedAt: now };
    const [saved] = existing
      ? await tx.update(trainingPlansTable).set(row).where(ownedPlan(userId, existing.id)).returning()
      : await tx.insert(trainingPlansTable).values({ ...row, userId, createdAt: candidate.createdAt }).returning();
    if (phases || !existing) {
      if (existing) await tx.delete(phasesTable).where(eq(phasesTable.planId, existing.id));
      const outline = phases ?? generatePhases(values.totalWeeks, values.focusAreas);
      await insertPlanPhases(tx, saved!.id, outline.map(p => ({
        ...p, ...volumeColumns(p.volumeTargets ?? targetsFromLegacy(p)),
      })));
    }
    if (existing) await syncFollowers(tx, saved!, serverDay(now), copies);
    return { id: saved!.id, status: existing ? 200 : 201 };
  });
}

router.post("/plans", async (req, res) => {
  const result = await savePlan(req.userId, req.body);
  res.status(result.status).json("error" in result ? { error: result.error } : await getFullPlan(req.userId, result.id));
});

// GET /plans/:id
router.get("/plans/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const plan = await getFullPlan(req.userId, id);
  if (!plan) { res.status(404).json({ error: "Plan not found" }); return; }
  res.json(plan);
});

router.put("/plans/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) { res.status(400).json({ error: "Invalid id" }); return; }
  const result = await savePlan(req.userId, req.body, id);
  res.status(result.status).json("error" in result ? { error: result.error } : await getFullPlan(req.userId, result.id));
});

// Shift the schedule as written, including dates beyond an early finish or
// the current editing window. Only a move keeps the existing session IDs.
function shiftSchedule(plan: TrainingPlan, startDate: string) {
  const offset = dayDifference(startOfPlan(plan), startDate);
  const shift = (date: string) => addDays(date, offset);
  return {
    lastDay: shift(plannedEndOfPlan(plan)),
    sessions: plan.programming.sessions.map(session => ({ ...session, date: shift(session.date) })),
    restDays: plan.programming.restDays?.map(shift),
  };
}

const repeatBody = z.object({
  name: upsertPlanSchema.shape.name,
  eventName: upsertPlanSchema.shape.eventName,
  startDate: dateSchema,
  targetDate: dateSchema.nullable(),
  forGroup: z.boolean(),
  copyNotes: z.boolean(),
  today: dateSchema,
});

router.post("/plans/:id/repeat", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) return res.status(400).json({ error: "Invalid id" });
  const userId = req.userId;
  const result = await db.transaction(async tx => {
    const locked = await lockForEdit(tx, userId, id, "Leave this shared plan and keep a copy before repeating it.");
    if (!locked.plan) return locked;
    const { plan } = locked;
    const parsed = repeatBody.safeParse(req.body);
    if (!parsed.success) return { status: 400, error: parsed.error.issues[0]!.message };
    const { name, eventName, startDate, targetDate, forGroup, copyNotes } = parsed.data;
    const today = athleteDay(parsed.data.today);
    if (!today) return { status: 400, error: "Check today's date and try again." };
    if (startDate < today) return { status: 400, error: "Choose a start date of today or later." };
    const shifted = shiftSchedule(plan, startDate);
    if (!validDate(shifted.lastDay)) return { status: 400, error: "Choose an earlier start date." };
    if ((plan.targetDate || targetDate) && targetDate !== shifted.lastDay) {
      return { status: 400, error: "Use the last day of the repeated plan as its target date." };
    }

    // This is a new plan. Even the source can conflict in the chosen slot.
    const candidate = { startDate, targetDate, forGroup, totalWeeks: plan.totalWeeks };
    await lockPlanSlots(tx, [userId]);
    const conflict = await conflictingPlan(tx, userId, candidate);
    if (conflict) return overlapError(conflict);

    const ids = new Set(shifted.sessions.flatMap(s => s.sport === "strength" && s.templateId ? [s.templateId] : []));
    const templates = ids.size ? await tx.select({ id: workoutTemplatesTable.id }).from(workoutTemplatesTable)
      .where(and(eq(workoutTemplatesTable.userId, userId), inArray(workoutTemplatesTable.id, [...ids])))
      .orderBy(workoutTemplatesTable.id).for("key share") : [];
    const owned = new Set(templates.map(t => t.id));
    const sessions = shifted.sessions.map(session => {
      const copy = sharedSession(session);
      copy.id = randomUUID();
      if (session.sport === "strength" && session.templateId && owned.has(session.templateId)) {
        copy.templateId = session.templateId;
      }
      return copy;
    });
    const [saved] = await tx.insert(trainingPlansTable).values({
      userId, ...candidate, name, eventName: eventName ?? null, notes: copyNotes ? plan.notes : null,
      focusAreas: plan.focusAreas, templateType: plan.templateType, prebuiltKey: plan.prebuiltKey,
      programming: {
        interval: plan.programming.interval, weeks: plan.programming.weeks, savedOn: today,
        sessions, restDays: shifted.restDays,
      },
    }).returning({ id: trainingPlansTable.id });
    const phases = await tx.select(phaseColumns).from(phasesTable).where(eq(phasesTable.planId, id))
      .orderBy(asc(phasesTable.weekStart));
    await insertPlanPhases(tx, saved.id, phases.map(p => ({ ...p, ...volumeColumns(readTargets(p)) })));
    return { status: 201, id: saved.id };
  });
  return res.status(result.status).json("error" in result ? { error: result.error } : await getFullPlan(userId, result.id));
});

const moveBody = z.object({ startDate: dateSchema, updatedAt: z.string() });

for (const action of ["end", "reopen", "move"] as const) {
  router.post("/plans/:id/" + action, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) return res.status(400).json({ error: "Invalid id" });
    const failure = await db.transaction(async tx => {
      const locked = await lockForEdit(tx, req.userId, id);
      if (!locked.plan) return locked;
      const { plan } = locked;
      const today = athleteDay(req.body?.today);
      if (!today) return { status: 400, error: "Check today's date and try again." };
      const changes: Partial<Pick<TrainingPlan, "startDate" | "targetDate" | "endedOn" | "programming">> = {};
      if (action === "end") {
        if (plan.endedOn) return null;
        if (planStatus(plan, today) !== "active") return { status: 409, error: "Only an active plan can be ended." };
        changes.endedOn = today;
      } else if (action === "reopen") {
        if (!plan.endedOn || plannedEndOfPlan(plan) < today) {
          return { status: 409, error: "Only a plan ended early with time left can be reopened." };
        }
        changes.endedOn = null;
      } else {
        if (plan.endedOn) return endedPlan;
        const move = moveBody.safeParse(req.body);
        if (!move.success || move.data.startDate < today) {
          return { status: 400, error: "Choose a start date of today or later and include the current plan revision." };
        }
        if (move.data.updatedAt !== plan.updatedAt.toISOString()) return stalePlan;
        if (planStatus(plan, today) !== "upcoming") return { status: 409, error: "Only an upcoming plan can move." };
        const [resolved] = await tx.select({ id: links.id }).from(links).where(eq(links.planId, id)).limit(1);
        if (resolved) return { status: 409, error: "A plan with completed or skipped sessions cannot move." };
        const shifted = shiftSchedule(plan, move.data.startDate);
        if (!validDate(shifted.lastDay)) return { status: 400, error: "Choose an earlier start date." };
        changes.startDate = move.data.startDate;
        changes.targetDate = plan.targetDate && shifted.lastDay;
        changes.programming = { ...savedSchedule(plan), sessions: shifted.sessions, restDays: shifted.restDays };
      }
      const copies = await lockPlanAndFollowers(tx, req.userId, id);
      if (action !== "end") {
        const conflict = await conflictingPlan(tx, req.userId, { ...plan, ...changes }, plan);
        if (conflict) return overlapError(conflict);
      }
      const [saved] = await tx.update(trainingPlansTable).set({ ...quickRevision(plan), ...changes })
        .where(ownedPlan(req.userId, id)).returning();
      await syncFollowers(tx, saved!, today, copies);
      return null;
    });
    if (failure) return res.status(failure.status).json({ error: failure.error });
    return res.json(await getFullPlan(req.userId, id));
  });
}

// PATCH /plans/:id/notes — quick notes update
router.patch("/plans/:id/notes", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const failure = await db.transaction(async tx => {
    const locked = await lockForEdit(tx, req.userId, id);
    if (!locked.plan) return locked;
    const parsed = phaseSchema.pick({ notes: true }).safeParse(req.body);
    if (!parsed.success || parsed.data.notes === undefined) return { status: 400, error: "Invalid notes" };
    await tx.update(trainingPlansTable).set({ notes: parsed.data.notes, ...quickRevision(locked.plan) })
      .where(ownedPlan(req.userId, id));
    return null;
  });
  if (failure) { res.status(failure.status).json({ error: failure.error }); return; }
  res.json({ ok: true });
});

const phasePatch = phaseSchema.pick({
  notes: true, volumeTargets: true, weeklyMileageTarget: true, weeklyStrengthSessions: true,
});

function patchedTargets(phase: StoredPhase, patch: z.infer<typeof phasePatch>) {
  if (patch.volumeTargets !== undefined) return patch.volumeTargets;
  // A legacy PATCH can change or clear only the metrics it understands. A
  // null mileage field, for example, must not erase a running time target.
  const bySport = new Map(readTargets(phase).map(target => [target.sport, target]));
  if (patch.weeklyMileageTarget === null && bySport.get("run")?.metric === "miles") bySport.delete("run");
  if (patch.weeklyStrengthSessions === null && bySport.get("strength")?.metric === "sessions") bySport.delete("strength");
  for (const target of targetsFromLegacy(patch)) bySport.set(target.sport, target);
  return [...bySport.values()];
}

// PATCH /plans/:id/phases/:phaseId — update single phase notes and weekly targets
router.patch("/plans/:id/phases/:phaseId", async (req, res): Promise<void> => {
  const planId = Number(req.params.id);
  const phaseId = Number(req.params.phaseId);
  if (![planId, phaseId].every(n => Number.isSafeInteger(n) && n > 0)) {
    res.status(400).json({ error: "Invalid plan or phase" });
    return;
  }
  const failure = await db.transaction(async tx => {
    // Lock in the same order as a full plan edit, and update its revision so
    // a stale editor cannot overwrite changes made in the quick editor.
    const locked = await lockForEdit(tx, req.userId, planId);
    if (!locked.plan) return locked;
    const { plan } = locked;
    if (plan.endedOn) return endedPlan;
    const parsed = phasePatch.safeParse(preferVolumeTargets(req.body));
    if (!parsed.success || !Object.keys(parsed.data).length) return { status: 400, error: "Check your phase targets." };
    const patch = parsed.data;
    const match = and(eq(phasesTable.id, phaseId), eq(phasesTable.planId, plan.id));
    const [phase] = await tx.select(phaseColumns).from(phasesTable).where(match).for("update");
    if (!phase) return { status: 404, error: "Phase not found" };
    const copies = await lockPlanAndFollowers(tx, req.userId, plan.id);
    await tx.update(phasesTable).set({
      ...volumeColumns(patchedTargets(phase, patch)),
      notes: patch.notes,
    }).where(match);
    const [saved] = await tx.update(trainingPlansTable).set(quickRevision(plan))
      .where(ownedPlan(req.userId, plan.id)).returning();
    await syncFollowers(tx, saved!, serverDay(), copies);
    return null;
  });
  if (failure) { res.status(failure.status).json({ error: failure.error }); return; }
  res.json({ ok: true });
});

// DELETE /plans/:id
router.delete("/plans/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const failure = await db.transaction(async tx => {
    const locked = await lockForEdit(tx, req.userId, id);
    if (!locked.plan) return locked;
    await detachFollowers(tx, locked.plan);
    await tx.delete(trainingPlansTable).where(ownedPlan(req.userId, id));
    return null;
  });
  if (failure) { res.status(failure.status).json({ error: failure.error }); return; }
  res.sendStatus(204);
});

export default router;
