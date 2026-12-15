import { z } from "zod";

// Keep calendar days as strings. PostgreSQL dates have no year zero.
export const workoutDate = z.string().date().refine((date) => !date.startsWith("0000-"));
