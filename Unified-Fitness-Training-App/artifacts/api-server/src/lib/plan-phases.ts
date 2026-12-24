import { sql } from "drizzle-orm";
import { trainingPlanPhasesTable as phases, type InsertTrainingPlanPhase } from "@workspace/db";
import type { Tx } from "./plan-links";

type Phase = Pick<InsertTrainingPlanPhase,
  "phaseName" | "weekStart" | "weekEnd" | "volumeTargets" | "weeklyMileageTarget" | "weeklyStrengthSessions" | "notes">;

// Drizzle's regular insert names every column, including retired ones with
// DEFAULT values. Limit both full saves and shared outlines to active fields.
export async function insertPlanPhases(tx: Tx, planId: number, outline: Phase[]) {
  if (!outline.length) return;
  const values = outline.map(p => sql`(
    ${planId}, ${p.phaseName}, ${p.weekStart}, ${p.weekEnd}, ${JSON.stringify(p.volumeTargets ?? [])}::jsonb,
    ${p.weeklyMileageTarget ?? null}, ${p.weeklyStrengthSessions ?? null}, ${p.notes ?? null}
  )`);
  await tx.execute(sql`INSERT INTO ${phases} (
    plan_id, phase_name, week_start, week_end, volume_targets,
    weekly_mileage_target, weekly_strength_sessions, notes
  ) VALUES ${sql.join(values, sql`, `)}`);
}
