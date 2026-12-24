import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, eventsTable as events } from "@workspace/db";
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

router.get("/events", async (req, res) => {
  if (!performanceDay(req.query.today)) return res.status(400).json(invalidToday);
  // PostgreSQL sorts null times last in ascending order.
  const rows = await db.select().from(events).where(eq(events.userId, req.userId))
    .orderBy(events.date, events.startTime, events.id);
  return res.json(rows.map(eventDetails));
});

router.post("/events", async (req, res) => {
  const today = performanceDay(req.query.today);
  if (!today) return res.status(400).json(invalidToday);
  const input = eventInputSchema.safeParse(req.body);
  if (!input.success) return res.status(400).json(invalidEvent);
  if (input.data.date < today) return res.status(400).json(pastDate);
  const [created] = await db.insert(events).values({ ...input.data, userId: req.userId }).returning();
  return res.status(201).json(eventDetails(created!));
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
    const [updated] = await tx.update(events).set({ ...patch.data, updatedAt: nextRevision(current.updatedAt) })
      .where(where).returning();
    return { status: 200, body: eventDetails(updated!) };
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
