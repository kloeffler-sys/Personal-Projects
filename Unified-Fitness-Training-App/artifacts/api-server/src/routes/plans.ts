import { Router, type IRouter } from "express";
import { eq, desc, asc } from "drizzle-orm";
import { db, trainingPlansTable, trainingPlanPhasesTable } from "@workspace/db";
import { z } from "zod";

const router: IRouter = Router();

// ─── Validation ───────────────────────────────────────────────────────────────

const phaseSchema = z.object({
  phaseName: z.string().min(1),
  weekStart: z.number().int().min(1),
  weekEnd: z.number().int().min(1),
  weeklyMileageTarget: z.number().min(0).nullable().optional(),
  weeklyStrengthSessions: z.number().int().min(0).nullable().optional(),
  weeklySpeedSessions: z.number().int().min(0).nullable().optional(),
  notes: z.string().nullable().optional(),
});

const upsertPlanSchema = z.object({
  name: z.string().min(1, "Plan name is required"),
  eventName: z.string().nullable().optional(),
  targetDate: z.string().nullable().optional(),
  startDate: z.string().nullable().optional(),
  totalWeeks: z.number().int().min(1).max(104).default(12),
  focusAreas: z.array(z.string()).default([]),
  templateType: z.enum(["custom", "prebuilt"]).default("custom"),
  prebuiltKey: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  phases: z.array(phaseSchema).optional(),
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

function serializePhase(p: typeof trainingPlanPhasesTable.$inferSelect) {
  return {
    id: p.id,
    planId: p.planId,
    phaseName: p.phaseName,
    weekStart: p.weekStart,
    weekEnd: p.weekEnd,
    weeklyMileageTarget: p.weeklyMileageTarget != null ? parseFloat(String(p.weeklyMileageTarget)) : null,
    weeklyStrengthSessions: p.weeklyStrengthSessions,
    weeklySpeedSessions: p.weeklySpeedSessions,
    notes: p.notes,
  };
}

async function getFullPlan(planId: number) {
  const [plan] = await db.select().from(trainingPlansTable).where(eq(trainingPlansTable.id, planId));
  if (!plan) return null;
  const phases = await db
    .select()
    .from(trainingPlanPhasesTable)
    .where(eq(trainingPlanPhasesTable.planId, planId))
    .orderBy(asc(trainingPlanPhasesTable.weekStart));

  // Calculate progress info
  const today = new Date().toISOString().split("T")[0]!;
  const startDate = plan.startDate ?? plan.createdAt.toISOString().split("T")[0]!;
  const daysSinceStart = Math.floor((new Date(today).getTime() - new Date(startDate).getTime()) / 86400000);
  const currentWeek = Math.max(1, Math.ceil((daysSinceStart + 1) / 7));
  const daysRemaining = plan.targetDate
    ? Math.max(0, Math.floor((new Date(plan.targetDate).getTime() - new Date(today).getTime()) / 86400000))
    : null;

  return {
    id: plan.id,
    name: plan.name,
    eventName: plan.eventName,
    targetDate: plan.targetDate,
    startDate: plan.startDate,
    totalWeeks: plan.totalWeeks,
    focusAreas: (plan.focusAreas as string[]) ?? [],
    templateType: plan.templateType,
    prebuiltKey: plan.prebuiltKey,
    notes: plan.notes,
    createdAt: plan.createdAt.toISOString(),
    updatedAt: plan.updatedAt.toISOString(),
    currentWeek: Math.min(currentWeek, plan.totalWeeks),
    daysRemaining,
    phases: phases.map(serializePhase),
  };
}

async function insertPhases(planId: number, phases: z.infer<typeof phaseSchema>[]) {
  if (!phases.length) return;
  await db.insert(trainingPlanPhasesTable).values(
    phases.map((p) => ({
      planId,
      phaseName: p.phaseName,
      weekStart: p.weekStart,
      weekEnd: p.weekEnd,
      weeklyMileageTarget: p.weeklyMileageTarget != null ? String(p.weeklyMileageTarget) : null,
      weeklyStrengthSessions: p.weeklyStrengthSessions ?? null,
      weeklySpeedSessions: p.weeklySpeedSessions ?? null,
      notes: p.notes ?? null,
    })),
  );
}

// ─── Phase generator ──────────────────────────────────────────────────────────

function generatePhases(
  totalWeeks: number,
  focusAreas: string[],
): z.infer<typeof phaseSchema>[] {
  const hasEndurance = focusAreas.includes("Endurance");
  const hasStrength = focusAreas.includes("Strength") || focusAreas.includes("Hypertrophy");
  const hasSpeed = focusAreas.includes("Speed") || focusAreas.includes("Power");

  // Split weeks into Base / Build / Peak / Taper proportions
  const taper = totalWeeks >= 8 ? Math.max(1, Math.round(totalWeeks * 0.1)) : 1;
  const peak = totalWeeks >= 6 ? Math.max(1, Math.round(totalWeeks * 0.15)) : 1;
  const build = Math.max(1, Math.round(totalWeeks * 0.4));
  const base = totalWeeks - taper - peak - build;

  const phases: { name: string; weeks: number }[] = [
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
  let baseMileage = hasEndurance ? 35 : 15;

  let week = 1;
  return phases.map(({ name, weeks }) => {
    const weekStart = week;
    const weekEnd = week + weeks - 1;
    week += weeks;

    return {
      phaseName: name,
      weekStart,
      weekEnd,
      weeklyMileageTarget: hasEndurance ? Math.round(baseMileage * mileageMultipliers[name]!) : null,
      weeklyStrengthSessions: hasStrength
        ? name === "Taper" ? 1 : name === "Base" ? 3 : 2
        : null,
      weeklySpeedSessions: hasSpeed
        ? name === "Base" ? 0 : name === "Taper" ? 1 : 2
        : null,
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
router.get("/plans", async (_req, res): Promise<void> => {
  const plans = await db.select().from(trainingPlansTable).orderBy(desc(trainingPlansTable.createdAt));
  const full = await Promise.all(plans.map((p) => getFullPlan(p.id)));
  res.json(full.filter(Boolean));
});

// POST /plans
router.post("/plans", async (req, res): Promise<void> => {
  const parsed = upsertPlanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  let { name, totalWeeks, focusAreas, templateType, prebuiltKey } = parsed.data;

  // If loading a pre-built, inherit its settings
  if (templateType === "prebuilt" && prebuiltKey && PREBUILT_TEMPLATES[prebuiltKey]) {
    const tmpl = PREBUILT_TEMPLATES[prebuiltKey]!;
    name = name || tmpl.name;
    totalWeeks = totalWeeks || tmpl.totalWeeks;
    focusAreas = focusAreas.length ? focusAreas : tmpl.focusAreas;
  }

  const [plan] = await db
    .insert(trainingPlansTable)
    .values({
      name,
      eventName: parsed.data.eventName ?? null,
      targetDate: parsed.data.targetDate ?? null,
      startDate: parsed.data.startDate ?? null,
      totalWeeks,
      focusAreas,
      templateType,
      prebuiltKey: prebuiltKey ?? null,
      notes: parsed.data.notes ?? null,
    })
    .returning();

  // Generate phases if not provided
  const phases = parsed.data.phases?.length
    ? parsed.data.phases
    : generatePhases(totalWeeks, focusAreas);

  await insertPhases(plan!.id, phases);

  const full = await getFullPlan(plan!.id);
  res.status(201).json(full);
});

// GET /plans/:id
router.get("/plans/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const plan = await getFullPlan(id);
  if (!plan) { res.status(404).json({ error: "Plan not found" }); return; }
  res.json(plan);
});

// PUT /plans/:id
router.put("/plans/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const parsed = upsertPlanSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }

  const [updated] = await db
    .update(trainingPlansTable)
    .set({
      name: parsed.data.name,
      eventName: parsed.data.eventName ?? null,
      targetDate: parsed.data.targetDate ?? null,
      startDate: parsed.data.startDate ?? null,
      totalWeeks: parsed.data.totalWeeks,
      focusAreas: parsed.data.focusAreas,
      templateType: parsed.data.templateType,
      prebuiltKey: parsed.data.prebuiltKey ?? null,
      notes: parsed.data.notes ?? null,
      updatedAt: new Date(),
    })
    .where(eq(trainingPlansTable.id, id))
    .returning();

  if (!updated) { res.status(404).json({ error: "Plan not found" }); return; }

  if (parsed.data.phases) {
    await db.delete(trainingPlanPhasesTable).where(eq(trainingPlanPhasesTable.planId, id));
    await insertPhases(id, parsed.data.phases);
  }

  const full = await getFullPlan(id);
  res.json(full);
});

// PATCH /plans/:id/notes — quick notes update
router.patch("/plans/:id/notes", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const { notes } = req.body as { notes?: string };
  await db.update(trainingPlansTable).set({ notes: notes ?? null, updatedAt: new Date() }).where(eq(trainingPlansTable.id, id));
  res.json({ ok: true });
});

// PATCH /plans/:id/phases/:phaseId — update single phase notes
router.patch("/plans/:id/phases/:phaseId", async (req, res): Promise<void> => {
  const phaseId = parseInt(req.params["phaseId"]!, 10);
  if (isNaN(phaseId)) { res.status(400).json({ error: "Invalid phaseId" }); return; }
  const schema = z.object({
    notes: z.string().nullable().optional(),
    weeklyMileageTarget: z.number().nullable().optional(),
    weeklyStrengthSessions: z.number().int().nullable().optional(),
    weeklySpeedSessions: z.number().int().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const update: Record<string, any> = {};
  if ("notes" in parsed.data) update["notes"] = parsed.data.notes;
  if ("weeklyMileageTarget" in parsed.data) update["weeklyMileageTarget"] = parsed.data.weeklyMileageTarget != null ? String(parsed.data.weeklyMileageTarget) : null;
  if ("weeklyStrengthSessions" in parsed.data) update["weeklyStrengthSessions"] = parsed.data.weeklyStrengthSessions;
  if ("weeklySpeedSessions" in parsed.data) update["weeklySpeedSessions"] = parsed.data.weeklySpeedSessions;
  await db.update(trainingPlanPhasesTable).set(update).where(eq(trainingPlanPhasesTable.id, phaseId));
  res.json({ ok: true });
});

// DELETE /plans/:id
router.delete("/plans/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [deleted] = await db.delete(trainingPlansTable).where(eq(trainingPlansTable.id, id)).returning();
  if (!deleted) { res.status(404).json({ error: "Plan not found" }); return; }
  res.sendStatus(204);
});

export default router;
