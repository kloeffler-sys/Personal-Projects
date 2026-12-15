import { formatWorkoutDuration } from "@/lib/workout-duration"
import { trainingDate } from "@/lib/training"
import { useListLiftSessions } from "@workspace/api-client-react"
import { formatTonnage } from "@/lib/utils"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Link } from "wouter"
import { Plus, Dumbbell, Calendar, ChevronRight, ClipboardList, Play, Timer } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function LiftsList() {
  const { data: sessions, isLoading } = useListLiftSessions()

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap justify-between items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight font-sans flex items-center gap-2">
            <Dumbbell className="size-8 text-accent" />
            Lifts
          </h1>
          <p className="text-muted-foreground mt-1">Your strength training sessions.</p>
        </div>

        <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex">
          <Button asChild className="col-span-2 gap-2 bg-accent text-slate-950 font-semibold hover:bg-accent/90">
            <Link href="/workout?type=strength" data-testid="link-start-lift">
              <Play className="size-4 fill-current" />Start lift
            </Link>
          </Button>
          <Button asChild variant="outline" className="gap-2">
            <Link href="/lifts/new"><Plus className="size-4" />Log lift</Link>
          </Button>
          <Button asChild variant="outline" className="gap-2">
            <Link href="/templates"><ClipboardList className="size-4" />Templates</Link>
          </Button>
        </div>
      </div>

      {/* ── Session list ─────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-4">
        {isLoading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-32 w-full" />
            ))}
          </div>
        ) : sessions?.length === 0 ? (
          <Card className="border-dashed">
            <CardContent className="p-12 text-center text-muted-foreground flex flex-col items-center justify-center gap-4">
              <div className="p-4 bg-accent/10 rounded-full text-accent">
                <Dumbbell className="size-8" />
              </div>
              <div>
                <p className="font-medium text-foreground">No lifts logged yet</p>
                <p className="text-sm mt-1">Time to move some iron.</p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 mt-2">
                <Link
                  href="/lifts/new"
                  className="text-sm font-medium bg-accent text-accent-foreground px-4 py-2 rounded-md hover:bg-accent/90"
                >
                  Log Your First Lift
                </Link>
                <Link
                  href="/templates"
                  className="text-sm font-medium border border-border px-4 py-2 rounded-md hover:bg-muted transition-colors text-muted-foreground"
                >
                  Browse Templates
                </Link>
              </div>
            </CardContent>
          </Card>
        ) : (
          sessions?.map((session, i) => (
            <Link key={session.id} href={`/lifts/${session.id}`}>
              <Card
                className="group hover:border-accent/50 transition-colors cursor-pointer animate-in fade-in slide-in-from-bottom-4"
                style={{ animationDelay: `${i * 50}ms`, animationFillMode: "both" }}
              >
                <CardContent className="flex items-center justify-between gap-3 p-4 sm:p-6">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="hidden sm:block p-3 bg-accent/10 rounded-lg text-accent">
                      <Calendar className="size-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-lg leading-tight break-words">
                        {session.name?.trim() || trainingDate(session.date).toLocaleDateString(undefined, {
                          weekday: "short", month: "long", day: "numeric", year: "numeric",
                        })}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                        {session.name?.trim() && (
                          <time dateTime={session.date}>
                            {trainingDate(session.date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                          </time>
                        )}
                        {session.durationSeconds != null && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Timer className="size-3.5" /><span className="sr-only">Duration</span>
                            <span>{formatWorkoutDuration(session.durationSeconds)}</span>
                          </span>
                        )}
                        <span>{session.exerciseCount} exercise{session.exerciseCount === 1 ? "" : "s"} · {session.setCount} set{session.setCount === 1 ? "" : "s"}</span>
                      </div>
                      {session.notes && (
                        <p className="mt-1 truncate text-sm text-muted-foreground italic">{session.notes}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-6 text-right">
                    <div>
                      <p className="text-xs text-muted-foreground uppercase font-bold tracking-wider">Volume</p>
                      <p className="font-mono text-sm sm:text-xl font-bold text-accent">
                        {formatTonnage(session.totalTonnage)}
                      </p>
                    </div>
                    <ChevronRight className="size-5 text-muted-foreground group-hover:text-accent transition-colors hidden sm:block" />
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))
        )}
      </div>
    </div>
  )
}
