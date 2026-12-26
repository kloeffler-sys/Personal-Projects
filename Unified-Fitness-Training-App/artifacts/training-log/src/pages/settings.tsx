import { AccountSettings } from "@/components/auth-gate"
import { Link, useLocation } from "wouter"
import { Bell, CalendarDays, LayoutDashboard, Palette, Plug } from "lucide-react"
import { AppearanceSettings } from "@/components/appearance-settings"
import { CalendarSettings } from "@/components/calendar-settings"
import { DashboardPreferences } from "@/components/dashboard-settings"
import { NotificationSettings } from "@/components/notification-settings"
import { GoogleCalendarCard } from "@/components/google-calendar-card"
import { StravaCard } from "@/components/strava-card"
import { DeviceCard } from "@/components/device-card"
import { WatchReview } from "@/components/watch-review"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"

const sections = [
  { path: "/settings", label: "Dashboard", icon: LayoutDashboard },
  { path: "/settings/calendar", label: "Calendar", icon: CalendarDays },
  { path: "/settings/appearance", label: "Appearance", icon: Palette },
  { path: "/settings/notifications", label: "Notifications", icon: Bell },
  { path: "/settings/connected-apps", label: "Connected apps", icon: Plug },
]

function ConnectedApps() {
  return <section aria-labelledby="connected-apps" className="space-y-5">
    <div className="space-y-1">
      <h2 id="connected-apps" className="text-xl font-bold tracking-tight">Connected apps</h2>
      <p className="text-sm text-muted-foreground">Import completed workouts or send planned sessions to Google Calendar.</p>
    </div>
    <WatchReview />
    <div className="grid gap-4">
      <GoogleCalendarCard />
      <DeviceCard provider="garmin" />
      <DeviceCard provider="coros" />
      <StravaCard />
    </div>
  </section>
}

export default function SettingsPage() {
  const [location] = useLocation()
  const path = location.replace(/\/$/, "")
  const current = sections.find(item => item.path === path) ?? sections[0]

  return <div className="mx-auto max-w-4xl space-y-6 pb-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
      <AccountSettings />
    </div>
    <nav aria-label="Settings sections" className="grid grid-cols-6 gap-1 rounded-2xl border border-border bg-card p-1.5 lg:grid-cols-5">
      {sections.map(({ path, label, icon: Icon }, index) => (
        <Link key={path} href={path} aria-current={path === current.path ? "page" : undefined}
          className={cn("flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-1 text-center text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-primary sm:gap-2 sm:text-sm lg:col-span-1 lg:text-xs xl:text-sm",
            index < 3 ? "max-lg:col-span-2" : "max-lg:col-span-3",
            path === current.path ? "bg-primary/10 text-action-selected" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
          <Icon aria-hidden className="size-4 shrink-0 max-[370px]:hidden" />{label}
        </Link>
      ))}
    </nav>
    <Card className="rounded-2xl p-4 sm:p-6">
      {current.path === "/settings" && <section className="space-y-5" aria-labelledby="chart-settings">
        <div className="space-y-1">
          <h2 id="chart-settings" className="text-xl font-bold tracking-tight">At a glance</h2>
          <p className="text-sm text-muted-foreground">Choose the activities to show in your dashboard summary and charts for the last seven days.</p>
        </div>
        <DashboardPreferences />
      </section>}
      {current.path === "/settings/calendar" && <CalendarSettings />}
      {current.path === "/settings/appearance" && <AppearanceSettings />}
      {current.path === "/settings/notifications" && <NotificationSettings />}
      {current.path === "/settings/connected-apps" && <ConnectedApps />}
    </Card>
  </div>
}
