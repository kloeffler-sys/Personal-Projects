import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import {
  db, eventsTable as events, eventResultsTable as links, runsTable as runs,
  liftSessionsTable as lifts, trainingActivitiesTable as activities,
} from "@workspace/db";
import { eventFields, eventInputSchema, eventPatchSchema, validEventGoal } from "@workspace/planning";
import { performanceDay } from "../lib/performances";
import { nextRevision } from "../lib/session-edit";

const router: IRouter = Router();
const idSchema = z.coerce.number().int().positive().max(2147483647);
const invalidToday = { error: "Use a valid local day for today." };
const invalidEvent = { error: "Check the event name, date, activity and details." };
const pastDate = { error: "Choose today or a later date." };
const missing = { error: "Event not found." };

function ownedEvent(userId: number, id: number) {
  return and(eq(events.userId, userId), eq(events.id, id));
}

function eventDetails({ userId, ...event }: typeof events.$inferSelect) {
  return event;
}

// Project just the result fields. Check the athlete on both sides of every
// link and load all actuals in the same snapshot as the event goals.
async function readEvents(reader: Pick<typeof db, "select">, userId: number, id?: number) {
  const rows = await reader.select({
    event: events,
    run: { id: runs.id, date: runs.date, durationSeconds: runs.durationSeconds, distanceMiles: runs.distanceMiles },
    lift: { id: lifts.id, date: lifts.date, durationSeconds: lifts.durationSeconds },
    activity: {
      id: activities.id, sport: activities.activityType, date: activities.date,
      durationSeconds: activities.durationSeconds, durationMinutes: activities.durationMinutes,
      distanceMiles: activities.distanceMiles,
    },
  }).from(events)
    .leftJoin(links, eq(links.eventId, events.id))
    .leftJoin(runs, and(eq(links.runId, runs.id), eq(runs.userId, events.userId)))
    .leftJoin(lifts, and(eq(links.liftSessionId, lifts.id), eq(lifts.userId, events.userId)))
    .leftJoin(activities, and(eq(links.trainingActivityId, activities.id), eq(activities.userId, events.userId)))
    .where(id == null ? eq(events.userId, userId) : ownedEvent(userId, id))
    .orderBy(events.date, events.startTime, events.id);
  return rows.map(({ event, run, lift, activity }) => {
    const result = run ? { ...run, kind: "run", sport: "run", distanceMiles: Number(run.distanceMiles) }
      : lift ? { ...lift, kind: "lift", sport: "strength", distanceMiles: null }
      : activity ? {
          kind: "activity", id: activity.id, sport: activity.sport, date: activity.date,
          durationSeconds: activity.durationSeconds ?? (activity.durationMinutes ? activity.durationMinutes * 60 : null),
          distanceMiles: activity.distanceMiles == null ? null : Number(activity.distanceMiles),
        } : null;
    return { ...eventDetails(event), result };
  });
}

router.get("/events", async (req, res) => {
  if (!performanceDay(req.query.today)) return res.status(400).json(invalidToday);
  return res.json(await readEvents(db, req.userId));
});

router.post("/events", async (req, res) => {
  const today = performanceDay(req.query.today);
  if (!today) return res.status(400).json(invalidToday);
  const input = eventInputSchema.safeParse(req.body);
  if (!input.success) return res.status(400).json(invalidEvent);
  if (input.data.date < today) return res.status(400).json(pastDate);
  const [created] = await db.insert(events).values({ ...input.data, userId: req.userId }).returning();
  return res.status(201).json({ ...eventDetails(created!), result: null });
});

router.patch("/events/:id", async (req, res) => {
  const today = performanceDay(req.query.today);
  if (!today) return res.status(400).json(invalidToday);
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(404).json(missing);
  const where = ownedEvent(req.userId, id.data);
  const result = await db.transaction(async tx => {
    const [current] = await tx.select().from(events).where(where).for("update");
    if (!current) return { status: 404, body: missing };
    const patch = eventPatchSchema.safeParse(req.body);
    if (!patch.success) return { status: 400, body: invalidEvent };
    const { sport } = patch.data;
    if (sport !== undefined && sport !== current.sport) {
      const allowed = eventFields(sport);
      if (!allowed.distance) {
        patch.data.distanceMeters = null;
        patch.data.distanceUnit = null;
      }
      if (!allowed.time) patch.data.goalTimeSeconds = null;
    }
    if (!validEventGoal({ ...current, ...patch.data })) return { status: 400, body: invalidEvent };
    // Past events stay editable until the athlete picks a different date.
    const { date } = patch.data;
    if (date !== undefined && date !== current.date) {
      if (date < today) return { status: 400, body: pastDate };
      patch.data.planPromptHidden = false;
    }
    await tx.update(events).set({ ...patch.data, updatedAt: nextRevision(current.updatedAt) }).where(where);
    const [updated] = await readEvents(tx, req.userId, current.id);
    if (updated.sport && updated.result && updated.sport !== updated.result.sport) {
      await tx.delete(links).where(eq(links.eventId, current.id));
      updated.result = null;
    }
    return { status: 200, body: updated };
  });
  return res.status(result.status).json(result.body);
});

router.delete("/events/:id", async (req, res) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(404).json(missing);
  const [removed] = await db.delete(events).where(ownedEvent(req.userId, id.data)).returning({ id: events.id });
  if (!removed) return res.status(404).json(missing);
  return res.sendStatus(204);
});

export default router;
