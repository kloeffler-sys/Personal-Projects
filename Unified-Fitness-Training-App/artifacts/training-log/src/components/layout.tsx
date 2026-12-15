import { Link, useLocation } from "wouter"
import { Activity, Dumbbell, LayoutDashboard, LineChart, Plus, Calendar, Trophy, Timer, ArrowRight, Settings } from "lucide-react"

import { getGetTrainingProfileQueryKey, useGetTrainingProfile } from "@workspace/api-client-react"
import { ProfileIcon } from "@/components/dashboard-settings"
import { Stopwatch } from "@/workout/store"
import { useWorkout } from "@/workout/context"

export function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation()
  const { workout } = useWorkout()
  const { data: profile } = useGetTrainingProfile({ query: { queryKey: getGetTrainingProfileQueryKey(), staleTime: 60_000 } })
  const onWorkout = location === "/workout"

  // Desktop sidebar nav — ordered for visual grouping
  const desktopNav = [
    { icon: LayoutDashboard, label: "Dashboard", href: "/" },
    { icon: Timer,           label: "Workout",   href: "/workout" },
    { icon: Activity,        label: "Runs",      href: "/runs" },
    { icon: Dumbbell,        label: "Lifts",     href: "/lifts" },
    { icon: LineChart,       label: "Progress",  href: "/progress" },
    { icon: Trophy,          label: "PRs",       href: "/prs" },
    { icon: Calendar,        label: "Calendar",  href: "/calendar" },
    { icon: Settings,        label: "Settings",  href: "/settings" },
  ]

  // Mobile bottom nav — exactly 5 tabs as specified
  const mobileNav = [
    { icon: LayoutDashboard, label: "Dashboard", href: "/" },
    { icon: Activity,        label: "Run",       href: "/runs" },
    { icon: Dumbbell,        label: "Lift",      href: "/lifts" },
    { icon: LineChart,       label: "Progress",  href: "/progress" },
    { icon: Calendar,        label: "Calendar",  href: "/calendar" },
  ]

  const isActive = (href: string) =>
    location === href || (href !== "/" && location.startsWith(href))

  return (
    <div className="flex h-[100dvh] w-full bg-background dark:bg-background">
      {/* ── Desktop sidebar ─────────────────────────────────────────────── */}
      <nav className="w-16 md:w-64 flex-shrink-0 overflow-y-auto border-r border-border bg-card flex flex-col justify-between hidden sm:flex">
        <div className="p-4 flex flex-col gap-6">
          {/* Logo */}
          <div className="flex items-center gap-3 px-2 pt-1">
            <div className="size-8 bg-primary rounded-md flex items-center justify-center text-primary-foreground font-bold font-mono text-xs tracking-tight shrink-0">
              UFT
            </div>
            <span className="font-bold text-lg hidden md:block tracking-tight leading-tight">
              Unified Fitness<br />Training
            </span>
          </div>

          {/* Nav items */}
          <div className="flex flex-col gap-1">
            {desktopNav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-label={item.label} title={item.label}
                aria-current={isActive(item.href) ? "page" : undefined}
                className={`flex items-center gap-3 px-2 py-2 rounded-md transition-colors ${
                  isActive(item.href)
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <item.icon className="size-5 shrink-0" />
                <span className="hidden md:block font-medium">{item.label}</span>
              </Link>
            ))}
          </div>
        </div>

        {/* Quick-log buttons */}
        <div className="p-4 flex flex-col gap-2">
          <Link
            href="/runs/new"
            className="flex items-center justify-center md:justify-start gap-2 bg-primary text-primary-foreground hover:bg-primary/90 p-2 md:px-4 md:py-2 rounded-md transition-colors font-medium"
          >
            <Plus className="size-5 shrink-0" />
            <span className="hidden md:block">Log Run</span>
          </Link>
          <Link
            href="/lifts/new"
            className="flex items-center justify-center md:justify-start gap-2 bg-accent text-accent-foreground hover:bg-accent/90 p-2 md:px-4 md:py-2 rounded-md transition-colors font-medium"
          >
            <Plus className="size-5 shrink-0" />
            <span className="hidden md:block">Log Lift</span>
          </Link>
          <div className="mt-2 border-t border-border/70 pt-3">
            <Link href="/profile" aria-label="Profile" title="Profile"
              className={`flex items-center gap-3 rounded-xl py-2 md:px-2 hover:bg-muted ${isActive("/profile") ? "bg-primary/10" : ""}`}>
              <ProfileIcon name={profile?.displayName} />
              <div className="hidden min-w-0 md:block">
                <div className="truncate text-sm font-semibold">{profile?.displayName || "Profile"}</div>
                <div className="truncate text-xs text-muted-foreground">{profile?.displayName ? "Profile" : "Goals & preferences"}</div>
              </div>
            </Link>
          </div>
        </div>
      </nav>

      {/* ── Mobile bottom nav (exactly 5 tabs) ──────────────────────────── */}
      <nav className="sm:hidden fixed bottom-0 left-0 right-0 h-16 border-t border-border bg-card flex items-center z-50">
        {mobileNav.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`flex flex-col items-center justify-center gap-0.5 flex-1 h-full transition-colors ${
              isActive(item.href) ? "text-primary" : "text-muted-foreground"
            }`}
          >
            <item.icon className="size-5 shrink-0" />
            <span className="text-[10px] font-semibold">{item.label}</span>
          </Link>
        ))}
      </nav>

      {/* ── Page content ─────────────────────────────────────────────────── */}
      <main key={location} className="min-w-0 flex-1 overflow-auto pb-20 sm:pb-0 relative">
        <div className="max-w-6xl mx-auto p-4 md:p-8 min-h-full">
          {!onWorkout && <div className="mb-4 flex items-center justify-between gap-2 sm:hidden">
            {workout || location === "/" ? <span /> : <Link href="/workout" className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Timer className="size-4" />Start workout
            </Link>}
            <div className="flex items-center gap-2">
              <Link href="/settings" title="Settings" aria-label="Settings" aria-current={isActive("/settings") ? "page" : undefined}
                className="grid size-10 place-items-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted aria-[current=page]:text-primary">
                <Settings className="size-5" />
              </Link>
              <Link href="/profile" aria-label="Profile" data-testid="link-profile-header" className="inline-flex h-10 items-center gap-2 rounded-full border border-border/70 bg-card pl-1 pr-3 text-xs font-semibold">
                <ProfileIcon name={profile?.displayName} /> Profile
              </Link>
            </div>
          </div>}
          {workout && !onWorkout && <Link href="/workout" className="mb-5 flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-400/[.07] px-4 py-3 text-emerald-300">
            <Timer className="size-5 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">Return to {workout.name.trim() || "workout"}</span>
            <span className="text-xs font-medium">{workout.startedAt === null && "Paused "}<Stopwatch workout={workout} /></span>
            <ArrowRight className="size-4 shrink-0" />
          </Link>}
          {children}
        </div>
      </main>
    </div>
  )
}
