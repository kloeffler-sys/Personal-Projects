import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, trainingProfileTable } from "@workspace/db";
import {
  GetTrainingProfileResponse,
  UpdateTrainingProfileBody,
  UpdateTrainingProfileResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();
const PROFILE_ID = 1;

async function ensureProfile() {
  const [existing] = await db
    .select()
    .from(trainingProfileTable)
    .where(eq(trainingProfileTable.id, PROFILE_ID));
  if (existing) return existing;

  const [created] = await db
    .insert(trainingProfileTable)
    .values({ id: PROFILE_ID })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [raced] = await db
    .select()
    .from(trainingProfileTable)
    .where(eq(trainingProfileTable.id, PROFILE_ID));
  if (!raced) throw new Error("Unable to initialize training profile");
  return raced;
}

function serializeProfile(profile: typeof trainingProfileTable.$inferSelect) {
  return {
    id: profile.id,
    primarySport: profile.primarySport,
    focusAreas: profile.focusAreas,
    favoriteModalities: profile.favoriteModalities,
    trainingDaysPerWeek: profile.trainingDaysPerWeek,
    goalDescription: profile.goalDescription,
    updatedAt: profile.updatedAt.toISOString(),
  };
}

router.get("/profile", async (_req, res): Promise<void> => {
  const profile = await ensureProfile();
  res.json(GetTrainingProfileResponse.parse(serializeProfile(profile)));
});

router.put("/profile", async (req, res): Promise<void> => {
  const parsed = UpdateTrainingProfileBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [profile] = await db
    .insert(trainingProfileTable)
    .values({ id: PROFILE_ID, ...parsed.data, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: trainingProfileTable.id,
      set: {
        ...parsed.data,
        updatedAt: new Date(),
      },
    })
    .returning();

  res.json(UpdateTrainingProfileResponse.parse(serializeProfile(profile!)));
});

export default router;
