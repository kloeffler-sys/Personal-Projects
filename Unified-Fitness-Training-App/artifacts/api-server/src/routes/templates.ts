import { Router, type IRouter } from "express";
import { eq, desc, asc } from "drizzle-orm";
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

async function getFullTemplate(templateId: number) {
  const [template] = await db
    .select()
    .from(workoutTemplatesTable)
    .where(eq(workoutTemplatesTable.id, templateId));
  if (!template) return null;

  const exercises = await db
    .select()
    .from(templateExercisesTable)
    .where(eq(templateExercisesTable.templateId, templateId))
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
router.get("/templates", async (_req, res): Promise<void> => {
  const templates = await db
    .select()
    .from(workoutTemplatesTable)
    .orderBy(desc(workoutTemplatesTable.updatedAt));

  const full = await Promise.all(templates.map((t) => getFullTemplate(t.id)));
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
  const [template] = await db
    .insert(workoutTemplatesTable)
    .values({ name })
    .returning();
  await db.insert(templateExercisesTable).values(buildExerciseRows(template.id, exercises));
  const full = await getFullTemplate(template.id);
  res.status(201).json(full);
});

// GET /templates/:id
router.get("/templates/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const t = await getFullTemplate(id);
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
  const [updated] = await db
    .update(workoutTemplatesTable)
    .set({ name, updatedAt: new Date() })
    .where(eq(workoutTemplatesTable.id, id))
    .returning();
  if (!updated) { res.status(404).json({ error: "Template not found" }); return; }
  // Full replace: delete old exercises, insert new
  await db.delete(templateExercisesTable).where(eq(templateExercisesTable.templateId, id));
  await db.insert(templateExercisesTable).values(buildExerciseRows(id, exercises));
  const full = await getFullTemplate(id);
  res.json(full);
});

// DELETE /templates/:id
router.delete("/templates/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params["id"]!, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const [deleted] = await db
    .delete(workoutTemplatesTable)
    .where(eq(workoutTemplatesTable.id, id))
    .returning();
  if (!deleted) { res.status(404).json({ error: "Template not found" }); return; }
  res.sendStatus(204);
});

export default router;
