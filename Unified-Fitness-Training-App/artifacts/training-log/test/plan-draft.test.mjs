import assert from "node:assert/strict"
import test from "node:test"
import { programmingWindow } from "@workspace/planning"
import { draftKey, hasEditsOutsideWindow, planRevision } from "../src/lib/plan-draft.ts"

const fields = { name: "Spring", notes: "", cadence: { interval: "weeks", weeks: 2 } }
const workout = {
  id: "c7ad44ef-bc33-4f87-870c-22826e9bf292", date: "2027-03-15",
  sport: "run", title: "Hill repeats", status: "planned",
}
function saved(revision, session = workout) {
  return {
    id: 42, updatedAt: "2027-03-08T08:00:0" + revision + ".000Z",
    programming: { ...fields.cadence, sessions: [session] },
  }
}

test("the first save establishes a clean baseline and subsequent edits use each returned revision", () => {
  const blank = planRevision(undefined, fields)
  assert.equal(blank.loadedDraft, draftKey(fields, []))
  assert.notEqual(blank.loadedDraft, draftKey(fields, [workout]))
  let revision = planRevision(saved(1), fields)
  for (const i of [1, 2]) {
    const { plan, original, loadedDraft } = revision
    assert.equal(plan.id, 42)
    assert.equal(plan.updatedAt, saved(i).updatedAt)
    assert.ok(!("status" in original[0]))
    assert.equal(loadedDraft, draftKey(fields, original))
    assert.notEqual(loadedDraft, draftKey({ ...fields, notes: "Build endurance" }, original))
    const edited = { ...original[0], title: "Session " + i }
    assert.notEqual(loadedDraft, draftKey(fields, [edited]))
    revision = planRevision(saved(i + 1, { ...edited, status: "planned" }), fields)
    assert.equal(revision.loadedDraft, draftKey(fields, revision.original))
    assert.equal(revision.original[0].title, edited.title)
  }
})

test("narrowing the window after save allows unchanged later sessions but detects edits or deletions", () => {
  const { original } = planRevision(saved(1), fields)
  const { contains } = programmingWindow("2027-03-08", "2027-04-30", "2027-03-08", { interval: "weeks", weeks: 1 })
  assert.ok(!contains(workout.date))
  const earlier = { ...original[0], date: "2027-03-12" }
  assert.equal(hasEditsOutsideWindow(original, [earlier, ...original], contains), false)
  assert.equal(hasEditsOutsideWindow(original, [{ ...original[0], title: "Changed" }], contains), true)
  assert.equal(hasEditsOutsideWindow(original, [earlier], contains), true)
})
