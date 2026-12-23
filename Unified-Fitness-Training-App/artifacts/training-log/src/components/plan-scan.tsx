import { useEffect, useMemo, useRef, useState } from "react"
import { FileUp, LoaderCircle, ScanLine } from "lucide-react"
import { useGetTrainingProfile } from "@workspace/api-client-react"
import { sportsLabel } from "@workspace/planning"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { maxPlanText, parsePlanText, planFeedback, type PlanScanSuggestion, type ScannedSession } from "@/lib/plan-scan"
import { sportNames } from "@/workout/model"

export type { PlanScanSuggestion } from "@/lib/plan-scan"

type PlanScanProps = { onApply: (suggestion: PlanScanSuggestion) => void }

export function PlanScan({ onApply }: PlanScanProps) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-2">
          <ScanLine className="size-4" /> Scan plan
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[calc(100%-2rem)] max-w-2xl grid-cols-1 rounded-2xl bg-card p-4 sm:rounded-2xl sm:p-6">
        <DialogHeader className="pr-5 text-left">
          <DialogTitle>Review a training plan</DialogTitle>
          <DialogDescription>
            Scan a file or paste your coach’s plan. The document stays on this device. Only the fields you review below go into your draft.
          </DialogDescription>
        </DialogHeader>
        {open && <ScanReview onApply={(suggestion) => { onApply(suggestion); setOpen(false) }} />}
      </DialogContent>
    </Dialog>
  )
}

const sessionKey = (session: ScannedSession) => [session.date, session.time, session.title].join("|")

function ScanReview({ onApply }: PlanScanProps) {
  const { data: profile } = useGetTrainingProfile()
  const controller = useRef<AbortController | null>(null)
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const [usedOcr, setUsedOcr] = useState(false)
  const [text, setText] = useState("")
  const [anchor, setAnchor] = useState("")
  const [notes, setNotes] = useState("")
  const [excluded, setExcluded] = useState(new Set<string>())
  const plan = useMemo(() => parsePlanText(text, anchor), [text, anchor])
  const sessions = plan.sessions.filter((s) => !excluded.has(sessionKey(s)))
  const tips = planFeedback(sessions, plan.focusAreas, profile)
  const invalidDates = Boolean(plan.startDate && plan.targetDate && plan.startDate > plan.targetDate)
  const hasFields = Boolean(plan.name || plan.startDate || plan.targetDate || plan.focusAreas.length || sessions.length || notes.trim())

  useEffect(() => () => controller.current?.abort(), [])

  async function readFile(file: File) {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setError("")
    setStatus("Opening file…")
    try {
      const { readPlanDocument } = await import("@/lib/plan-document")
      request.signal.throwIfAborted()
      const result = await readPlanDocument(file, request.signal, setStatus)
      request.signal.throwIfAborted()
      setText(result.text)
      setUsedOcr(result.usedOcr)
      setExcluded(new Set())
      setAnchor("")
      setNotes("")
    } catch (err) {
      if (!request.signal.aborted) {
        setError(err instanceof Error && err.name === "DocumentError" ? err.message : "Couldn’t open this document. Try a smaller, unlocked file or paste the plan below.")
      }
    } finally {
      if (!request.signal.aborted) setStatus("")
    }
  }

  function apply() {
    onApply({
      name: plan.name || undefined,
      startDate: plan.startDate,
      targetDate: plan.targetDate,
      focusAreas: plan.focusAreas.length ? plan.focusAreas : undefined,
      notes: notes.trim() || undefined,
      sessions,
    })
  }

  return (
    <>
      <div className="space-y-2">
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed p-3 hover:bg-muted/40 focus-within:ring-2 focus-within:ring-ring">
          {status ? <LoaderCircle className="size-5 shrink-0 animate-spin text-primary" /> : <FileUp className="size-5 shrink-0 text-primary" />}
          <span className="min-w-0">
            <span role="status" className="block text-sm font-semibold">{status || "Choose a plan document"}</span>
            <span className="block text-xs text-muted-foreground">PDF up to 15 pages, JPG, PNG, WebP, TXT or CSV · 12 MB max · Printed English</span>
          </span>
          <input className="sr-only" type="file" aria-label="Plan document" disabled={Boolean(status)}
            accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.md,.csv,.tsv"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (file) void readFile(file)
            }} />
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>

      <div className="space-y-1.5">
        <label className="text-sm font-medium" htmlFor="scan-text">Plan text</label>
        <Textarea id="scan-text" value={text} disabled={Boolean(status)} maxLength={maxPlanText}
          onChange={(e) => { setText(e.target.value); setError("") }}
          className="min-h-32 text-sm" spellCheck={false}
          placeholder={"Spring base\n2027-03-01 07:00 Easy run 30 min\n2027-03-03 Strength 45 min"} />
        <p className="text-xs text-muted-foreground">
          {usedOcr && "Check the scanned text for misread dates and numbers. "}
          Edit here to update the preview. Use one session per line, with YYYY-MM-DD, M/D/YYYY, a weekday or Day 1.
        </p>
      </div>

      {text.trim() && <>
        {plan.relative && (
          <label className="grid gap-1.5 text-sm font-medium">
            First day of week 1
            <Input type="date" aria-label="First day of week 1" value={anchor || plan.dayOne || ""}
              onChange={(e) => setAnchor(e.target.value)} />
            <span className="text-xs font-normal text-muted-foreground">Weekday and Day 1 entries count from this date. Use “Week 2” on a new line to start the next week.</span>
          </label>
        )}
        <section aria-label="Plan preview" className="min-w-0 space-y-2 rounded-xl border bg-muted/25 p-3">
          <div className="flex items-start justify-between gap-2">
            <h3 className="min-w-0 break-words text-sm font-semibold">{plan.name || "Plan preview"}</h3>
            <span className="shrink-0 text-xs font-medium text-primary">{sessions.length} selected</span>
          </div>
          {(plan.startDate || plan.targetDate) && <p className="text-xs">{plan.startDate || "Start open"} → {plan.targetDate || "Target open"}</p>}
          {invalidDates && <p role="alert" className="text-xs text-destructive">Correct the dates above so the target follows the start.</p>}
          {plan.focusAreas.length > 0 && <p className="text-xs text-muted-foreground">{plan.focusAreas.join(" · ")}</p>}
          {plan.sessions.length > 0 ? (
            <ul className="max-h-52 divide-y overflow-y-auto rounded-lg border bg-background px-3">
              {plan.sessions.map((session) => {
                const id = sessionKey(session)
                return (
                  <li key={id}>
                    <label className="flex cursor-pointer items-start gap-2.5 py-2">
                      <input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={!excluded.has(id)}
                        onChange={(e) => {
                          const next = new Set(excluded)
                          if (e.target.checked) next.delete(id)
                          else next.add(id)
                          setExcluded(next)
                        }} />
                      <span className="min-w-0">
                        <span className="block break-words text-sm">{session.title}</span>
                        <span className="block text-xs text-muted-foreground">
                          {session.date}{session.time && " · " + session.time} · {session.sport === "sports" ? sportsLabel(session) : sportNames[session.sport]} · {session.durationMinutes ? session.durationMinutes + " min" : "Duration open"}
                        </span>
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          ) : <p className="text-xs text-muted-foreground">No dated sessions recognized yet. Try “2027-03-01 Easy run 30 min” or enter the first day for a weekly schedule.</p>}
          {plan.skipped > 0 && <p className="text-xs text-muted-foreground">{plan.skipped} possible {plan.skipped === 1 ? "session was" : "sessions were"} skipped. Check dates, duplicates and rows with multiple activities.</p>}
        </section>

        {tips.length > 0 && (
          <section aria-label="Plan checks" className="space-y-1.5">
            <h3 className="text-sm font-medium">Plan checks</h3>
            <p className="text-xs text-muted-foreground">Simple rules based on your selection{profile ? " and training profile" : ""}.</p>
            {tips.map((tip) => <p key={tip} className="text-sm">{tip}</p>)}
          </section>
        )}
        <label className="grid gap-1.5 text-sm font-medium">
          Plan notes (optional)
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-16 text-sm font-normal" maxLength={500}
            placeholder="Write a short summary to keep with this plan." />
        </label>
        <p className="text-xs text-muted-foreground">
          Only dates in the next month, or the first month of a future plan, can be added. Later sessions are for review. You’ll still be able to edit your draft.
        </p>
        <Button type="button" onClick={apply} disabled={Boolean(status) || invalidDates || !hasFields}>Use in custom plan</Button>
      </>}
    </>
  )
}
