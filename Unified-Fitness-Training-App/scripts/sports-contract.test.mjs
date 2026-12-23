import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { sportTypes, sportSessions } from "../lib/planning/src/index.ts";
import { SportType, SportSession } from "../lib/api-client-react/src/generated/api.schemas.ts";

test("OpenAPI and the generated client use the same sports and sessions as planning", async () => {
  const spec = await readFile(new URL("../lib/api-spec/openapi.yaml", import.meta.url), "utf8");
  for (const [name, generated, values] of [
    ["SportType", SportType, sportTypes.map(sport => sport.value)],
    ["SportSession", SportSession, sportSessions],
  ]) {
    // Check the inline enum in the spec too, even if codegen hasn't been rerun.
    const schema = spec.split("    " + name + ":\n")[1]?.split("\n\n")[0];
    const items = schema?.match(/enum: \[([^\]]+)\]/)?.[1];
    assert.deepEqual(items?.split(",").map(value => value.trim()), values, name);
    assert.deepEqual(Object.values(generated), values, "generated " + name);
  }
});
