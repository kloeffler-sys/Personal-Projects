import { EditSessionLink } from "@/components/edit-session-link"
import { useQuery } from "@tanstack/react-query"
import { TodayPlan } from "@/components/today-plan"
import { TodayCompleted } from "@/components/today-completed"
import { TrainingBuddy } from "@/components/training-buddy"
import { NextEvent } from "@/components/next-event"
import { addDays } from "@workspace/planning"
import { upcomingRaces } from "@/lib/upcoming-races"
import { dashboardEvents, planOffer, useEvents } from "@/lib/events"
import { WatchNotice } from "@/components/device-sync-provider"
import { fetchPlans } from "@/lib/plans"
import { todaysPlan } from "@/lib/today"
import { plansByView, upNext } from "@/lib/plan-views"
import { activityHref } from "@/workout/history"
import { getGetTrainingProfileQueryKey, useGetDashboard, useGetTrainingProfile } from "@workspace/api-client-react"
import { formatDistance, formatPace } from "@/lib/utils"
import { summaryText } from "@/lib/glance-stats"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Link } from "wouter"
import { Activity, ArrowRight, Dumbbell, Flame, Play, Trophy } from "lucide-react"
import { useWorkout } from "@/workout/context"
import { DashboardSettings } from "@/components/dashboard-settings"
import { chartLabels, dashboardCharts } from "@/lib/dashboard-settings"
import { sports, SportIcon } from "@/workout/shared"
import { sportColor } from "@/lib/calendar-categories"
import { DashboardProgress, useDashboardProgress } from "@/components/dashboard-progress"

export default function Dashboard() {
  const { workout } = useWorkout()
  const { data, isLoading, refetch } = useGetDashboard()
  const { data: profile, isLoading: loadingProfile, isSuccess: profileReady } = useGetTrainingProfile({ query: { queryKey: getGetTrainingProfileQueryKey(), staleTime: 60_000 } })
  const modalities = dashboardCharts(profile?.dashboardModalities)
  const progress = useDashboardProgress()
  const plans = useQuery({ queryKey: ["plans"], queryFn: fetchPlans, staleTime: 30_000, retry: 1 })
  const today = todaysPlan(plans.data ?? [], progress.today)
  const { active, upcoming } = plansByView(plans.data ?? [], progress.today)
  const events = useEvents(progress.today)
  const races = dashboardEvents(events.data ?? [], progress.today)
  const nextRaces = upcomingRaces(races.future, plans.data ?? [], addDays(progress.today, 1))
  const offer = plans.isSuccess && events.isSuccess && !events.isPlaceholderData
    ? planOffer(events.data, plans.data, progress.today) : undefined
  const nextPlan = !active.length ? upNext(upcoming, "personal") : undefined
  const sessions = today.kind === "sessions" ? today.sessions : []
  const hasPlanned = sessions.some(session => session.status === "planned")

  if (loadingProfile) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-52 sm:h-36" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-24" />)}
        </div>
        <Skeleton className="h-72" />
      </div>
    )
  }

  const summaryCards = modalities.flatMap(modality => {
    const query = progress.queryFor(modality)
    const sport = modality === "running" ? "run" : modality
    const { value, detail } = summaryText(modality, progress.byType[modality].total)
    const card = {
      title: modality === "strength" ? "Lifting volume" : chartLabels[modality],
      value: query.isSuccess ? value : "—",
      detail: query.isSuccess ? detail : query.isError ? "Unavailable" : "Loading…",
      icon: sports[sport].icon,
      color: sportColor(sport),
      testId: modality === "running" ? "stat-dashboard-total-miles"
        : modality === "strength" ? "stat-dashboard-weekly-tonnage" : "stat-dashboard-" + modality,
    }
    if (modality !== "running" || modalities.length > 2) return [card]
    return [card, {
      title: "Longest run",
      value: query.isSuccess && progress.longestRun != null ? formatDistance(progress.longestRun) + " mi" : "—",
      detail: query.isSuccess && progress.avgPace != null ? formatPace(progress.avgPace) + " avg pace" : "No pace yet",
      icon: Trophy,
      color: query.isSuccess && progress.longestRun != null ? "hsl(var(--earned-gold))" : undefined,
      testId: "stat-dashboard-longest-run",
    }]
  })
  summaryCards.push({
    title: "Workouts",
    value: progress.allLoaded ? String(progress.workouts) : "—",
    detail: "All activities",
    icon: Flame,
    color: undefined,
    testId: "stat-dashboard-weekly-workouts",
  })

  const recentActivity = data?.recentActivity.filter(activity => activity.date <= progress.today).slice(0, 5) ?? []

  return (
    <div className="space-y-5 pb-3 animate-in fade-in zoom-in-95 duration-500">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Training overview</p>
          <h1 className="break-words text-3xl font-bold tracking-tight font-sans">
            {profile?.displayName ? `Welcome, ${profile.displayName.split(/\s+/)[0]}` : "Unified Fitness Training"}
          </h1>
        </div>
        {!workout && <Link href="/workout" data-testid="start-workout"
          className={hasPlanned
            ? "flex h-11 items-center justify-center gap-2 rounded-xl border bg-card px-4 text-sm font-semibold hover:bg-muted"
            : "flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary-button px-6 font-semibold text-primary-foreground transition hover:bg-primary hover:text-primary-hover-foreground sm:w-auto"}>
          <Play className="size-4 fill-current" />{hasPlanned ? "Quick start" : "Start workout"}
        </Link>}
      </header>

      <WatchNotice />
      <TodayPlan day={progress.today} events={races.today} plan={today} loading={plans.isPending} failed={plans.isError}
        retry={() => plans.refetch()} showPlanNames={active.length > 1} upcoming={nextPlan} />
      <TodayCompleted progress={progress} sessions={sessions} />
      {profileReady && plans.isSuccess && events.isSuccess && !events.isPlaceholderData && progress.logs &&
        <TrainingBuddy key={profile.id} today={progress.today} profile={profile} plans={plans.data} events={events.data} logs={progress.logs} />}

      <section aria-label="Training summary" className="space-y-2">
        <h2 id="training-summary-heading" tabIndex={-1} className="text-xs font-semibold text-muted-foreground">Last 7 days</h2>
        <div className={`grid grid-cols-2 gap-2.5 xl:gap-3 ${summaryCards.length === 3 || summaryCards.length === 6 ? "lg:grid-cols-3" : summaryCards.length > 3 ? "xl:grid-cols-4" : ""}`}>
          {summaryCards.map(({ title, value, detail, icon: Icon, color, testId }) => (
            <Card key={title} data-testid={testId} className="min-w-0 border-border/70">
              <CardHeader className="flex flex-row items-center justify-between gap-1 px-3 pb-1 pt-3 sm:px-4 sm:pt-3.5">
                <CardTitle className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground sm:text-xs">{title}</CardTitle>
                <Icon className="size-4 shrink-0 text-muted-foreground" style={{ color }} />
              </CardHeader>
              <CardContent className="px-3 pb-3 pt-0 sm:px-4">
                <p className="font-mono tabular-nums text-[clamp(0.95rem,4.8vw,1.25rem)] font-bold sm:text-xl xl:text-2xl">{value}</p>
                <p className="mt-1 text-pretty text-[11px] leading-relaxed tabular-nums text-muted-foreground sm:text-xs">{detail}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <DashboardProgress modalities={modalities} settings={<DashboardSettings />} progress={progress} />
      <NextEvent events={nextRaces} today={progress.today} offer={offer} />

      <div className="grid grid-cols-1 items-start gap-3">
        <Card className="min-w-0 border-border/70">
          <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-border/50 px-4 py-3">
            <div>
              <CardTitle className="text-base font-semibold">Recent activity</CardTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">Your latest training sessions</p>
            </div>
            <Link href="/workout?tab=history" data-testid="link-dashboard-all-activity" className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary hover:underline">
              View all <ArrowRight className="size-3" />
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {isLoading ? <Skeleton className="h-24" /> : !data ? (
              <p role="alert" className="flex items-center justify-between gap-2 px-4 py-3 text-sm text-destructive">
                Training history is unavailable.
                <button className="font-semibold text-primary hover:underline" onClick={() => refetch()}>Retry</button>
              </p>
            ) : recentActivity.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
                <Dumbbell className="size-6 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground">No workouts logged yet.</p>
                <Link href="/activities/new" data-testid="link-dashboard-log-activity" className="text-sm font-semibold text-primary hover:underline">Log Activity</Link>
              </div>
            ) : (
              <div className="divide-y divide-border/40">
                {recentActivity.map((activity) => {
                  const sport = activity.type === "run" ? "run" : activity.type === "lift" ? "strength"
                    : progress.logs?.activities.find(entry => entry.id === activity.id)?.activityType
                  return (
                    <div key={`${activity.type}-${activity.id}`} className="flex items-center gap-1 pr-2">
                      <Link
                        href={activityHref(activity.type, activity.id)}
                        data-testid={`link-dashboard-activity-${activity.type}-${activity.id}`}
                        className="flex min-w-0 flex-1 items-center gap-2 pl-3 py-2 transition-colors hover:bg-muted/30 sm:pl-4"
                      >
                        {sport ? <SportIcon sport={sport} className="size-7 rounded-full [&>svg]:size-3.5" /> : (
                          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                            <Activity className="size-3.5" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1 break-words text-xs font-medium leading-relaxed sm:text-sm">{activity.summary}</span>
                        {activity.durationSeconds != null && <span className="shrink-0 font-mono tabular-nums text-xs text-muted-foreground">
                          {formatWorkoutDuration(activity.durationSeconds)}
                        </span>}
                        <time className="shrink-0 text-[10px] text-muted-foreground sm:text-xs">
                          {new Date(`${activity.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                        </time>
                        <ArrowRight className="size-3 shrink-0 text-muted-foreground/60" />
                      </Link>
                      <EditSessionLink kind={activity.type} id={activity.id} from="dashboard" />
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
