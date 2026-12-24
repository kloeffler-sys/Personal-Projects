import { trainingDate } from "./training.ts"

const dayOfMonth = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" })
const month = new Intl.DateTimeFormat("en-US", { month: "short" })

// The axis can omit the day on a multi-year chart. Keep the exact date in
// the tooltip and keyboard description so weeks in the same month differ.
export function shortDate(day: string, long = false) {
  return dayOfMonth.format(trainingDate(day)) + (long ? " '" + day.slice(2, 4) : "")
}

export function axisDate(day: string, long: boolean) {
  return long ? month.format(trainingDate(day)) + " '" + day.slice(2, 4) : shortDate(day)
}

// Only adjacent non-null points make a line segment. Zero is still data.
export function weekDot(values: readonly (number | null | undefined)[], index: number) {
  return values[index] != null && (values.length <= 52 || (values[index - 1] == null && values[index + 1] == null))
}
