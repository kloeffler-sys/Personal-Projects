import type { PreviousLiftExercise } from "@workspace/api-client-react"
import { keyFor, setIssue, type WorkoutExercise, type WorkoutSet } from "./model.ts"

type Issue = { kind: "issue"; message: string }
type SetRequest = {
  kind: "set"
  name: string
  count: number
  weight?: string
  reps?: string
  rpe?: string
}
type ReadSet = SetRequest | { kind: "repeat" } | Issue
const issue = (message: string): Issue => ({ kind: "issue", message })
const unsure = issue("I'm not sure which number is which. Try '185 for 5'.")
const tryAgain = issue("Try '185 for 5', '8 reps' or 'done'.")

const small = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ")
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ")
const numberWords = new Set([...small, ...tens, "hundred", "point"])
const digits = small.slice(0, 10)
const digit = (word: string) => digits.indexOf(word)

function underHundred(words: string[]) {
  if (words.length === 1 && small.includes(words[0])) return small.indexOf(words[0])
  const tensIndex = tens.indexOf(words[0])
  if (tensIndex === -1 || words.length > 2) return
  if (words.length === 2 && digit(words[1]) < 1) return
  return (tensIndex + 2) * 10 + (words.length === 2 ? digit(words[1]) : 0)
}

// Consume the entire number phrase. In particular, stray units or a second
// number cannot silently turn into a different weight.
function wholeNumber(words: string[]) {
  const first = digit(words[0])
  if (first > 0 && words[1] === "hundred") {
    if (words.length === 2) return first * 100
    const rest = underHundred(words.slice(words[2] === "and" ? 3 : 2))
    if (rest != null) return first * 100 + rest
  }
  const suffix = underHundred(words.slice(1))
  if (first > 0 && suffix != null && suffix >= 10) return first * 100 + suffix
  return underHundred(words)
}

function numbers(tokens: string[]) {
  const output: string[] = []
  for (let i = 0; i < tokens.length;) {
    const word = tokens[i++]
    if (!numberWords.has(word) && !/^\d+$/.test(word)) {
      output.push(word)
      continue
    }
    let value = word
    if (numberWords.has(word)) {
      const start = i - 1
      while ((numberWords.has(tokens[i]) && tokens[i] !== "point") ||
        (tokens[i] === "and" && tokens[i - 1] === "hundred")) i++
      const n = wholeNumber(tokens.slice(start, i))
      if (n == null) return
      value = String(n)
    }
    if (tokens[i] === "point") {
      i++
      let decimal = ""
      while (digit(tokens[i]) >= 0 || /^\d+$/.test(tokens[i])) {
        decimal += digit(tokens[i]) >= 0 ? digit(tokens[i]) : tokens[i]
        i++
      }
      if (!decimal) return
      value += "." + decimal
    }
    output.push(value)
  }
  return output
}

export function readSpokenSet(text: string): ReadSet {
  const cleaned = keyFor(text)
    .replace(/(\d)\s*[x×]\s*(?=\d)/g, "$1 x ")
    .replace(/(\d)(?=[a-z])|([a-z])(?=\d)/g, "$1$2 ")
    .replace(/\b(?:um+|uh+|ok(?:ay)?|please)\b/g, " ")
    .replace(/(?<=\d),(?=\d{3}\b)/g, "")
    .replace(/[?!,;:“”"()]+|\.(?!\d)/g, " ")
    .replace(/\b([a-z]+)-(?=[a-z])/g, (match, word) => numberWords.has(word) ? word + " " : match)
    .replace(/\bbody\s+weight\b/g, "bodyweight")
    .replace(/\br\s+p\s+e\b/g, "rpe")
    .replace(/\b(?:pounds?|lbs?)\b/g, "lb")
    .replace(/\brep\b/g, "reps")
    .trim()
  if (/\b(?:kgs?|kilos?|kilograms?)\b/.test(cleaned)) return issue("Weights are in pounds here.")
  if (/\b(?:minus|negative)\b|-(?![a-z])|\+/.test(cleaned)) return unsure
  if (cleaned === "same again") return { kind: "repeat" }
  const tokens = numbers(cleaned.split(/\s+/))
  if (!tokens) return unsure
  const start = tokens.findIndex(t => /\d/.test(t) || t === "bodyweight" || t === "done")
  if (start < 0) return tryAgain
  const name = tokens.slice(0, start).join(" ")
  if (name && (name.length > 100 || !/^\p{L}[\p{L}\p{M}'’ -]*$/u.test(name) ||
    /\b(?:sets?|reps|lb|rpe|at|for|of|by|x|same|again)\b/.test(name))) return tryAgain
  const phrase = tokens.slice(start).join(" ")
  const effort = phrase.match(/ rpe (\d+(?:\.\d+)?)$/)
  const command = effort ? phrase.slice(0, effort.index) : phrase

  function set(weight?: string, reps?: string, count = "1"): ReadSet {
    if (!/^\d+$/.test(count) || +count < 1 || +count > 10) return issue("Log 1 to 10 sets at a time.")
    const rpe = effort?.[1]
    if (weight === "bodyweight") weight = "0"
    // Missing values are resolved against the target row in the placement step.
    const error = setIssue({ id: "", done: false, weight: weight ?? "0", reps: reps ?? "1", rpe: rpe ?? "" })
    return error ? issue(error) : { kind: "set", name, count: Number(count), weight, reps, rpe }
  }

  if (command === "done") return set()
  let parts = command.match(/^(\d+) (?:sets? of|by|x) (\d+)(?: reps)? at (\d+(?:\.\d+)?|bodyweight)(?: lb)?$/)
  if (parts) return set(parts[3], parts[2], parts[1])
  parts = command.match(/^(\d+) reps(?: at (\d+(?:\.\d+)?|bodyweight)(?: lb)?)?$/)
  if (parts) return set(parts[2], parts[1])
  parts = command.match(/^(\d+(?:\.\d+)?|bodyweight)( lb)? (for|x|by) (\d+)(?: reps)?$/)
  if (parts) {
    if (parts[3] !== "for" && Number(parts[1]) <= 10 && !parts[2])
      return issue("What weight did you use? Try '5 by 5 at 185'.")
    return set(parts[1], parts[4])
  }
  parts = command.match(/^(\d+(?:\.\d+)? lb|bodyweight) (\d+) reps$/)
  if (parts) return set(parts[1].replace(" lb", ""), parts[2])
  return (command.match(/\d+(?:\.\d+)?/g)?.length ?? 0) >= 2 ? unsure : tryAgain
}

const abbreviations = new Map([
  ["db", "dumbbell"], ["bb", "barbell"], ["ohp", "overhead press"], ["rdl", "romanian deadlift"],
])
function words(name: string) {
  return keyFor(name).replace(/['’]/g, "").split(/[\s-]+/).flatMap(token => {
    const singular = token.replace(/([^s])s$/, "$1")
    return (abbreviations.get(singular) ?? singular).split(" ")
  })
}

function matchNames(query: string, names: string[]) {
  const catalogue = new Map(names.map(name => [keyFor(name), name]))
  const exact = catalogue.get(keyFor(query))
  if (exact) return [exact]
  const wanted = words(query)
  return [...catalogue.values()].filter(name => {
    const available = words(name)
    return wanted.every(word => available.includes(word))
  }).slice(0, 4)
}

// Keep manual and spoken checks in completion order. An empty prior order
// reconstructs the documented exercise/row order after a draft reload.
export function checkedOrder(previous: string[], exercises: WorkoutExercise[]) {
  const done = new Set(exercises.flatMap(ex => ex.sets.filter(s => s.done).map(s => s.id)))
  const kept = previous.filter(id => done.delete(id))
  return [...kept, ...done]
}

type Context = {
  exercises: WorkoutExercise[]
  order?: string[]
  names?: string[]
  history?: PreviousLiftExercise[]
  choice?: string
}
export type SetChange = {
  kind: "ready"
  exercises: WorkoutExercise[]
  newName?: string
  preview: string
  logged: string
}
type Placement = Issue | { kind: "choose"; matches: string[] } | SetChange

export function placeSpokenSet(input: ReadSet, context: Context): Placement {
  if (input.kind === "issue") return input
  const { exercises, order = [], names = [], history = [], choice } = context
  const lastId = checkedOrder(order, exercises).at(-1)
  const current = exercises.find(ex => ex.sets.some(s => s.id === lastId)) ?? exercises[0]
  const last = current?.sets.find(s => s.id === lastId)
  if (input.kind === "repeat" && !last) return issue("Log a set first, then say 'same again'.")
  const request = input.kind === "repeat"
    ? { name: current.name, count: 1, weight: last?.weight, reps: last?.reps, rpe: undefined } : input

  // IDs are local to the draft. Make previews repeatable without touching
  // storage or consuming random IDs on every keypress.
  const ids = new Set(exercises.flatMap(ex => [ex.id, ...ex.sets.map(set => set.id)]))
  let serial = ids.size
  function id() {
    while (ids.has("spoken-" + serial)) serial++
    return "spoken-" + serial++
  }
  const blank = (weight = "", reps = ""): WorkoutSet => ({ id: id(), weight, reps, rpe: "", done: false })

  let target = current
  let newName: string | undefined
  if (request.name) {
    const local = matchNames(request.name, exercises.map(ex => ex.name))
    const matches = local.length ? local : matchNames(request.name, [...names, ...history.map(item => item.exerciseName)])
    if (matches.length > 1 && (!choice || !matches.includes(choice))) return { kind: "choose", matches }
    if (!matches.length) newName = request.name[0].toUpperCase() + request.name.slice(1)
    const name = newName ?? (matches.length === 1 ? matches[0] : choice!)
    const blocks = exercises.filter(ex => keyFor(ex.name) === keyFor(name))
    if (blocks.length) {
      target = blocks.find(ex => ex.sets.some(s => !s.done)) ?? blocks[blocks.length - 1]
    } else {
      const previous = history.find(item => keyFor(item.exerciseName) === keyFor(name))
      target = { id: id(), name, sets: previous?.sets.map(s => blank(String(s.weightLbs ?? ""), String(s.reps))) ?? [] }
    }
  } else {
    if (!current) return issue("Name the exercise first. Try 'bench 185 for 5'.")
    if (current.sets.every(s => s.done)) {
      const next = exercises.slice(exercises.indexOf(current) + 1).find(ex => ex.sets.every(s => !s.done))
      if (next) target = next
    }
  }

  const sets = [...target.sets]
  const filled: number[] = []
  const efforts: string[] = []
  for (let i = 0; i < request.count; i++) {
    let index = sets.findIndex(s => !s.done)
    if (index < 0) index = sets.length
    const row = sets[index] ?? blank()
    const done = {
      ...row, done: true, weight: request.weight ?? row.weight,
      reps: request.reps ?? row.reps, rpe: request.rpe ?? row.rpe,
    }
    if (!done.weight && !done.reps) return issue("Enter the weight and reps for this set.")
    if (!done.weight) return issue("Enter the weight for this set, or say 'bodyweight'.")
    if (!done.reps) return issue("Enter the reps for this set.")
    const error = setIssue(done)
    if (error) return issue(error)
    sets[index] = done
    filled.push(index + 1)
    efforts.push(done.rpe)
  }
  const next = { ...target, sets }
  const consecutive = filled.at(-1) === filled[0] + filled.length - 1
  const range = filled.length === 1 ? "Set " + filled[0] : "Sets " +
    (consecutive ? filled[0] + "–" + filled.at(-1) : filled.join(", "))
  const first = sets[filled[0] - 1]
  const effort = efforts.every(value => value === first.rpe) ? first.rpe : efforts.map(value => value || "–").join(" / ")
  const values = first.weight + " lb × " + first.reps + (effort ? " · RPE " + effort : "")
  return {
    kind: "ready", newName,
    exercises: exercises.includes(target) ? exercises.map(ex => ex === target ? next : ex) : [...exercises, next],
    preview: [target.name, range, values].join(" · "),
    logged: "Logged " + target.name + ", " + range.toLowerCase() + ", " + values,
  }
}

export type SetUndo = { before: WorkoutExercise[]; change: SetChange }
export function availableUndo(entry: SetUndo | undefined, exercises: WorkoutExercise[]) {
  return entry?.change.exercises === exercises ? entry.before : undefined
}
