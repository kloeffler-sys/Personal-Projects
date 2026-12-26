import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { addDays, plannedDetails, planSessionCounts, type PlanSession } from "@workspace/planning";

const horizon = 60;

export function validTimeZone(zone: unknown): zone is string {
  // Intl also accepts raw offsets and ambiguous abbreviations. Require a
  // named zone for Google, including browser aliases such as US/Pacific.
  if (typeof zone !== "string" || zone.length > 100 ||
    !/^(?:UTC|GMT|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function calendarClock(timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone, timeZoneName: "longOffset", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  return (ms: number) => {
    const p = Object.fromEntries(formatter.formatToParts(ms).map(part => [part.type, part.value]));
    const offset = p.timeZoneName.slice(3) || "+00:00";
    return { dateTime: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${offset}`, timeZone };
  };
}

export function localDay(now: Date, zone: string) {
  return calendarClock(zone)(now.getTime()).dateTime.slice(0, 10);
}

function eventTimes(clock: ReturnType<typeof calendarClock>, date: string, time: string, minutes: number) {
  const local = date + "T" + time + ":00";
  // Try offsets from either side of a clock change. Prefer the first
  // occurrence of a repeated time. A nonexistent time advances by the gap.
  const at = (day: string) => {
    const offset = clock(Date.parse(day + "T12:00:00Z")).dateTime.slice(-6);
    return clock(Date.parse(local + offset));
  };
  let start = at(addDays(date, -1));
  if (!start.dateTime.startsWith(local)) {
    const next = at(addDays(date, 1));
    if (next.dateTime.startsWith(local)) start = next;
  }
  // Add elapsed minutes to the instant, including across midnight or DST.
  return { start, end: clock(Date.parse(start.dateTime) + minutes * 60_000) };
}

function digest(input: string) {
  return createHash("sha256").update(input).digest("hex");
}

function plainDescription(text: string) {
  // Google allows HTML in the description. Treat all plan content as text.
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

type ScheduleRow = {
  planId: number; planName: string; endedOn: string | null; shared: boolean;
  session: PlanSession; status: "completed" | "skipped" | null;
};

type MissingTimes = { planId: number; count: number; shared: boolean };

export function scheduledEvents(rows: ScheduleRow[], today: string, zone: string) {
  const lastDay = addDays(today, horizon);
  const clock = calendarClock(zone);
  const missing = new Map<number, MissingTimes>();
  const events = [];
  for (const { planId, planName, endedOn, shared, session, status } of rows) {
    const { date, time, title } = session;
    if (date < today || date > lastDay || status === "skipped" ||
      !planSessionCounts({ endedOn }, { date, status: status ?? "planned" })) continue;
    if (!time) {
      const entry = missing.get(planId) ?? { planId, count: 0, shared };
      entry.count++;
      missing.set(planId, entry);
      continue;
    }
    const sessionId = session.id.toLowerCase();
    const event = {
      id: digest(planId + ":" + sessionId),
      summary: session.competition && !/\brace\b/i.test(title) ? "Race: " + title : title,
      description: plainDescription([plannedDetails(session), planName, session.notes].filter(Boolean).join("\n")),
      ...eventTimes(clock, date, time, session.durationMinutes ?? 60),
      reminders: { useDefault: true },
      transparency: "opaque",
    };
    events.push({ planId, sessionId, date, event, hash: digest(JSON.stringify(event)) });
  }
  return { today, events, missing: [...missing.values()] };
}

export async function calendarSchedule(userId: number, zone: string, now: Date) {
  const { db, trainingPlansTable: plans, planSessionLinksTable: links, planFollowsTable: follows } = await import("@workspace/db");
  const today = localDay(now, zone);
  // Take one snapshot of the athlete's plan sessions and their statuses.
  // No join to actual workouts, exercise lists, or the shared plan's creator.
  const rows = await db.select({
    planId: plans.id, planName: plans.name, endedOn: plans.endedOn,
    shared: sql<boolean>`${follows.id} is not null`, session: sql<PlanSession>`schedule.session`, status: links.status,
  }).from(plans)
    .crossJoin(sql`lateral jsonb_array_elements(${plans.programming}->'sessions') as schedule(session)`)
    .leftJoin(links, and(eq(links.planId, plans.id), eq(links.sessionId, sql`(schedule.session->>'id')::uuid`)))
    .leftJoin(follows, and(eq(follows.copyPlanId, plans.id), eq(follows.userId, userId)))
    .where(and(eq(plans.userId, userId), sql`(schedule.session->>'date') between ${today} and ${addDays(today, horizon)}`))
    .orderBy(sql`schedule.session->>'date'`, sql`schedule.session->>'time'`, plans.id, sql`schedule.session->>'id'`);
  return scheduledEvents(rows, today, zone);
}
