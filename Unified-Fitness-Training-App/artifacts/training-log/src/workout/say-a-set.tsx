import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { Check, Keyboard, Undo2, X } from "lucide-react"
import {
  getGetExerciseNamesQueryKey, getGetPreviousLiftSetsQueryKey, useGetExerciseNames, useGetPreviousLiftSets,
} from "@workspace/api-client-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import type { Workout } from "./model"
import { availableUndo, checkedOrder, placeSpokenSet, readSpokenSet, type SetUndo } from "./spoken-set"

function Announcement({ message }: { message: string }) {
  const [spoken, setSpoken] = useState("")
  useEffect(() => {
    const timer = window.setTimeout(() => setSpoken(message), 400)
    return () => window.clearTimeout(timer)
  }, [message])
  return <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">{spoken}</span>
}

export function SayASet({ workout, update }: { workout: Workout; update: (next: Workout) => void }) {
  const { exercises, date } = workout
  const [order, setOrder] = useState(() => checkedOrder([], exercises))
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [choice, setChoice] = useState<string>()
  const [undo, setUndo] = useState<SetUndo>()
  const [undone, setUndone] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const submitted = useRef(false)
  const names = useGetExerciseNames({ query: { queryKey: getGetExerciseNamesQueryKey(), enabled: open } })
  // StrengthLog already requests this history, including when the box is closed.
  const history = useGetPreviousLiftSets({ date }, { query: {
    queryKey: getGetPreviousLiftSetsQueryKey({ date }), enabled: false,
  } })
  useLayoutEffect(() => {
    setOrder(previous => checkedOrder(previous, exercises))
  }, [exercises])

  function toggle(show: boolean) {
    // iOS needs focus in the original tap, before yielding to the event loop.
    flushSync(() => setOpen(show))
    if (show) field.current?.focus()
    else trigger.current?.focus()
  }

  if (!open) return <Button ref={trigger} variant="outline" aria-expanded={false}
    className="h-11 w-full gap-2 rounded-xl font-semibold text-action-selected" onClick={() => toggle(true)}>
    <Keyboard className="size-4" aria-hidden />Say a set
  </Button>

  const fullList = !!names.data && !!history.data
  const result = text.trim() ? placeSpokenSet(readSpokenSet(text), {
    exercises, order, choice, names: fullList ? names.data : [], history: fullList ? history.data : [],
  }) : null
  const before = availableUndo(undo, exercises)
  const newName = result?.kind === "ready" && result.newName
  const offer = newName ? "Add '" + newName + "' as a new exercise" : ""
  const offline = newName && !fullList ? "The full exercise list isn't available. Only this workout was checked." : ""
  const help = !workout.usedSayASet ? "Type a set, or tap the microphone on your keyboard and say 'bench 185 for 5'." : ""
  const message = result?.kind === "issue" ? result.message
    : result?.kind === "choose" ? "Which exercise?"
    : result?.kind === "ready" ? result.preview
    : before ? undo!.change.logged : undone ? "Entry undone." : help

  function submit() {
    if (submitted.current || result?.kind !== "ready") return
    submitted.current = true
    setUndo({ before: exercises, change: result })
    setChoice(undefined)
    setText("")
    update({ ...workout, usedSayASet: true, exercises: result.exercises })
    field.current?.focus()
  }

  return <form className="mt-3 border-t pt-1" onSubmit={event => {
    event.preventDefault()
    submit()
  }} onKeyDown={event => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Escape") { event.preventDefault(); toggle(false) }
    if (event.key === "Enter" && event.repeat) event.preventDefault()
  }}>
    <div className="flex items-center justify-between">
      <label htmlFor="spoken-set" className="flex flex-1 items-center gap-2 text-sm font-semibold">
        <Keyboard aria-hidden className="size-4 text-action-selected" />Say a set
      </label>
      {before && <Button type="button" variant="ghost" className="h-11 gap-1 px-2 text-action-selected"
        onClick={() => {
          update({ ...workout, exercises: before })
          setUndo(undefined)
          setUndone(true)
          field.current?.focus()
        }}><Undo2 className="size-4" aria-hidden />Undo</Button>}
      <Button type="button" variant="ghost" className="size-11 px-0" aria-label="Close Say a set"
        onClick={() => toggle(false)}><X aria-hidden className="size-4" /></Button>
    </div>
    <div className="flex items-center gap-2">
      <Input id="spoken-set" type="text" enterKeyHint="done" autoComplete="off" autoCorrect="off" maxLength={240}
        placeholder="bench 185 for 5" className="h-11 min-w-0 rounded-xl bg-background text-base"
        aria-invalid={result?.kind === "issue"} aria-describedby={!result && !before && help ? "set-description" : undefined}
        ref={field} value={text} onChange={event => {
          submitted.current = false
          setChoice(undefined)
          setUndone(false)
          setText(event.target.value)
        }} />
      <Button type="submit" className="h-11 shrink-0 rounded-xl px-3 font-semibold" disabled={result?.kind !== "ready"}>
        {newName ? "Add and log" : "Log set"}
      </Button>
    </div>
    <div id="set-description" className="mt-2 break-words text-sm leading-snug">
      {offline && <p className="mb-1 text-muted-foreground">{offline}</p>}
      {offer && <p className="mb-1 font-medium">{offer}</p>}
      <p className={cn(!result && !before && "text-muted-foreground",
        !result && before && "text-success-foreground",
        result?.kind === "ready" && "font-medium")}>
        {!result && before && <Check aria-hidden className="mr-1 inline size-4" />}{message}
      </p>
    </div>
    {result?.kind === "choose" && <div className="mt-2 flex flex-wrap gap-2">{result.matches.map(name =>
      <Button type="button" key={name} variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal break-words px-3"
        onClick={() => { setChoice(name); field.current?.focus() }}>{name}</Button>)}</div>}
    <Announcement message={[offline, offer, message].filter(Boolean).join(" ")} />
  </form>
}
