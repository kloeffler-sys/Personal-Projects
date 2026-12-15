import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, trainingProfileTable } from "@workspace/db";
import {
  GetTrainingProfileResponse,
  UpdateTrainingProfileBody,
  UpdateTrainingProfileResponse,
  UpdateDashboardSettingsBody,
  UpdateDashboardSettingsResponse,
  UpdateNotificationPreferencesBody,
  UpdateNotificationPreferencesResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();
const PROFILE_ID = 1;

// Orval's Zod generator covers allowed values and length, but not uniqueItems.
const dashboardModalities = UpdateDashboardSettingsBody.shape.dashboardModalities.refine(
  (modalities) => new Set(modalities).size === modalities.length,
  "Select each dashboard modality only once",
);
const dashboardUpdate = UpdateDashboardSettingsBody.extend({ dashboardModalities }).strict();
const notificationUpdate = UpdateNotificationPreferencesBody.strict();
const profileUpdate = UpdateTrainingProfileBody.extend({
  displayName: z.preprocess(
    (value) => typeof value === "string" ? value.trim() || null : value,
    UpdateTrainingProfileBody.shape.displayName,
  ),
  dashboardModalities: dashboardModalities.optional(),
  trainingDaysPerWeek: UpdateTrainingProfileBody.shape.trainingDaysPerWeek.int(),
});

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
    displayName: profile.displayName,
    dashboardModalities: profile.dashboardModalities,
    notificationPreferences: profile.notificationPreferences,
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

type ProfileChanges =
  | z.infer<typeof profileUpdate>
  | z.infer<typeof dashboardUpdate>
  | { notificationPreferences: z.infer<typeof notificationUpdate> };

async function saveProfile(changes: ProfileChanges) {
  // Update only supplied fields so separate profile and settings edits can safely overlap.
  const [profile] = await db.insert(trainingProfileTable)
    .values({ id: PROFILE_ID, ...changes })
    .onConflictDoUpdate({
      target: trainingProfileTable.id,
      set: { ...changes, updatedAt: new Date() },
    })
    .returning();
  return serializeProfile(profile!);
}

router.put("/profile", async (req, res): Promise<void> => {
  const parsed = profileUpdate.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  res.json(UpdateTrainingProfileResponse.parse(await saveProfile(parsed.data)));
});

router.patch("/profile", async (req, res): Promise<void> => {
  const parsed = dashboardUpdate.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  res.json(UpdateDashboardSettingsResponse.parse(await saveProfile(parsed.data)));
});

router.patch("/profile/notifications", async (req, res): Promise<void> => {
  const parsed = notificationUpdate.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const profile = await saveProfile({ notificationPreferences: parsed.data });
  res.json(UpdateNotificationPreferencesResponse.parse(profile));
});

export default router;
