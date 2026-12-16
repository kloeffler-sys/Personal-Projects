import { Router, type IRouter } from "express";
import { and, eq, desc, asc } from "drizzle-orm";
import { db, workoutTemplatesTable, templateExercisesTable } from "@workspace/db";
import { z } from "zod";

const router: IRouter = Router();

// ─── Validation ───────────────────────────────────────────────────────────────

const templateExerciseSchema = z.object({
  exerciseName: z.string().min(1, "Exercise name required"),
  orderIndex: z.number().int().min(0).optional(),
  defaultSets: z.number().int().min(1).optional().default(3),
  defaultReps: z.number().int().min(1).optional().default(8),
  defaultWeightLbs: z.number().min(0).optional().nullable(),
});

const upsertTemplateSchema = z.object({
  name: z.string().min(1, "Template name is required"),
  exercises: z.array(templateExerciseSchema).min(1, "At least one exercise required"),
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

function serializeTemplateExercise(ex: typeof templateExercisesTable.$inferSelect) {
  return {
    id: ex.id,
    templateId: ex.templateId,
    exerciseName: ex.exerciseName,
    orderIndex: ex.orderIndex,
    defaultSets: ex.defaultSets,
    defaultReps: ex.defaultReps,
    defaultWeightLbs: ex.defaultWeightLbs != null ? parseFloat(String(ex.defaultWeightLbs)) : null,
  };
}

function ownedTemplate(userId: number, templateId: number) {
  return and(eq(workoutTemplatesTable.userId, userId), eq(workoutTemplatesTable.id, templateId));
}

async function getFullTemplate(userId: number, templateId: number) {
  const [template] = await db
    .select()
    .from(workoutTemplatesTable)
    .where(ownedTemplate(userId, templateId));
  if (!template) return null;

  const exercises = await db
    .select()
    .from(templateExercisesTable)
    .where(eq(templateExercisesTable.templateId, template.id))
    .orderBy(asc(templateExercisesTable.orderIndex));

  return {
    id: template.id,
    name: template.name,
    createdAt: template.createdAt.toISOString(),
    updatedAt: template.updatedAt.toISOString(),
    exercises: exercises.map(serializeTemplateExercise),
  };
}

function buildExerciseRows(
  templateId: number,
  exercises: z.infer<typeof upsertTemplateSchema>["exercises"],
) {
  return exercises.map((ex, i) => ({
    templateId,
    exerciseName: ex.exerciseName,
    orderIndex: ex.orderIndex ?? i,
    defaultSets: ex.defaultSets ?? 3,
    defaultReps: ex.defaultReps ?? 8,
    defaultWeightLbs: ex.defaultWeightLbs != null ? String(ex.defaultWeightLbs) : null,
  }));
}

// ─── Routes ───────────────────────────────────────────────────────────────────

// GET /templates
router.get("/templates", async (req, res): Promise<void> => {
  const templates = await db
    .select()
    .from(workoutTemplatesTable)
    .where(eq(workoutTemplatesTable.userId, req.userId))
    .orderBy(desc(workoutTemplatesTable.updatedAt));

  const full = await Promise.all(templates.map((t) => getFullTemplate(req.userId, t.id)));
  res.json(full.filter(Boolean));
});

// POST /templates
router.post("/templates", async (req, res): Promise<void> => {
  const parsed = upsertTemplateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { name, exercises } = parsed.data;
  const templateId = await db.transaction(async tx => {
    const [template] = await tx.insert(workoutTemplatesTable)
      .values({ name, userId: req.userId })
      .returning({ id: workoutTemplatesTable.id });
    await tx.insert(templateExercisesTable).values(buildExerciseRows(template.id, exercises));
    return template.id;
  });
  const full = await getFullTemplate(req.userId, templateId);
  res.status(201).json(full);
});

// GET /templates/:id
router.get("/templates/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const t = await getFullTemplate(req.userId, id);
  if (!t) { res.status(404).json({ error: "Template not found" }); return; }
  res.json(t);
});

// PUT /templates/:id — full replace (name + exercises)
router.put("/templates/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const parsed = upsertTemplateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const { name, exercises } = parsed.data;
  const found = await db.transaction(async tx => {
    const [updated] = await tx.update(workoutTemplatesTable)
      .set({ name, updatedAt: new Date() })
      .where(ownedTemplate(req.userId, id))
      .returning({ id: workoutTemplatesTable.id });
    if (!updated) return false;
    await tx.delete(templateExercisesTable).where(eq(templateExercisesTable.templateId, updated.id));
    await tx.insert(templateExercisesTable).values(buildExerciseRows(updated.id, exercises));
    return true;
  });
  if (!found) { res.status(404).json({ error: "Template not found" }); return; }
  const full = await getFullTemplate(req.userId, id);
  res.json(full);
});

// DELETE /templates/:id
router.delete("/templates/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [deleted] = await db
    .delete(workoutTemplatesTable)
    .where(ownedTemplate(req.userId, id))
    .returning();
  if (!deleted) { res.status(404).json({ error: "Template not found" }); return; }
  res.sendStatus(204);
});

export default router;
