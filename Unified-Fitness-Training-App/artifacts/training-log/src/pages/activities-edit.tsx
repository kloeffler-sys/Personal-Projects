import { useEffect, useRef } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useLocation, useRoute, useSearch } from "wouter"
import {
  getLiftSession, getRun, getTrainingActivity, replaceLiftSession, updateRun, updateTrainingActivity,
  getGetLiftSessionQueryKey, getGetRunQueryKey, getGetTrainingActivityQueryKey,
} from "@workspace/api-client-react"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { guardEditNavigation } from "@/lib/edit-navigation"
import { importInfo } from "@/lib/edit-session"
import { invalidateTraining } from "@/lib/invalidate-training"
import { sportNames } from "@/workout/model"
import { ActivityForm } from "./activities-new"
import LogLiftForm from "./lifts-new"
import LogRunForm from "./runs-new"

async function getSession(kind: string | undefined, id: number, signal: AbortSignal) {
  if (kind === "run") return { kind, session: await getRun(id, { signal }) } as const
  if (kind === "lift") return { kind, session: await getLiftSession(id, { signal }) } as const
  if (kind === "activity") return { kind, session: await getTrainingActivity(id, { signal }) } as const
  throw new Error("Unknown session type")
}

function useDiscardGuard() {
  const dirty = useRef(false)
  function confirmLeave() {
    return !dirty.current || window.confirm("Discard your unsaved workout changes?")
  }
  useEffect(() => {
    const removeGuard = guardEditNavigation(window, confirmLeave)
    function close(event: BeforeUnloadEvent) {
      if (!dirty.current) return
      event.preventDefault()
      event.returnValue = true
    }
    function followLink(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest("a[href]")
      if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        link.getAttribute("target") === "_blank" || event.defaultPrevented) return
      if (!confirmLeave()) {
        event.preventDefault()
        event.stopPropagation()
      } else {
        dirty.current = false
      }
    }
    window.addEventListener("beforeunload", close)
    document.addEventListener("click", followLink, true)
    return () => {
      window.removeEventListener("beforeunload", close)
      document.removeEventListener("click", followLink, true)
      removeGuard()
    }
  }, [])
  return { dirty, confirmLeave }
}

function status(error: Error | null) {
  return error && "status" in error ? error.status : null
}

export default function EditActivity() {
  const [, params] = useRoute("/activities/:kind/:id/edit")
  const kind = params?.kind
  const id = Number(params?.id)
  const from = new URLSearchParams(useSearch()).get("from")
  const [, navigate] = useLocation()
  const client = useQueryClient()
  const { toast } = useToast()
  const { dirty, confirmLeave } = useDiscardGuard()
  const alert = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLElement>(null)
  // Pin the initial revision while the form is open. A background refresh must
  // never replace its version token and allow this draft to overwrite a newer edit.
  const query = useQuery({
    queryKey: ["sessionEdit", kind, id],
    queryFn: ({ signal }) => getSession(kind, id, signal),
    enabled: Number.isSafeInteger(id) && id > 0,
    gcTime: 0, staleTime: Infinity, retry: false, refetchOnWindowFocus: false,
  })
  const entry = query.data
  function destination(date: string) {
    if (from === "calendar") return "/calendar?date=" + date
    if (from === "dashboard") return "/"
    if (from === "lift" && kind === "lift") return "/lifts/" + id
    return "/workout?tab=history&" + kind + "=" + id
  }
  const save = useMutation({
    mutationFn: (commit: () => Promise<{ date: string }>) => commit(),
    onSuccess(saved) {
      dirty.current = false
      invalidateTraining(client)
      const detailKey = kind === "lift" ? getGetLiftSessionQueryKey : kind === "run" ? getGetRunQueryKey : getGetTrainingActivityQueryKey
      void client.invalidateQueries({ queryKey: detailKey(id) })
      toast({ title: "Workout updated", duration: 2200 })
      navigate(destination(saved.date), { replace: true })
    },
  })
  useEffect(() => { header.current?.closest("main")?.scrollTo(0, 0) }, [entry])
  useEffect(() => { if (save.error) alert.current?.scrollIntoView({ block: "nearest" }) }, [save.error])

  if (query.isLoading) return <p role="status">Loading workout…</p>
  if (!entry) return <div className="space-y-3">
    <p role="alert" className="text-destructive">{status(query.error) === 404 ? "This workout no longer exists." : "Unable to load this workout."}</p>
    <Link className="text-primary hover:underline" href="/workout?tab=history">Back to history</Link>
  </div>

  const { updatedAt } = entry.session
  const provider = importInfo(entry.session).provider
  const sport = entry.kind === "lift" ? "strength" : entry.kind === "run" ? "run" : entry.session.activityType
  const problem = save.error && "data" in save.error ? save.error.data : null
  const linkedSport = !!problem && typeof problem === "object" && "code" in problem && problem.code === "linked_sport"
  const conflict = status(save.error) === 409 && !linkedSport
  const saving = save.isPending || query.isFetching
  const options = {
    saving,
    changed() { dirty.current = true },
    cancel() {
      if (confirmLeave()) navigate(destination(entry.session.date), { replace: true })
    },
  }
  async function reload() {
    if (!confirmLeave()) return
    const result = await query.refetch()
    if (result.isSuccess) {
      dirty.current = false
      save.reset()
    }
  }

  return <div className="mx-auto max-w-3xl space-y-5 pb-5">
    <header ref={header} className="space-y-2">
      <h1 className="text-3xl font-bold tracking-tight">Edit {entry.kind === "activity" ? "activity" : sportNames[sport]}</h1>
      {provider && <p className="text-xs font-medium text-muted-foreground">Imported from {provider}</p>}
      <p className="text-sm text-muted-foreground">To switch between a run, strength workout or another activity, delete this session and log it again.</p>
    </header>
    {save.error && <div ref={alert} role="alert" className="space-y-3 rounded-xl border border-destructive/40 bg-destructive/15 text-destructive p-4 text-sm">
      {status(save.error) === 404 || status(query.error) === 404 ? "This workout was deleted. Your changes were not saved."
        : linkedSport ? "Unlink this workout from its planned session before changing the activity type."
        : conflict ? "This workout changed since you opened it. Your edits have not been saved. Reload the latest session to edit it."
        : status(save.error) === 400 ? "Check the date, duration and other values before saving again."
        : "Unable to save your changes. Check your connection and try again."}
      {conflict && <div>
        {query.isRefetchError && <p className="mb-2">Could not reload the saved session.</p>}
        <Button variant="outline" disabled={saving} onClick={reload}>Reload session</Button>
      </div>}
    </div>}
    <fieldset key={entry.kind + id + updatedAt} disabled={saving} className="min-w-0" onChangeCapture={options.changed}>
      {entry.kind === "lift" ? <LogLiftForm edit={{ ...options, session: entry.session,
        save: data => save.mutate(() => replaceLiftSession(id, { ...data, updatedAt })) }} />
        : entry.kind === "run" ? <LogRunForm edit={{ ...options, session: entry.session,
          save: data => save.mutate(() => updateRun(id, { ...data, updatedAt })) }} />
        : <ActivityForm activityType={entry.session.activityType} edit={{ ...options, session: entry.session,
          save: data => save.mutate(() => updateTrainingActivity(id, { ...data, updatedAt })) }} />}
    </fieldset>
  </div>
}
