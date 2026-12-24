import { useState } from "react"
import { Link } from "wouter"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { getGetRunQueryKey, updateRun, type Run } from "@workspace/api-client-react"
import type { DetectedRepeat, WorkoutDetection } from "@workspace/devices"
import { runTypes } from "@/lib/training"
import { invalidateTraining } from "@/lib/invalidate-training"
import { unitsFor } from "@/lib/recording-plot"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { cn } from "@/lib/utils"
import { panel, selectStyle } from "@/workout/shared"
import { Button } from "@/components/ui/button"
import { ChevronDown } from "lucide-react"

const clock = (n: number) => formatWorkoutDuration(Math.round(n))
const action = "min-h-10 font-semibold text-action-selected hover:underline"
const average = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length
const speed = (r: DetectedRepeat) => (r.distance ? r.distance / r.duration : 0)

function summary({ pattern, repeats, blocks, easyPercent, sport }: WorkoutDetection) {
  if (pattern === "Varied pace") return repeats.length + " faster stretches of different lengths"
  if (repeats.length) {
    const recovery = repeats.flatMap((r) => (r.recovery != null ? [r.recovery] : []))
    return (
      repeats.length +
      " repeats, about " +
      clock(average(repeats.map((r) => r.duration))) +
      " each" +
      (recovery.length ? ", " + clock(average(recovery)) + " recovery" : "")
    )
  }
  if (blocks.length)
    return (
      (blocks.length > 1 ? blocks.length + " × " : "") +
      Math.round(average(blocks.map((b) => b.duration)) / 60) +
      " min at 85–94% of your max"
    )
  if (easyPercent != null)
    return (
      easyPercent +
      "% of the " +
      (sport === "run" ? "run" : sport === "cycling" ? "ride" : "row") +
      " below 80% of your max"
    )
  return ""
}

function TypeChoice({ run, detection }: { run: Run; detection: WorkoutDetection }) {
  const [changing, setChanging] = useState(false)
  const [choice, setChoice] = useState(run.type)
  const client = useQueryClient()
  const save = useMutation({
    mutationFn: (type: string) => updateRun(run.id, { type, updatedAt: run.updatedAt, typePicked: true }),
    onSuccess(saved) {
      client.setQueryData(getGetRunQueryKey(run.id), saved)
      invalidateTraining(client)
      setChanging(false)
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: getGetRunQueryKey(run.id) })
    },
  })
  const suggested = detection.suggestedType
  const detected = run.typeSource === "detected"
  if (
    !detected &&
    (!suggested ||
      run.typeConfirmed ||
      run.eventId ||
      run.type === suggested ||
      ["Race", "Trail"].includes(run.type) ||
      [run.type, suggested].every((t) => t === "Easy" || t === "Long Run"))
  )
    return null
  return (
    <div className="border-t pt-2 text-sm">
      {detected ? (
        changing ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Run type"
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              className={selectStyle}
            >
              {runTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <Button disabled={save.isPending} onClick={() => save.mutate(choice)}>
              Save type
            </Button>
            <button disabled={save.isPending} className={action} onClick={() => setChanging(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            Type set from your recording
            <button className={action} onClick={() => setChanging(true)}>
              Change
            </button>
          </div>
        )
      ) : (
        suggested && (
          <>
            <p>
              Logged as {run.type}. Looks like {detection.pattern}.
            </p>
            <div className="flex gap-5">
              <button disabled={save.isPending} className={action} onClick={() => save.mutate(suggested)}>
                Use {suggested}
              </button>
              <button disabled={save.isPending} className={action} onClick={() => save.mutate(run.type)}>
                Keep {run.type}
              </button>
            </div>
          </>
        )
      )}
      {save.isError && <p role="alert">Couldn’t save that type. Review the latest workout and try again.</p>}
    </div>
  )
}

export function WorkoutPattern({ detection, run }: { detection: WorkoutDetection; run?: Run | null }) {
  const { pattern, drift, reasons, sport, reliable } = detection
  const description = summary(detection)
  const noMax = reasons.includes("noMax") && sport === "run"
  if (
    !description &&
    !noMax &&
    reliable &&
    !drift &&
    !reasons.some((reason) => reason === "hills" || reason === "unclear")
  )
    return null
  return (
    <section className={panel + " space-y-2 p-4 text-sm sm:px-5"} aria-label="What this looks like">
      <h2 className="font-semibold text-muted-foreground">What this looks like</h2>
      {description && (
        <p>
          <strong className="font-semibold">{pattern}</strong> · {description}
        </p>
      )}
      {!reliable && <p>Heart rate looks unreliable on this one, so it wasn't used.</p>}
      {reasons.includes("unclear") && <p>The heart rate doesn't clearly match one type.</p>}
      {reasons.includes("approximate") && <p>Found from heart rate, so times are approximate.</p>}
      {noMax && (
        <Link href="/profile?focus=heart-rate" className={action + " flex items-center"}>
          Add your max heart rate to tell easy from tempo
        </Link>
      )}
      {reasons.includes("hills") && <p>Too hilly to compare.</p>}
      {drift && (
        <div className="space-y-1">
          <div>
            Heart rate drift: <strong className="font-mono">{drift.percent.toFixed(1)}%</strong>
          </div>
          <p>
            {drift.first} to {drift.second} bpm at about the same {sport === "cycling" ? "power" : "pace"}.
          </p>
          <details className="group">
            <summary className={action + " inline-flex cursor-pointer list-none items-center gap-1"}>
              What's this?
              <ChevronDown className="size-4 group-open:rotate-180" />
            </summary>
            <p className="rounded-lg bg-muted/60 p-3 leading-relaxed">
              On a steady run, heart rate often creeps up even when pace doesn't. Under 5% is a common coaching
              guideline for a comfortable effort, not a medical limit. Heat, dehydration, fatigue and hills all raise
              it. Compare similar runs on similar days.{" "}
              <a
                className="font-medium text-action-selected underline"
                rel="noreferrer"
                target="_blank"
                href="https://www.trainingpeaks.com/blog/aerobic-endurance-and-decoupling/"
              >
                Learn more at TrainingPeaks
              </a>
            </p>
          </details>
        </div>
      )}
      {run && <TypeChoice run={run} detection={detection} />}
    </section>
  )
}

export function RepeatTable({
  detection,
  selected,
  select,
}: {
  detection: WorkoutDetection
  selected: number | null
  select: (index: number) => void
}) {
  const [showAll, setShowAll] = useState(false)
  const { repeats, sport } = detection
  const units = unitsFor({ sport })
  const first = speed(repeats[0]),
    last = speed(repeats.at(-1)!)
  const diff = first && last ? Math.abs(1 / first - 1 / last) * (sport === "rowing" ? 500 : 1609.344) : null
  return (
    <section className={panel + " min-w-0 overflow-hidden"} aria-label="Repeats">
      <h2 className="px-4 pt-4 text-lg font-semibold">Repeats</h2>
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right font-mono text-xs tabular-nums sm:text-sm [&_td]:px-1 [&_th]:px-1 [&_th]:font-medium [&_td:last-child]:pr-3 [&_th:last-child]:pr-3">
          <thead className="font-sans text-xs text-muted-foreground">
            <tr className="h-11">
              <th className="text-center">#</th>
              <th>Time</th>
              <th>Distance</th>
              <th>{units.cycling ? "Speed" : "Pace"}</th>
              <th>Avg HR</th>
              <th>Max HR</th>
              <th>Recovery</th>
            </tr>
          </thead>
          <tbody>
            {repeats.slice(0, showAll ? undefined : 10).map((r, i) => (
              <tr
                key={i}
                className={cn(
                  "h-11 cursor-pointer border-t hover:bg-muted",
                  selected === i && "bg-primary/10 text-action-selected",
                )}
                onClick={() => select(i)}
              >
                <td className="text-center">
                  <button
                    aria-pressed={selected === i}
                    aria-label={"Highlight repeat " + (i + 1)}
                    className="min-h-11 min-w-7 font-semibold"
                  >
                    {i + 1}
                  </button>
                </td>
                <td>{clock(r.duration)}</td>
                <td>{r.distance ? units.distance(r.distance) + " " + units.unit : "—"}</td>
                <td>{units.speed(speed(r))}</td>
                <td>{r.averageHeartRate ?? "—"}</td>
                <td>{r.maxHeartRate ?? "—"}</td>
                <td>{r.recovery != null ? clock(r.recovery) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {repeats.length > 10 && (
        <button className={action + " w-full border-t text-sm"} onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show less" : "Show all"}
        </button>
      )}
      {diff != null && (
        <p className="border-t p-4 text-xs text-muted-foreground">
          Repeats 1 and {repeats.length} were{" "}
          {units.cycling
            ? ((Math.abs(first - last) * 3600) / 1609.344).toFixed(1) + " mph"
            : Math.round(diff) + (sport === "rowing" ? " seconds per 500 m" : " seconds per mile")}{" "}
          apart.
        </p>
      )}
    </section>
  )
}
