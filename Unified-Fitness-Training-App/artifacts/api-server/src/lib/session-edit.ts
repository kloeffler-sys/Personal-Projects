import { z } from "zod";

// Compare the exact millisecond ISO revision sent to the client, under a row
// lock. Database defaults can include microseconds which a JS Date cannot hold.
export const revision = z.string().datetime();
export const staleEdit = { error: "This workout changed since you opened it. Reload the saved version before editing again." };

export function nextRevision(previous: Date) {
  return new Date(Math.max(Date.now(), previous.getTime() + 1));
}

// Device imports encode a second duplicate key in the first line for matching
// account and file imports of the same recording. Keep it out of editable notes.
const deviceMarker = /^Imported from (?:Garmin|COROS) · \S+(?=\n|$)/;
export function preserveImport(previous: string | null, notes: string | null | undefined) {
  if (notes === undefined) return previous;
  const marker = previous?.match(deviceMarker)?.[0];
  if (!marker) return notes;
  const content = notes?.replace(deviceMarker, "").replace(/^\n/, "");
  return content ? marker + "\n" + content : marker;
}
