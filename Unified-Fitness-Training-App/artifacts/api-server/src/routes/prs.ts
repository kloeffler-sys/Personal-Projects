import { Router, type IRouter } from "express";
import type { LiftPR, LiftSetPR, LiftVolumePR, RunPR, RunPRs } from "@workspace/api-zod";
import {
  benchmarks, bestPerformance, exerciseKey, metersToMiles, type Measure, type Performance,
} from "@workspace/planning";
import { loadPerformances, performanceDay, readLiftSets, readResults } from "../lib/performances";

const router: IRouter = Router();
const invalidToday = { error: "Use a valid local day for today." };

router.get("/prs/performances", async (req, res) => {
  const today = performanceDay(req.query.today);
  if (!today) return res.status(400).json(invalidToday);
  return res.json(await loadPerformances(req.userId, today));
});

router.get("/prs/runs", async (req, res) => {
  const today = performanceDay(req.query.today);
  if (!today) return res.status(400).json(invalidToday);
  const entries = await loadPerformances(req.userId, today, ["run"]);

  const record = (metric: "distance" | "time", distanceMeters?: number): RunPR | null => {
    const best = bestPerformance({ sport: "run", metric, distanceMeters }, entries, today);
    if (!best || (best.source !== "run" && best.source !== "result")) return null;
    const entry = entries.find(p => p.source === best.source && p.sourceId === best.sourceId)!;
    return {
      id: best.sourceId, date: best.date, source: best.source, sourceId: best.sourceId,
      distanceMiles: metersToMiles(metric === "distance" ? best.value : entry.distanceMeters!),
      durationSeconds: metric === "time" ? best.value : entry.duration ?? null,
      type: entry.runType ?? "Added by hand",
    };
  };

  const records: RunPRs = {
    longestRun: record("distance"),
    fastestDistances: benchmarks.filter(b => b.sport === "run").map(({ label, meters }) => ({
      label, targetMiles: metersToMiles(meters), run: record("time", meters),
    })),
  };
  return res.json(records);
});

type LiftEntry = Performance & {
  source: "lift" | "result"; exerciseName: string; reps: number; weight: number; createdAt: Date;
};

function liftRecord(entries: LiftEntry[], today: string): LiftPR {
  // Chronological order preserves the first date on ties and the last spelling.
  entries.sort((a, b) => a.date.localeCompare(b.date) || +a.createdAt - +b.createdAt);
  const exerciseName = entries.at(-1)!.exerciseName.trim();
  const measure: Measure = { sport: "strength", metric: "weight", exerciseName, reps: 1 };
  const best = bestPerformance(measure, entries, today)!;
  // For a bodyweight-only exercise the record is the highest rep count.
  const match = best.value === 0 ? bestPerformance(measure, entries, today, 0)! : best;
  const max = entries.find(s => s.source === match.source && s.sourceId === match.sourceId &&
    (best.value === 0 ? s.reps : s.weight) === match.value)!;
  const set = (entry: LiftEntry): LiftSetPR => ({
    source: entry.source, sourceId: entry.sourceId, sessionId: entry.source === "lift" ? entry.sourceId : null,
    weightLbs: entry.weight, reps: entry.reps, date: entry.date,
  });
  const estimated = (entry: LiftEntry) => entry.weight * (1 + entry.reps / 30);
  let strongest = best.value === 0 ? max : entries[0]!;
  const volumes = new Map<number, LiftVolumePR>();
  for (const entry of entries) {
    if (estimated(entry) > estimated(strongest)) strongest = entry;
    if (entry.source !== "lift") continue;
    const { sourceId, date } = entry;
    const session = volumes.get(sourceId) ?? { source: "lift", sourceId, sessionId: sourceId, date, tonnage: 0 };
    session.tonnage += entry.weight * entry.reps;
    volumes.set(sourceId, session);
  }
  let volume: LiftVolumePR | null = null;
  for (const session of volumes.values()) {
    if (!volume || session.tonnage > volume.tonnage) volume = session;
  }
  return {
    exerciseName, maxWeight: set(max),
    best1RM: { ...set(strongest), estimated: Math.round(estimated(strongest)) },
    maxSessionTonnage: volume && { ...volume, tonnage: Math.round(volume.tonnage) },
  };
}

router.get("/prs/lifts", async (req, res) => {
  const today = performanceDay(req.query.today);
  if (!today) return res.status(400).json(invalidToday);
  const [sets, manual] = await Promise.all([
    readLiftSets(req.userId, today), readResults(req.userId, today, ["strength"]),
  ]);
  const groups = new Map<string, LiftEntry[]>();
  function add(entry: LiftEntry) {
    const key = exerciseKey(entry.exerciseName);
    if (!key || entry.reps < 1) return;
    const group = groups.get(key) ?? [];
    group.push(entry);
    groups.set(key, group);
  }
  for (const set of sets) {
    add({ ...set, sport: "strength", source: "lift", weight: Number(set.weight) });
  }
  for (const { id, date, createdAt, value, reps, exerciseName } of manual) {
    if (exerciseName && reps) add({
      sport: "strength", metric: "weight", exerciseName, reps, weight: value, value,
      source: "result", sourceId: id, date, createdAt,
    });
  }
  const records = [...groups.values()].map(entries => liftRecord(entries, today));
  return res.json(records.sort((a, b) => a.exerciseName.localeCompare(b.exerciseName)));
});

export default router;
