import { AlertTriangle } from "lucide-react"
import { canImport, deviceDistanceUnit, storedMiles, type DeviceSession, type DeviceSport, type ReviewRow } from "@workspace/devices"
import { activityLabel, detailOptions, formatActivityDistance } from "@workspace/planning"
import { ActivityTypePicker } from "@/components/activity-type-picker"
import { SportsFields } from "@/components/sports-fields"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { sportNames, types } from "@/workout/model"
import { selectStyle } from "@/workout/shared"

type Props = {
  row: DeviceSession
  disabled: boolean
  onChange?: (changes: Partial<DeviceSession>) => void
  batch?: { item: ReviewRow; possible: boolean; select: (selected: boolean) => void }
}

// Files and manual previews have a checkbox per row. Sync reviews are resolved
// one at a time, and pairs already in the log are read-only.
export function DeviceReviewRow({ row, disabled, onChange, batch }: Props) {
  const miles = storedMiles(row)
  const hasTypes = row.sport && detailOptions(row.sport).length > 0
  const title = row.name || (batch && row.sport && (row.sportType || hasTypes) ? activityLabel(row.sport, row) : row.sportLabel) || "Workout"
  const summary = <span className="block min-w-0">
    <span className="block break-words text-sm font-semibold">{title}</span>
    <span className="block text-xs text-muted-foreground">
      {row.date} · {formatWorkoutDuration(row.durationSeconds)}
      {miles ? " · " + formatActivityDistance(miles, row.sport ?? "", row.activityDetail, String(miles), deviceDistanceUnit(row)) : ""}
    </span>
  </span>
  if (!onChange) return summary
  const locked = batch?.item.saved ? "Saved" : batch?.item.duplicate
  return <div className="space-y-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      {batch ? <label className="flex min-h-11 min-w-0 flex-1 basis-48 items-center gap-3">
        <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={batch.item.selected}
          disabled={disabled || !canImport(batch.item)} onChange={event => batch.select(event.target.checked)} />
        {summary}
      </label> : <div className="min-w-0 flex-1 basis-48">{summary}</div>}
      <select value={row.sport ?? ""} aria-label={"Activity type for " + title} disabled={disabled || !!locked}
        className={selectStyle + " min-w-0 flex-1 basis-40 sm:flex-none"}
        onChange={event => onChange({ sport: event.target.value as DeviceSport || null,
          activityDetail: null, sportType: null, sportName: null, sportSession: null })}>
        <option value="">Choose activity</option>
        {types.filter(type => type !== "sauna").map(type => <option key={type} value={type}>{sportNames[type]}</option>)}
      </select>
    </div>
    {locked ? <p className="text-xs text-muted-foreground">{locked}</p> : <>
      {batch && !row.sport && <p className="text-xs text-muted-foreground">Choose the correct activity to include this workout.</p>}
      {row.sport && hasTypes && <fieldset disabled={disabled} className="min-w-0" aria-label={"Type for " + title}>
        <ActivityTypePicker sport={row.sport} value={row.activityDetail}
          onChange={activityDetail => onChange({ activityDetail })} />
      </fieldset>}
      {row.sport === "sports" && <fieldset disabled={disabled} className="min-w-0" aria-label={"Sport details for " + title}>
        <SportsFields value={row} onChange={onChange} />
      </fieldset>}
      {row.sport === "strength" && <p className="text-xs text-muted-foreground">Strength imports include duration only. Sets and weights stay blank.</p>}
      {row.sport === "track" && <p className="text-xs text-muted-foreground">Only the duration will be imported. Edit the saved activity to add results.</p>}
      {batch && row.sport === "run" && !miles && <p className="text-xs text-muted-foreground">A run needs a recorded distance that rounds to at least 0.01 mi.</p>}
      {batch?.possible && <p className="rounded-lg border p-2 text-xs text-foreground"><AlertTriangle aria-hidden className="mr-1.5 inline size-4" />A matching workout is already logged. Check this box only if it’s a separate activity.</p>}
    </>}
  </div>
}
