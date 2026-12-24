import { Link, useLocation, useSearch } from "wouter"
import { LayoutDashboard, LineChart, Plus, Calendar, Trophy, Timer, ArrowRight, Settings } from "lucide-react"

import { getGetTrainingProfileQueryKey, useGetTrainingProfile } from "@workspace/api-client-react"
import { ProfileIcon } from "@/components/dashboard-settings"
import { Stopwatch } from "@/workout/store"
import { useWorkout } from "@/workout/context"

export function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation()
  const { workout } = useWorkout()
  const { data: profile } = useGetTrainingProfile({ query: { queryKey: getGetTrainingProfileQueryKey(), staleTime: 60_000 } })
  const history = new URLSearchParams(useSearch()).get("tab") === "history"
  const onWorkout = location === "/workout" && !history
  const logging = location === "/activities/new"

  const mobileNav = [
    { icon: LayoutDashboard, label: "Dashboard", href: "/" },
    { icon: Timer,           label: "Workout",   href: "/workout" },
    { icon: LineChart,       label: "Progress",  href: "/progress" },
    { icon: Trophy,          label: "PRs",       href: "/prs" },
    { icon: Calendar,        label: "Calendar",  href: "/calendar" },
  ]
  const desktopNav = [...mobileNav, { icon: Settings, label: "Settings", href: "/settings" }]

  const isActive = (href: string) =>
    location === href || (href !== "/" && location.startsWith(href + "/")) ||
    (href === "/workout" && (location.startsWith("/workouts/") || location.startsWith("/lifts/") || location.startsWith("/templates")))

  return (
    // Keep the scroll container and its sticky workout timer below the status bar.
    <div className="flex h-[100dvh] w-full bg-background pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      {/* ── Desktop sidebar ─────────────────────────────────────────────── */}
      <nav className="w-16 md:w-64 flex-shrink-0 overflow-y-auto border-r border-border bg-card flex flex-col justify-between hidden sm:flex">
        <div className="p-4 flex flex-col gap-6">
          {/* Logo */}
          <div className="flex items-center gap-3 px-2 pt-1">
            <div className="size-8 bg-muted rounded-md flex items-center justify-center text-foreground font-bold font-mono text-xs tracking-tight shrink-0">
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
                    ? "bg-primary/10 text-action-selected"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <item.icon className="size-5 shrink-0" />
                <span className="hidden md:block font-medium">{item.label}</span>
              </Link>
            ))}
          </div>
        </div>

        <div className="p-4 flex flex-col gap-2">
          <Link href="/activities/new" title="Log Activity" aria-label="Log Activity" aria-current={logging ? "page" : undefined}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-primary-button px-2 font-semibold text-primary-foreground hover:bg-primary hover:text-primary-hover-foreground">
            <Plus className="size-5 shrink-0" />
            <span className="hidden md:block">Log Activity</span>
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
      <nav className="sm:hidden fixed bottom-0 left-0 right-0 h-[var(--mobile-nav-height)] pb-[env(safe-area-inset-bottom)] border-t border-border bg-card flex items-center z-50">
        {mobileNav.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive(item.href) ? "page" : undefined}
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
      <main key={location} className="min-w-0 flex-1 overflow-auto pb-[calc(var(--mobile-nav-height)+1rem)] sm:pb-0 relative">
        <div className="max-w-6xl mx-auto p-4 md:p-8 min-h-full">
          {!(onWorkout && workout) && <div className="mb-4 flex items-center justify-between gap-2 sm:hidden">
            {logging ? <span /> : (
              <Link href="/activities/new" className="flex min-h-11 items-center gap-1 rounded-lg text-sm font-semibold text-primary">
                <Plus className="size-4" />Log Activity
              </Link>
            )}
            <div className="flex items-center gap-2">
              <Link href="/settings" title="Settings" aria-label="Settings" aria-current={isActive("/settings") ? "page" : undefined}
                className="grid size-11 place-items-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted aria-[current=page]:text-primary">
                <Settings className="size-5" />
              </Link>
              <Link href="/profile" aria-label="Profile" data-testid="link-profile-header" className="inline-flex h-11 items-center gap-2 rounded-full border border-border/70 bg-card pl-1 pr-3 text-xs font-semibold">
                <ProfileIcon name={profile?.displayName} /> Profile
              </Link>
            </div>
          </div>}
          {workout && !onWorkout && <Link href="/workout" className="mb-5 flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-action-selected">
            <Timer className="size-5 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">Return to {workout.name.trim() || "workout"}</span>
            <span className="text-xs font-medium tabular-nums">{workout.startedAt === null && "Paused "}<Stopwatch workout={workout} /></span>
            <ArrowRight className="size-4 shrink-0" />
          </Link>}
          {children}
        </div>
      </main>
    </div>
  )
}
