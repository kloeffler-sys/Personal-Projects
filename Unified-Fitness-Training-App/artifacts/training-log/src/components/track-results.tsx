import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Check, Plus, Trash2, X } from "lucide-react"
import { listPerformances } from "@workspace/api-client-react"
import { formatTrack, parseTrack, trackEvent, trackEvents, trackGroups, trackSpeed, type TrackKey } from "@workspace/planning"
import { attemptLimit, blankAttempt, trackReferences, type Attempt } from "@/lib/track-entry"
import { localDateInput, trainingDate } from "@/lib/training"
import { cn } from "@/lib/utils"
import { caption, dialogStyle } from "@/workout/shared"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog"
import { TimingChoice, TrackInput } from "./track-input"

const bestDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })

export function TrackResults({ value, onChange }: { value: Attempt[]; onChange: (attempts: Attempt[]) => void }) {
  const today = localDateInput()
  const { data } = useQuery({
    queryKey: ["performances", today], queryFn: ({ signal }) => listPerformances({ today }, { signal }),
    refetchOnWindowFocus: false,
  })
  const references = useMemo(() => trackReferences(data ?? []), [data])
  const [picker, setPicker] = useState(false)
  const root = useRef<HTMLElement>(null)
  const focus = useRef<{ id: string; fromPicker: boolean } | null>(null)
  const events = [...new Set(value.map(a => a.event))]
  const full = value.length >= attemptLimit

  // A repeat can open before references are loaded. A saved choice, including
  // an explicit clear, must never be changed by a background refresh.
  useEffect(() => {
    if (!data || !value.some(a => a.timing === undefined)) return
    onChange(value.map(a => a.timing !== undefined ? a : { ...a, timing: references.get(a.event)?.timing ?? null }))
  }, [data, value, references, onChange])

  function focusAttempt() {
    if (!focus.current) return
    const row = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-attempt]") ?? [])
      .find(element => element.dataset.attempt === focus.current?.id)
    row?.querySelector("input")?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: "center" })
    focus.current = null
  }
  useLayoutEffect(() => {
    if (!focus.current?.fromPicker) focusAttempt()
  }, [value])

  function add(event: TrackKey, fromPicker: boolean) {
    const existing = value.filter(a => a.event === event)
    let next = existing[0]
    if (!fromPicker || !existing.length) {
      const last = existing.at(-1)
      const timing = last ? last.timing : data ? references.get(event)?.timing ?? null : undefined
      next = blankAttempt(event, timing)
      const attempts = value.slice()
      attempts.splice(last ? value.indexOf(last) + 1 : value.length, 0, next)
      onChange(attempts)
    }
    focus.current = { id: next.id, fromPicker }
    setPicker(false)
  }

  return <section ref={root} aria-label="Results" className="min-w-0 space-y-3">
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-semibold">Results</h2>
      <Button type="button" variant="outline" className="h-11 gap-1.5 rounded-xl px-3 text-primary"
        onClick={() => setPicker(true)}><Plus className="size-4" />Add event</Button>
    </div>
    {events.map(event => {
      const { label, metric } = trackEvent(event)!
      const rows = value.filter(attempt => attempt.event === event)
      const best = references.get(event)
      const timing = rows[0].timing ?? null
      const mixed = rows.some(a => (a.timing ?? null) !== timing)
      return <section key={event} aria-label={label} className="min-w-0 space-y-2 rounded-xl border bg-muted/30 p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-semibold">{label}</h3>
            {best && <p className="text-xs text-muted-foreground">
              Best <strong className="font-mono tabular-nums text-foreground">{formatTrack(event, best.value)}</strong>
              {" · "}<time dateTime={best.date}>{bestDate.format(trainingDate(best.date))}</time>
            </p>}
          </div>
          <Button type="button" aria-label={"Remove " + label + " event"} variant="ghost" size="icon"
            className="-mr-1 size-11 shrink-0 text-muted-foreground hover:text-destructive"
            onClick={() => onChange(value.filter(a => a.event !== event))}><Trash2 className="size-4" /></Button>
        </div>
        {metric === "time" && <TimingChoice value={mixed ? null : timing}
          onChange={choice => onChange(value.map(a => a.event === event ? { ...a, timing: choice } : a))} />}
        {rows.map((row, index) => {
          const result = parseTrack(event, row).value
          const speed = result && trackSpeed(event, result)
          const name = label + " attempt " + (index + 1)
          return <div key={row.id} data-attempt={row.id} className="flex min-w-0 items-start gap-2">
            <span className="min-w-4 pt-3 text-center font-mono text-sm tabular-nums text-muted-foreground">{index + 1}</span>
            <div className="min-w-0 flex-1">
              <TrackInput event={event} value={row} label={name}
                onChange={text => onChange(value.map(a => a.id === row.id ? { ...a, ...text } : a))} />
              {mixed && row.timing && <span className="text-xs">{row.timing === "hand" ? "Hand timed" : "Gates"}</span>}
            </div>
            {speed && <span className="pt-3 font-mono text-xs tabular-nums text-muted-foreground">{speed}</span>}
            <Button type="button" variant="ghost" size="icon" aria-label={"Remove " + name}
              className="-mr-1 size-11 shrink-0 text-muted-foreground hover:text-destructive"
              onClick={() => onChange(value.filter(a => a.id !== row.id))}><X className="size-4" /></Button>
          </div>
        })}
        <Button type="button" disabled={full} variant="ghost" className="h-11 gap-1.5 px-2 text-primary hover:bg-primary/10 hover:text-action-selected"
          onClick={() => add(event, false)}><Plus className="size-4" />Add attempt</Button>
      </section>
    })}
    {full && <p role="status" className="text-sm text-muted-foreground">100 attempts maximum per session.</p>}
    <Dialog open={picker} onOpenChange={setPicker}>
      <DialogContent aria-describedby={undefined} className={dialogStyle} onCloseAutoFocus={e => {
        if (focus.current?.fromPicker) {
          e.preventDefault()
          focusAttempt()
        }
      }}>
        <DialogTitle>Add event</DialogTitle>
        {trackGroups.map(group => <div key={group}>
          <h3 className={cn(caption, "mb-2")}>{group}</h3>
          <div className="grid grid-cols-2 gap-2">
            {trackEvents.filter(event => event.group === group).map(({ key, label }) => {
              const selected = events.includes(key)
              return <Button key={key} type="button" variant="outline" disabled={full && !selected}
                className={cn("h-auto min-h-11 whitespace-normal rounded-xl px-2", selected && "border-primary text-primary")}
                onClick={() => add(key, true)}>
                {selected && <Check aria-hidden className="mr-1 size-4 shrink-0" />}{label}
              </Button>
            })}
          </div>
        </div>)}
      </DialogContent>
    </Dialog>
  </section>
}
