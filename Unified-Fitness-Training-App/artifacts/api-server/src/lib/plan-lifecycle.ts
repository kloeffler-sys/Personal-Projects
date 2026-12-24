import { and, eq, sql } from "drizzle-orm";
import { planFollowsTable as follows, trainingPlansTable as plans } from "@workspace/db";
import { addDays, dateSchema, endOfPlan, planConflict, startOfPlan, type PlanDates } from "@workspace/planning";
import type { Tx } from "./plan-links";

export function serverDay(now = new Date()) {
  return new Date(+now - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function athleteDay(value: unknown, today = serverDay()) {
  const parsed = dateSchema.safeParse(value);
  return parsed.success && parsed.data >= addDays(today, -1) && parsed.data <= addDays(today, 1) ? parsed.data : null;
}

// Always lock existing plan rows (source, then copies) before these locks.
// A transaction lock also serializes inserts when this athlete has no plans.
// Never lock the user row here: device sync takes it before locking plans.
export async function lockPlanSlots(tx: Tx, userIds: number[]) {
  const namespace = 0x55465450; // UFT plans
  for (const id of [...new Set(userIds)].sort((a, b) => a - b)) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${namespace}, ${id})`);
  }
}

// For mutations, call only after locking the athlete's slots. Preview may
// optimistically read without locks, since join repeats this check.
export async function conflictingPlan(tx: Tx, userId: number, candidate: PlanDates, original?: PlanDates) {
  const rows = await tx.select({
    id: plans.id, name: plans.name, startDate: plans.startDate, targetDate: plans.targetDate,
    createdAt: plans.createdAt, totalWeeks: plans.totalWeeks, endedOn: plans.endedOn,
    forGroup: plans.forGroup, following: follows.id,
  }).from(plans).leftJoin(follows, and(eq(follows.copyPlanId, plans.id), eq(follows.userId, userId)))
    .where(eq(plans.userId, userId)).orderBy(plans.startDate, plans.id);
  const conflict = planConflict(candidate, rows, original);
  if (conflict) return {
    id: conflict.id, name: conflict.name, startDate: startOfPlan(conflict),
    targetDate: endOfPlan(conflict), joined: conflict.following != null,
  };
  return null;
}

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dayLabel = (day: string) => shortDate.format(new Date(day));

export function overlapError(conflict: NonNullable<Awaited<ReturnType<typeof conflictingPlan>>>) {
  const { name, startDate, targetDate, joined } = conflict;
  const range = dayLabel(startDate) + " – " + dayLabel(targetDate);
  const next = dayLabel(addDays(targetDate, 1));
  return { status: 409, error: `These dates overlap ${name} (${range}). Start on ${next} or later, or ${joined ? "leave" : "end"} that plan first.` };
}
