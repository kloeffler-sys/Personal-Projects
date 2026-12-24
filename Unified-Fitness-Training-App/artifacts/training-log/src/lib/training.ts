// Workout dates are calendar days. Converting them to UTC can move a late
// evening workout into tomorrow, or show a saved date as yesterday.
export function localDateInput(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const day = String(now.getDate()).padStart(2, "0")
  return `${now.getFullYear()}-${month}-${day}`
}

export function trainingDate(day: string): Date {
  return new Date(`${day}T12:00:00`)
}

export const runTypes = ["Easy", "Tempo", "Interval", "Long Run", "Race", "Trail", "Other"]

type SetInput = { weightLbs: number | string; reps: number | string }

export function liftingVolume(exercises: { sets: SetInput[] }[]): number {
  let volume = 0
  for (const exercise of exercises) {
    for (const set of exercise.sets) {
      volume += (Number(set.weightLbs) || 0) * (Number(set.reps) || 0)
    }
  }
  return volume
}
