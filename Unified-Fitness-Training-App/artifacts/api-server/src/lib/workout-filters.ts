import { z } from "zod";

// URL values arrive as strings. The generated boolean coercion treats "false" as true.
export const competitionFilter = z.enum(["true", "false"]).transform(value => value === "true").optional();
