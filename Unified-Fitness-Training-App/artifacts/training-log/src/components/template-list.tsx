import { useState } from "react"
import { Link } from "wouter"
import type { UseQueryResult } from "@tanstack/react-query"
import { ChevronRight, Search } from "lucide-react"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { templateCounts, type WorkoutTemplate } from "@/lib/workout-templates"
import { panel, SportIcon } from "@/workout/shared"

export function TemplateList({ templates, onChoose }: {
  templates: UseQueryResult<WorkoutTemplate[]>
  onChoose?: (template: WorkoutTemplate) => void
}) {
  const [filter, setFilter] = useState("")
  const search = filter.trim().toLowerCase()
  const matches = templates.data?.filter(template => [template.name, ...template.exercises.map(ex => ex.exerciseName)]
    .join(" ").toLowerCase().includes(search))

  return <>
    {!!templates.data?.length && <label className="relative block">
      <Search className="absolute left-3 top-3.5 size-4 text-muted-foreground" />
      <Input aria-label="Search workouts" type="search" className="h-11 rounded-xl pl-10" placeholder="Search templates or exercises"
        value={filter} onChange={event => setFilter(event.target.value)} />
    </label>}
    <div className={cn(panel, "divide-y divide-border/70 overflow-hidden")}>
      {templates.isPending ? <p role="status" className="p-6 text-sm">Loading…</p>
        : templates.isError ? <div role="alert" className="p-5 text-sm text-destructive">Could not load templates. <button type="button" className="ml-1 min-h-11 text-primary underline" onClick={() => templates.refetch()}>Retry</button></div>
        : !matches?.length ? <div className="px-5 py-9 text-center">
          <p className="font-semibold">{search ? "No matches" : "No templates yet"}</p>
          <p className="mt-1 text-sm text-muted-foreground">{search ? "Try another exercise or workout name."
            : onChoose ? "Create a strength routine or schedule this session without one."
            : "Create a strength routine or start a new session above."}</p>
        </div>
        : matches.map(template => {
          const style = "flex w-full items-center gap-3 p-4 text-left transition hover:bg-muted/50 sm:gap-4 sm:px-5"
          const content = <>
            <SportIcon sport="strength" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{template.name}</span>
              <span className="block truncate text-sm tabular-nums text-muted-foreground">{templateCounts(template)}</span>
              <span className="block truncate text-xs text-muted-foreground">{template.exercises.map(ex => ex.exerciseName).join(", ")}</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
          </>
          return onChoose
            ? <button type="button" key={template.id} className={style} onClick={() => onChoose(template)}>{content}</button>
            : <Link key={template.id} href={`/workout?template=${template.id}`} replace className={style}>{content}</Link>
        })}
    </div>
  </>
}
