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
  UpdateCalendarSettingsBody,
  UpdateCalendarSettingsResponse,
  UpdateNotificationPreferencesBody,
  UpdateNotificationPreferencesResponse,
} from "@workspace/api-zod";
import { performanceDay } from "../lib/performances";
import { highestHeartRate, recheckRunTypes } from "../lib/workout-detection";

const router: IRouter = Router();

// Orval's Zod generator covers allowed values and length, but not uniqueItems.
const dashboardModalities = UpdateDashboardSettingsBody.shape.dashboardModalities.refine(
  (modalities) => new Set(modalities).size === modalities.length,
  "Select each dashboard modality only once",
);
const dashboardUpdate = UpdateDashboardSettingsBody.extend({ dashboardModalities }).strict();
const calendarUpdate = UpdateCalendarSettingsBody.strict();
const notificationUpdate = UpdateNotificationPreferencesBody.strict();
const profileUpdate = UpdateTrainingProfileBody.extend({
  displayName: z.preprocess(
    (value) => typeof value === "string" ? value.trim() || null : value,
    UpdateTrainingProfileBody.shape.displayName,
  ),
  dashboardModalities: dashboardModalities.optional(),
  trainingDaysPerWeek: UpdateTrainingProfileBody.shape.trainingDaysPerWeek.int(),
});

async function ensureProfile(userId: number) {
  const [existing] = await db
    .select()
    .from(trainingProfileTable)
    .where(eq(trainingProfileTable.userId, userId));
  if (existing) return existing;

  const [created] = await db
    .insert(trainingProfileTable)
    .values({ userId })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [raced] = await db
    .select()
    .from(trainingProfileTable)
    .where(eq(trainingProfileTable.userId, userId));
  if (!raced) throw new Error("Unable to initialize training profile");
  return raced;
}

function serializeProfile(profile: typeof trainingProfileTable.$inferSelect) {
  return {
    id: profile.userId,
    displayName: profile.displayName,
    maxHeartRate: profile.maxHeartRate,
    dashboardModalities: profile.dashboardModalities,
    weekStartsOn: profile.weekStartsOn,
    notificationPreferences: profile.notificationPreferences,
    primarySport: profile.primarySport,
    focusAreas: profile.focusAreas,
    favoriteModalities: profile.favoriteModalities,
    trainingDaysPerWeek: profile.trainingDaysPerWeek,
    goalDescription: profile.goalDescription,
    updatedAt: profile.updatedAt.toISOString(),
  };
}

router.get("/profile", async (req, res): Promise<void> => {
  const profile = await ensureProfile(req.userId);
  res.json(GetTrainingProfileResponse.parse(serializeProfile(profile)));
});

router.get("/profile/heart-rate", async (req, res): Promise<void> => {
  const today = performanceDay(req.query.today);
  if (!today) {
    res.status(400).json({ error: "Check the date." });
    return;
  }
  res.json(await highestHeartRate(req.userId, today));
});

type ProfileChanges =
  | z.infer<typeof profileUpdate>
  | z.infer<typeof dashboardUpdate>
  | z.infer<typeof calendarUpdate>
  | { notificationPreferences: z.infer<typeof notificationUpdate> };

async function saveProfile(userId: number, changes: ProfileChanges) {
  // Update only supplied fields so separate profile and settings edits can safely overlap.
  const [profile] = await db.insert(trainingProfileTable)
    .values({ ...changes, userId })
    .onConflictDoUpdate({
      target: trainingProfileTable.userId,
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
  const previous = parsed.data.maxHeartRate === undefined ? undefined : (await ensureProfile(req.userId)).maxHeartRate;
  const profile = await saveProfile(req.userId, parsed.data);
  if (previous !== undefined && previous !== profile.maxHeartRate) await recheckRunTypes(req.userId);
  res.json(UpdateTrainingProfileResponse.parse(profile));
});

router.patch("/profile", async (req, res): Promise<void> => {
  const parsed = dashboardUpdate.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  res.json(UpdateDashboardSettingsResponse.parse(await saveProfile(req.userId, parsed.data)));
});

router.patch("/profile/calendar", async (req, res): Promise<void> => {
  const parsed = calendarUpdate.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  res.json(UpdateCalendarSettingsResponse.parse(await saveProfile(req.userId, parsed.data)));
});

router.patch("/profile/notifications", async (req, res): Promise<void> => {
  const parsed = notificationUpdate.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const profile = await saveProfile(req.userId, { notificationPreferences: parsed.data });
  res.json(UpdateNotificationPreferencesResponse.parse(profile));
});

export default router;
