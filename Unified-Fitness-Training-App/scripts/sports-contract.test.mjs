import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  activityDetails, goalSports, metricInfo, sportTypes, sportSessions, timedActivityNames, trackKeys, workoutTypes,
} from "../lib/planning/src/index.ts";
import {
  ActivityDetail, DashboardModality, MeasureDetail, MeasureMetric, MeasureSport, SportType, SportSession,
  TrackKey, TrackTiming, TrainingActivityActivityType,
  TrainingActivityInputActivityType, TrainingActivityUpdateActivityType,
  TrainingProfileFavoriteModalitiesItem, TrainingProfileInputFavoriteModalitiesItem,
} from "../lib/api-client-react/src/generated/api.schemas.ts";

test("OpenAPI and the generated client use the same activities, types and sports as planning", async () => {
  const spec = await readFile(new URL("../lib/api-spec/openapi.yaml", import.meta.url), "utf8");
  const timed = Object.keys(timedActivityNames);
  const profile = workoutTypes.map(sport => sport === "run" ? "running" : sport);
  for (const [name, generated, values, field] of [
    ["SportType", SportType, sportTypes.map(sport => sport.value)],
    ["SportSession", SportSession, sportSessions],
    ["ActivityDetail", ActivityDetail, Object.values(activityDetails).flat().map(detail => detail.value)],
    ["TrackKey", TrackKey, trackKeys],
    ["TrackTiming", TrackTiming, ["hand", "gates"]],
    ["MeasureDetail", MeasureDetail, ["ski-erg", "ruck", ...trackKeys]],
    ["MeasureSport", MeasureSport, goalSports],
    ["MeasureMetric", MeasureMetric, Object.keys(metricInfo)],
    ["TrainingActivity", TrainingActivityActivityType, timed, "activityType"],
    ["TrainingActivityInput", TrainingActivityInputActivityType, timed, "activityType"],
    ["TrainingActivityUpdate", TrainingActivityUpdateActivityType, timed, "activityType"],
    ["DashboardModality", DashboardModality, profile],
    ["TrainingProfile", TrainingProfileFavoriteModalitiesItem, profile, "favoriteModalities"],
    ["TrainingProfileInput", TrainingProfileInputFavoriteModalitiesItem, profile, "favoriteModalities"],
  ]) {
    // Check the inline enum in the spec too, even if codegen hasn't been rerun.
    const schema = spec.split("    " + name + ":\n")[1]?.split("\n\n")[0];
    const source = field ? schema?.split("        " + field + ":")[1]?.split("\n")[0] : schema;
    const items = source?.match(/enum: \[([^\]]+)\]/)?.[1];
    assert.deepEqual(items?.split(",").map(value => value.trim()), values, name);
    assert.deepEqual(Object.values(generated), values, "generated " + name);
  }
});
