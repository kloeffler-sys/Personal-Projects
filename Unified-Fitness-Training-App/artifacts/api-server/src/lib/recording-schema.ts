import { z } from "zod";
import { lapIntensities, type WorkoutRecording } from "@workspace/devices";

const range = (max: number, min = 0) => z.number().finite().min(min).max(max);
const seconds = range(31 * 86400);
const distance = range(160934400);
const heartRate = range(250, 25);
const cadence = range(600);
const power = range(10000);
const samples = (metric: z.ZodNumber) => metric.nullable().array().max(2000);
const averages = {
  averageHeartRate: heartRate.optional(),
  maxHeartRate: heartRate.optional(),
  averageCadence: cadence.optional(),
};
const stats = z.object({
  ...averages,
  durationSeconds: seconds.optional(),
  movingSeconds: seconds.optional(),
  elapsedSeconds: seconds.optional(),
  elevationGain: range(10_000_000).optional(),
  elevationLoss: range(10_000_000).optional(),
  averagePower: power.optional(),
  maxPower: power.optional(),
  calories: range(10_000_000).optional(),
  distanceMeters: distance.optional(),
}).strict();
const lap = z.object({
  intensity: z.enum(lapIntensities).optional(),
  ...averages,
  start: seconds, duration: seconds, distance: distance.optional(), averagePace: seconds.optional(),
}).strict();
const readings = z.object({
  time: seconds.array().max(2000),
  distance: samples(distance),
  heartRate: samples(heartRate),
  speed: samples(range(200)),
  cadence: samples(cadence),
  elevation: samples(range(20000, -1000)),
  power: samples(power),
  breaks: z.number().int().positive().array().max(1999),
}).strict();

const increasing = (values: number[]) => values.every((v, i) => !i || v > values[i - 1]);

// Strict at every level. Only the listed numeric series can reach storage,
// never positions, provider metadata or the original activity file.
export const recordingSchema: z.ZodType<WorkoutRecording> = z.object({
  version: z.literal(1), stats, laps: lap.array().max(2000), splitType: z.enum(["laps", "splits"]), readings,
}).strict().refine(({ stats, laps, readings }) => {
  const { time, breaks, ...series } = readings;
  if (!time.length && !laps.length && !Object.keys(stats).length) return false;
  if (!Object.values(series).every(values => values.length === time.length)) return false;
  if (!increasing(time) || !increasing(breaks) || breaks.some(i => i >= time.length)) return false;
  const distances = series.distance.filter(d => d !== null);
  return distances.every((d, i) => !i || d >= distances[i - 1]) && increasing(laps.map(l => l.start));
}, "Check recording order and lengths.");
