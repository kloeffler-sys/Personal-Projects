import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  getListLiftSessionsQueryKey, getListRunsQueryKey, getListTrainingActivitiesQueryKey,
  useListLiftSessions, useListRuns, useListTrainingActivities, type RaceEvent, type TrainingProfile,
} from "@workspace/api-client-react"
import { addDays } from "@workspace/planning"
import { ArrowUpRight, ChevronDown, ChevronRight, Compass } from "lucide-react"
import { Link } from "wouter"
import type { Progress } from "@/components/dashboard-progress"
import { Card } from "@/components/ui/card"
import { useTipPreferences } from "@/hooks/use-tip-preferences"
import { fetchPrebuiltTemplates, type TrainingPlan } from "@/lib/plans"
import { trainingTips, type TrainingTip } from "@/lib/training-tips"

type Props = {
  today: string
  profile: TrainingProfile
  plans: TrainingPlan[]
  events: RaceEvent[]
  logs: NonNullable<Progress["logs"]>
}

function Suggestion({ tip, dismiss }: { tip: TrainingTip; dismiss: () => void }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return <article aria-labelledby={id} className="flex min-w-0 flex-col px-4 pt-3 pb-1 text-sm sm:px-5">
    <h3 id={id} className="font-semibold">{tip.title}</h3>
    <p className="mt-1 leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{tip.text}</p>
    <div className="flex flex-wrap items-center gap-x-4 pt-1">
      <Link href={tip.action.href} className="inline-flex min-h-11 items-center gap-0.5 font-semibold text-action-selected hover:underline">
        {tip.action.label}<ChevronRight className="size-4" aria-hidden />
      </Link>
      {tip.secondary && <Link href={tip.secondary.href} className="inline-flex min-h-11 items-center font-medium text-action-selected hover:underline">
        {tip.secondary.label}
      </Link>}
      <button type="button" className="inline-flex min-h-11 items-center gap-1 font-medium hover:underline"
        aria-expanded={open} aria-controls={id + "-why"} onClick={() => setOpen(!open)}>
        Why?<ChevronDown className={open ? "size-4 rotate-180" : "size-4"} aria-hidden />
      </button>
      <button type="button" onClick={dismiss} className="ml-auto min-h-11 text-muted-foreground hover:text-foreground hover:underline">
        Not now
      </button>
    </div>
    <div hidden={!open} id={id + "-why"} className="mb-3 mt-1 rounded-lg bg-muted/50 p-3 leading-relaxed">
      <p>{tip.reason}</p>
      {tip.source && <a href={tip.source.href} target="_blank" rel="noopener noreferrer" className="mt-1 flex min-h-11 items-center gap-2 font-medium text-action-selected hover:underline">
        <span>{tip.source.title} ({tip.source.year})<span className="sr-only"> (opens in a new tab)</span></span>
        <ArrowUpRight className="size-4 shrink-0" aria-hidden />
      </a>}
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Suggestions only, not medical advice. If something hurts, get it checked.</p>
    </div>
  </article>
}

export function TrainingBuddy({ today, profile, plans, events, logs }: Props) {
  const [preferences, update] = useTipPreferences(profile.id, today)
  // The last seven days are already loaded for Today and At a glance. Only
  // fetch the preceding 28 days, independently of the dashboard's main stats.
  const range = { dateFrom: addDays(today, -34), dateTo: addDays(today, -7) }
  const options = { enabled: preferences.enabled, staleTime: 60_000, retry: false }
  const runs = useListRuns(range, { query: { ...options, queryKey: getListRunsQueryKey(range) } })
  const lifts = useListLiftSessions(range, { query: { ...options, queryKey: getListLiftSessionsQueryKey(range) } })
  const activities = useListTrainingActivities(range, { query: { ...options, queryKey: getListTrainingActivitiesQueryKey(range) } })
  const templates = useQuery({ ...options, queryKey: ["plansPrebuilt"], queryFn: fetchPrebuiltTemplates, staleTime: Infinity })
  const ready = preferences.enabled && runs.isSuccess && lifts.isSuccess && activities.isSuccess && templates.isSuccess
  const tips = ready ? trainingTips({
    today, profile, plans, events, templates: templates.data, runs: [...runs.data, ...logs.runs],
    lifts: [...lifts.data, ...logs.lifts], activities: [...activities.data, ...logs.activities],
  }, preferences.hidden) : []
  const hasTips = tips.length > 0
  const [undo, setUndo] = useState<string>()
  const undoButton = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const restored = useRef(false)
  useLayoutEffect(() => {
    if (undo) undoButton.current?.focus({ preventScroll: true })
    else if (restored.current) heading.current?.focus({ preventScroll: true })
    restored.current = false
  }, [undo])
  useEffect(() => {
    if (!undo) return
    const timer = window.setTimeout(() => {
      if (document.activeElement === undoButton.current) {
        const next = hasTips ? heading.current : document.getElementById("training-summary-heading")
        next?.focus({ preventScroll: true })
      }
      setUndo(undefined)
    }, 6000)
    return () => window.clearTimeout(timer)
  }, [undo, hasTips])

  if (!ready || (!hasTips && !undo)) return null

  function dismiss(tip: TrainingTip) {
    update({ ...preferences, hidden: { ...preferences.hidden, [tip.key]: tip.expires } })
    setUndo(tip.key)
  }
  function restore(key: string) {
    const hidden = { ...preferences.hidden }
    delete hidden[key]
    update({ ...preferences, hidden })
    restored.current = true
    setUndo(undefined)
  }

  return <Card role="region" aria-labelledby="training-buddy" className="overflow-hidden">
    <div className="flex min-h-12 items-center gap-2 px-4 sm:px-5">
      <Compass className="size-[18px] text-muted-foreground" aria-hidden />
      <h2 id="training-buddy" ref={heading} tabIndex={-1} className="font-semibold tracking-tight">Training buddy</h2>
      {undo && <div className="ml-auto flex items-center gap-2 text-xs">
        <span role="status" className="text-muted-foreground">Tip hidden</span>
        <button ref={undoButton} type="button" className="min-h-11 font-semibold text-action-selected hover:underline" onClick={() => restore(undo)}>Undo</button>
      </div>}
    </div>
    {!!tips.length && <div className={tips.length > 1 ? "grid divide-y border-t lg:grid-cols-2 lg:divide-x lg:divide-y-0" : "border-t"}>
      {tips.map(tip => <Suggestion key={tip.key} tip={tip} dismiss={() => dismiss(tip)} />)}
    </div>}
  </Card>
}
