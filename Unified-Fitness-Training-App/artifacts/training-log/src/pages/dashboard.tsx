import { getGetRunStatsQueryKey, getGetTrainingProfileQueryKey, useGetDashboard, useGetRunStats, useGetTrainingProfile } from "@workspace/api-client-react"
import { formatDistance, formatPace, formatTonnage } from "@/lib/utils"
import { formatWorkoutDuration } from "@/lib/workout-duration"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Link } from "wouter"
import { Activity, ArrowRight, Dumbbell, Flame, Play, Trophy } from "lucide-react"
import { useWorkout } from "@/workout/context"
import { DashboardSettings } from "@/components/dashboard-settings"
import { chartLabels, dashboardCharts } from "@/lib/dashboard-settings"
import { sports } from "@/workout/shared"
import { dashboardWeeks } from "@/lib/dashboard-activities"
import { DashboardProgress, useActivityProgress } from "@/components/dashboard-progress"

function activityHref(type: string, id: number) {
  if (type === "lift") return `/lifts/${id}`
  if (type === "activity") return "/runs#activities"
  return "/runs"
}

export default function Dashboard() {
  const { workout } = useWorkout()
  const { data, isLoading } = useGetDashboard()
  const { data: profile, isLoading: loadingProfile } = useGetTrainingProfile({ query: { queryKey: getGetTrainingProfileQueryKey(), staleTime: 60_000 } })
  const modalities = dashboardCharts(profile?.dashboardModalities)
  const { data: runStats } = useGetRunStats({ weeks: dashboardWeeks }, {
    query: { queryKey: getGetRunStatsQueryKey({ weeks: dashboardWeeks }), enabled: !loadingProfile && modalities.includes("running"), staleTime: 60_000 },
  })
  const activities = useActivityProgress(modalities.some(m => m !== "running" && m !== "strength"))

  if (isLoading || loadingProfile) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-10 w-56" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-24" />)}
        </div>
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      </div>
    )
  }

  if (!data) return <div className="space-y-4">
    <p role="alert">Training history is unavailable.</p>
    <Link href="/workout" className="text-primary underline">{workout ? "Return to workout" : "Start workout"}</Link>
  </div>

  const summaryCards = modalities.flatMap(modality => {
    if (modality === "running") return [
      {
        title: "Total miles",
        value: runStats ? `${formatDistance(runStats.totalMiles)} mi` : "—",
        detail: `${formatDistance(data.runMileageThisWeek)} mi this week`,
        icon: Activity,
        tone: "text-primary",
        testId: "stat-dashboard-total-miles",
      },
      ...(modalities.length <= 2 ? [{
        title: "Longest run",
        value: runStats?.longestRun != null ? `${formatDistance(runStats.longestRun)} mi` : "—",
        detail: runStats?.avgPace != null ? `${formatPace(runStats.avgPace)} avg pace` : "Average pace —",
        icon: Trophy,
        tone: "text-amber-400",
        testId: "stat-dashboard-longest-run",
      }] : []),
    ]
    if (modality === "strength") return [{
      title: "Weekly tonnage",
      value: formatTonnage(data.tonnageThisWeek),
      detail: `${formatTonnage(data.tonnageThisMonth)} this month`,
      icon: Dumbbell,
      tone: "text-accent",
      testId: "stat-dashboard-weekly-tonnage",
    }]
    const activity = activities.data?.[modality]
    return [{
      title: chartLabels[modality],
      value: activity ? formatWorkoutDuration(activity.secondsThisWeek) : "—",
      detail: activity ? `This week · ${activity.sessionsThisWeek} session${activity.sessionsThisWeek === 1 ? "" : "s"}`
        : activities.isError ? "Time unavailable" : "Loading time…",
      icon: sports[modality].icon,
      tone: sports[modality].tone.split(" ").find(token => token.startsWith("text-")) ?? "text-primary",
      testId: `stat-dashboard-${modality}`,
    }]
  })
  summaryCards.push({
    title: "Workouts this week",
    value: String(data.workoutsThisWeek),
    detail: `${data.workoutsThisMonth} this month · All activities`,
    icon: Flame,
    tone: "text-rose-400",
    testId: "stat-dashboard-weekly-workouts",
  })

  const recentActivity = data.recentActivity.slice(0, 5)

  return (
    <div className="space-y-5 pb-3 animate-in fade-in zoom-in-95 duration-500">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary">Training overview</p>
          <h1 className="break-words text-3xl font-bold tracking-tight font-sans">
            {profile?.displayName ? `Welcome, ${profile.displayName.split(/\s+/)[0]}` : "Unified Fitness Training"}
          </h1>
        </div>
        {!workout && <Link href="/workout" data-testid="start-workout"
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 font-semibold text-white transition hover:bg-primary/90 sm:w-auto">
          <Play className="size-4 fill-current" />Start workout
        </Link>}
      </header>

      <section aria-label="Training summary" className={`grid grid-cols-2 gap-2.5 xl:gap-3 ${summaryCards.length === 3 || summaryCards.length === 6 ? "lg:grid-cols-3" : summaryCards.length > 3 ? "xl:grid-cols-4" : ""}`}>
        {summaryCards.map(({ title, value, detail, icon: Icon, tone, testId }) => (
          <Card key={title} data-testid={testId} className="min-w-0 border-border/70">
            <CardHeader className="flex flex-row items-center justify-between gap-1 px-3 pb-1 pt-3 sm:px-4 sm:pt-3.5">
              <CardTitle className="truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground sm:text-xs">{title}</CardTitle>
              <Icon className={`size-4 shrink-0 ${tone}`} />
            </CardHeader>
            <CardContent className="px-3 pb-3 pt-0 sm:px-4">
              <p className="truncate font-mono text-xl font-bold sm:text-2xl">{value}</p>
              <p className="mt-0.5 truncate text-[10px] text-muted-foreground sm:text-xs">{detail}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <DashboardProgress modalities={modalities} settings={<DashboardSettings location="chart" />} />

      <div className="grid grid-cols-1 items-start gap-3">
        <Card className="min-w-0 border-border/70">
          <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-border/50 px-4 py-3">
            <div>
              <CardTitle className="text-base font-semibold">Recent activity</CardTitle>
              <p className="mt-0.5 text-xs text-muted-foreground">Your latest training sessions</p>
            </div>
            <Link href={workout ? "/runs" : "/workout?tab=history"} data-testid="link-dashboard-all-activity" className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary hover:underline">
              {workout ? "Runs & activities" : "View all"} <ArrowRight className="size-3" />
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {recentActivity.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
                <Dumbbell className="size-6 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground">No workouts logged yet.</p>
                <div className="flex gap-3">
                  <Link href="/runs/new" data-testid="link-dashboard-log-run" className="text-xs font-semibold text-primary hover:underline">Log a run</Link>
                  <Link href="/lifts/new" data-testid="link-dashboard-log-lift" className="text-xs font-semibold text-accent hover:underline">Log a lift</Link>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-border/40">
                {recentActivity.map((activity) => {
                  const Icon = activity.type === "run" ? Activity : activity.type === "activity" ? Flame : Dumbbell
                  const tone = activity.type === "run"
                    ? "bg-primary/10 text-primary"
                    : activity.type === "activity"
                      ? "bg-amber-500/10 text-amber-400"
                      : "bg-accent/10 text-accent"
                  return (
                    <Link
                      key={`${activity.type}-${activity.id}`}
                      href={activityHref(activity.type, activity.id)}
                      data-testid={`link-dashboard-activity-${activity.type}-${activity.id}`}
                      className="flex min-w-0 items-center gap-2.5 px-3 py-2 transition-colors hover:bg-muted/30 sm:px-4"
                    >
                      <span className={`grid size-7 shrink-0 place-items-center rounded-full ${tone}`}>
                        <Icon className="size-3.5" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs font-medium sm:text-sm">{activity.summary}</span>
                      {activity.durationSeconds != null && <span className="shrink-0 font-mono text-xs text-muted-foreground">
                        {formatWorkoutDuration(activity.durationSeconds)}
                      </span>}
                      <time className="shrink-0 text-[10px] text-muted-foreground sm:text-xs">
                        {new Date(`${activity.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      </time>
                      <ArrowRight className="size-3 shrink-0 text-muted-foreground/60" />
                    </Link>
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
