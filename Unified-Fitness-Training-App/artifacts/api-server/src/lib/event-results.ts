import { and, eq, sql } from "drizzle-orm";
import type { ErrorRequestHandler } from "express";
import {
  db, eventsTable as events, eventResultsTable as links, runsTable, liftSessionsTable, trainingActivitiesTable,
} from "@workspace/db";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const sources = { runId: runsTable, liftSessionId: liftSessionsTable, trainingActivityId: trainingActivitiesTable };

// Use the unique workout index to include the private event in each list/detail
// query, without a separate request or round trip per workout.
export function eventIdFor(key: keyof typeof sources) {
  const table = sources[key];
  const lookup = db.select({ id: events.id }).from(links)
    .innerJoin(events, eq(events.id, links.eventId))
    .where(and(eq(links[key], table.id), eq(events.userId, table.userId)));
  return sql<number | null>`(${lookup})`;
}

class EventLinkError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

// Throw out of the transaction so failed links roll back the entire workout,
// including any sets or track results, before Express responds.
export const eventLinkErrors: ErrorRequestHandler = (error, _req, res, next) => {
  if (!(error instanceof EventLinkError)) return next(error);
  res.status(error.status).json({ code: error.code, error: error.message });
};

type Workout = typeof runsTable.$inferSelect | typeof liftSessionsTable.$inferSelect | typeof trainingActivitiesTable.$inferSelect;

// Caller has just inserted or locked and updated the owned workout. Lock the
// destination event too, so concurrent saves cannot steal an occupied result.
export async function syncEventResult(tx: Transaction, workout: Workout, requested: number | null | undefined) {
  const key = "type" in workout ? "runId" : "activityType" in workout ? "trainingActivityId" : "liftSessionId";
  const byWorkout = eq(links[key], workout.id);
  const unlink = async () => {
    await tx.delete(links).where(byWorkout);
    return null;
  };
  if (requested === null) return unlink();

  const target = requested ?? tx.select({ id: links.eventId }).from(links).where(byWorkout);
  const [event] = await tx.select({ id: events.id, sport: events.sport }).from(events)
    .where(and(eq(events.userId, workout.userId), eq(events.id, target))).for("update");
  if (!event) {
    if (requested === undefined) return null;
    throw new EventLinkError(404, "event_unavailable", "This event is no longer available.");
  }

  const sport = "type" in workout ? (workout.type === "Race" ? "run" : null)
    : !workout.competition ? null : "activityType" in workout ? workout.activityType : "strength";
  if (!sport || (event.sport && event.sport !== sport)) {
    if (requested === undefined) return unlink();
    throw new EventLinkError(400, "event_mismatch", "Choose a race or competition that matches the event.");
  }

  const [current] = await tx.select({ id: links[key] }).from(links).where(eq(links.eventId, event.id));
  if (current?.id === workout.id) return event.id;
  // A concurrent event edit may have detached this workout while we waited.
  if (requested === undefined) return null;
  if (current) throw new EventLinkError(409, "event_taken", "This event already has a result.");
  await unlink();
  await tx.insert(links).values({ eventId: event.id, [key]: workout.id });
  return event.id;
}
