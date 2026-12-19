import assert from "node:assert/strict";
import test from "node:test";
import { mapStravaType } from "../src/lib/strava-run.ts";

test("Strava race status comes from workout_type while ordinary trail runs retain their subtype", () => {
  const run = { type: "Run", sport_type: "Run" };
  assert.equal(mapStravaType(run), "Easy");
  assert.equal(mapStravaType({ ...run, workout_type: 1 }), "Race");
  assert.equal(mapStravaType({ ...run, sport_type: "TrailRun", workout_type: null }), "Trail");
  assert.equal(mapStravaType({ ...run, sport_type: "TrailRun", workout_type: 1 }), "Race");
});
