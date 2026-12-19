import type { StravaActivity } from "./strava-client";

// Called after filtering to runs. A race can also be a trail or virtual run.
export function mapStravaType(run: Pick<StravaActivity, "type" | "sport_type" | "workout_type">) {
  if (run.workout_type === 1) return "Race";
  return (run.sport_type ?? run.type) === "TrailRun" ? "Trail" : "Easy";
}
