import { useEffect, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useLocation, useSearch } from "wouter"
import { AlertCircle, ArrowUpRight, CalendarDays, CheckCircle2, ChevronRight, LoaderCircle, RefreshCw } from "lucide-react"
import {
  changeCalendarZone, connectCalendar, disconnectCalendar, googleCalendarQuery,
  lastChange, syncCalendar, zoneName, type GoogleCalendarStatus,
} from "@/lib/google-calendar"
import { fetchPlans } from "@/lib/plans"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog"

const instructions = "https://github.com/kloeffler-sys/Personal-Projects/blob/main/Unified-Fitness-Training-App/README.md#google-calendar"
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

function callbackMessage(result: string | null) {
  if (result === "connected") return "Google Calendar connected."
  if (result === "canceled") return "Google Calendar connection canceled."
  if (result === "disabled") return "Turn on the Google Calendar API in Google Cloud, then connect again."
  if (result === "failed") return "Couldn't connect Google Calendar. Try again."
  return ""
}

function syncStatus(data: GoogleCalendarStatus) {
  if (data.syncing) return "Syncing workouts…"
  if (data.errorCode === "disabled") return "Turn on the Google Calendar API in Google Cloud."
  if (data.errorCode === "partial") return "Some workouts couldn't be added. The app will try again."
  if (data.errorCode === "credentials") return "Check the Google Calendar setup on the server."
  if (data.errorCode) {
    const at = data.nextAttempt && new Date(data.nextAttempt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    return "Couldn't reach Google. " + (at ? "Trying again at " + at + "." : "Trying again soon.")
  }
  if (!data.lastSuccess) return "Waiting for the first sync"
  return "Up to date" + (data.lastChanged ? " · Last changed " + lastChange(data.lastChanged) : "")
}

function MissingTimes({ missing }: Pick<GoogleCalendarStatus, "missing">) {
  const plans = useQuery({ queryKey: ["plans"], queryFn: fetchPlans, staleTime: 30_000 })
  const total = missing.reduce((sum, item) => sum + item.count, 0)
  return <div className="space-y-1 rounded-xl bg-muted/60 p-3 pb-1">
    <p>{total === 1 ? "1 upcoming workout has no start time, so it isn't" :
      total + " upcoming workouts have no start time, so they aren't"} on Google Calendar.</p>
    <ul className="divide-y">
      {missing.map(({ planId, count, shared }) => {
        const name = plans.data?.find(plan => plan.id === planId)?.name
        return <li key={planId}>
          <Link href={"/progress?tab=plans&" + (shared ? "plan=" : "edit=") + planId}
            className="flex min-h-11 items-center justify-between gap-2 py-2 font-semibold text-action-selected hover:underline">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {name || (shared ? "View shared plan" : "Edit plan")}{missing.length > 1 && " · " + count}
              {shared && <span className="block text-xs font-normal text-muted-foreground">The plan creator sets the times.</span>}
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0" />
          </Link>
        </li>
      })}
    </ul>
  </div>
}

function Disconnect({ disabled, confirm }: { disabled: boolean; confirm: (remove: boolean) => void }) {
  const [remove, setRemove] = useState(true)
  return <AlertDialog onOpenChange={open => { if (open) setRemove(true) }}>
    <AlertDialogTrigger asChild>
      <Button disabled={disabled} variant="outline" className="h-11 flex-1 px-3 sm:flex-none">Disconnect</Button>
    </AlertDialogTrigger>
    <AlertDialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] gap-4 overflow-y-auto rounded-2xl p-5">
      <AlertDialogHeader>
        <AlertDialogTitle>Disconnect Google Calendar?</AlertDialogTitle>
        <AlertDialogDescription>Syncing will stop. Your training plans will stay in the app.</AlertDialogDescription>
      </AlertDialogHeader>
      <fieldset className="space-y-2">
        <legend className="sr-only">What happens to the Unified Fitness calendar?</legend>
        {[true, false].map(value => <label key={String(value)}
          className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
          <input className="mt-0.5 size-4 shrink-0 accent-primary" type="radio" name="remove-calendar"
            checked={remove === value} onChange={() => setRemove(value)}
            aria-labelledby={value ? "remove-title" : "keep-title"} aria-describedby={value ? "remove-help" : "keep-help"} />
          <span>
            <span id={value ? "remove-title" : "keep-title"} className="font-semibold">{value ? "Remove the calendar from Google" : "Keep it as it is"}</span>
            <span className="mt-1 block text-xs leading-relaxed text-muted-foreground" id={value ? "remove-help" : "keep-help"}>
              {value ? "Deletes only the Unified Fitness calendar and everything on it, including past events."
                : "Leaves the calendar and its events in Google. Reconnect to the same account to resume syncing."}
            </span>
          </span>
        </label>)}
      </fieldset>
      <AlertDialogFooter className="gap-2">
        <AlertDialogCancel className="mt-0 h-11">Cancel</AlertDialogCancel>
        <AlertDialogAction className="h-11" onClick={() => confirm(remove)}>Disconnect</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}

type Action = "connect" | "sync" | "time-zone" | "disconnect"

export function GoogleCalendarCard() {
  const queryClient = useQueryClient()
  const [, navigate] = useLocation()
  const result = new URLSearchParams(useSearch()).get("google")
  const card = useRef<HTMLDivElement>(null)
  const [message, setMessage] = useState(() => callbackMessage(result))
  const [action, setAction] = useState<Action | null>(null)
  const [checkAgain, setCheckAgain] = useState(result === "connected")
  const { data, isError, refetch } = useQuery({
    ...googleCalendarQuery,
    staleTime: 0,
    refetchInterval: query => query.state.data?.syncing ? 2500 : 60_000,
  })

  // The app scrolls inside main. Follow Calendar settings links and the
  // return from Google even when the browser looked for the anchor too early.
  useEffect(() => {
    if (!result && location.hash !== "#google-calendar") return
    if (result) navigate("/settings/connected-apps#google-calendar", { replace: true })
    card.current?.focus({ preventScroll: true })
    card.current?.scrollIntoView({ block: "start" })
  }, [result, navigate])

  // Sync and time-zone requests enqueue work. The worker might not have
  // picked it up yet when the first status response comes back.
  useEffect(() => {
    if (!checkAgain) return
    const timer = window.setTimeout(() => {
      setCheckAgain(false)
      void refetch()
    }, 2500)
    return () => window.clearTimeout(timer)
  }, [checkAgain, refetch])

  const zone = browserZone()
  const connected = data?.status === "active"
  const hasAccount = !!data && data.status !== "disconnected"
  const missing = data?.status === "calendar_missing"
  const reconnect = data?.status === "needs_reconnect"
  const onPhone = data?.local && !["localhost", "127.0.0.1"].includes(location.hostname)
  const status = data && syncStatus(data)
  const disabled = !!action

  async function request(next: Action, remove = true) {
    if (!data || action) return
    setAction(next)
    setMessage("")
    try {
      if (next === "connect") {
        // A reconnect during travel must not move the plan to a new zone.
        await connectCalendar(data.timeZone ?? zone)
        return
      }
      if (next === "disconnect") {
        const { warning } = await disconnectCalendar(remove)
        setMessage(warning
          ? "Disconnected here. Google may still have the calendar or the app's access. Check Google Calendar and your Google Account."
          : remove ? "Disconnected and removed the Unified Fitness calendar." : "Disconnected. Your calendar stays in Google.")
      } else {
        if (next === "time-zone") await changeCalendarZone(zone)
        else await syncCalendar()
        setCheckAgain(true)
      }
    } catch {
      setMessage(next === "disconnect" ? "Couldn't confirm disconnection. Check the connection and try again."
        : next === "connect" ? "Couldn't start Google sign-in. Try again."
        : next === "time-zone" ? "Couldn't change the time zone. Try again." : "Couldn't start syncing. Try again.")
    } finally {
      await queryClient.invalidateQueries({ queryKey: googleCalendarQuery.queryKey })
      setAction(null)
    }
  }

  return <Card id="google-calendar" tabIndex={-1} ref={card} aria-labelledby="google-calendar-title"
    className="min-w-0 scroll-mt-4 rounded-2xl border-border/80 focus:outline-none">
    <CardHeader className="flex-row items-center gap-3 space-y-0 p-4 pb-3 sm:p-5 sm:pb-3">
      <div aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-action-selected">
        <CalendarDays className="size-5" />
      </div>
      <CardTitle id="google-calendar-title" className="text-lg">Google Calendar</CardTitle>
    </CardHeader>
    <CardContent className="space-y-3 px-4 pb-4 text-sm sm:px-5 sm:pb-5">
      {message && <p role="status" className="font-medium">{message}</p>}
      {isError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
        Couldn’t check Google Calendar.
        <Button className="h-11" variant="outline" onClick={() => refetch()}>Try again</Button>
      </div>}
      {!isError && !data && <p role="status" className="text-muted-foreground">Checking connection…</p>}
      {!isError && data && <>
        {!hasAccount && <p className="leading-relaxed text-muted-foreground">
          Puts planned workouts that have a start time on a separate calendar. Titles, times, planned details and notes are sent to Google. The app can't see your other calendars.
        </p>}
        {!data.configured && <div className="space-y-1">
          <p className="font-semibold">Setup required</p>
          <p className="text-muted-foreground">The server needs a Google client ID and secret.</p>
        </div>}
        {connected && data.configured && <>
          <p role="status" className={"flex items-start gap-2 font-medium " + (!data.errorCode && data.lastSuccess && !data.syncing ? "text-success-foreground" : "")}>
            {data.syncing ? <LoaderCircle aria-hidden className="mt-0.5 size-4 shrink-0 animate-spin" />
              : data.errorCode ? <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
              : data.lastSuccess ? <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" /> : null}
            {status}
          </p>
          <div className="space-y-1">
            <p>{data.count} upcoming {data.count === 1 ? "workout" : "workouts"} on Unified Fitness</p>
            {data.timeZone && <p className="text-muted-foreground">Times are in {zoneName(data.timeZone)} time.</p>}
            {zone && data.timeZone !== zone && <Button className="h-auto min-h-11 whitespace-normal px-0 text-action-selected" variant="link"
              disabled={disabled} onClick={() => request("time-zone")}>Use {zoneName(zone)} time</Button>}
          </div>
          {data.missing.length > 0 && <MissingTimes missing={data.missing} />}
        </>}
        {missing && <p className="font-medium">The Unified Fitness calendar was deleted in Google.</p>}
        {reconnect && <p className="text-muted-foreground">Sign in again to resume syncing your planned workouts.</p>}
        {(!data.configured || data.errorCode === "disabled" || data.errorCode === "credentials" || message === callbackMessage("disabled")) &&
          <a className="inline-flex min-h-11 items-center gap-1 font-semibold text-action-selected hover:underline"
            href={instructions} target="_blank" rel="noreferrer">Setup instructions <ArrowUpRight aria-hidden className="size-4" /></a>}
        {!connected && onPhone && <p className="rounded-xl bg-muted/60 p-3 leading-relaxed">
          Open http://localhost:5173 on your Mac to connect Google Calendar. It will then work for this account everywhere.
        </p>}
        <div className="flex flex-wrap gap-2 empty:hidden">
          {data.configured && !connected && !onPhone && <Button className="h-auto min-h-11 w-full whitespace-normal sm:w-auto"
            disabled={disabled} onClick={() => request("connect")}>
            {missing ? "Create it again" : reconnect ? "Reconnect Google Calendar" : "Connect Google Calendar"}
          </Button>}
          {data.configured && connected && <Button className="h-11 flex-1 gap-2 px-3 sm:flex-none"
            disabled={disabled || data.syncing || (data.errorCode === "rate_limit" && !!data.nextAttempt && Date.parse(data.nextAttempt) > Date.now())}
            onClick={() => request("sync")}>
            <RefreshCw aria-hidden className="size-4" />{data.syncing || action === "sync" ? "Syncing…" : "Sync now"}
          </Button>}
          {hasAccount && <Disconnect disabled={disabled} confirm={remove => request("disconnect", remove)} />}
        </div>
      </>}
    </CardContent>
  </Card>
}
