import { trainingDate } from "@/lib/training"
import { useListLiftSessions } from "@workspace/api-client-react"
import { formatTonnage } from "@/lib/utils"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Link } from "wouter"
import { Plus, Dumbbell, Calendar, ChevronRight, ClipboardList } from "lucide-react"
import { Button } from "@/components/ui/button"

export default function LiftsList() {
  const { data: sessions, isLoading } = useListLiftSessions()

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight font-sans flex items-center gap-2">
            <Dumbbell className="size-8 text-accent" />
            Lifts
          </h1>
          <p className="text-muted-foreground mt-1">Your strength training sessions.</p>
        </div>

        <div className="flex gap-2 w-full sm:w-auto">
          {/* Template management — accessible from Lift section */}
          <Link href="/templates">
            <Button
              variant="outline"
              className="flex items-center gap-2 border-border/60 text-muted-foreground hover:text-foreground"
            >
              <ClipboardList className="size-4" />
              <span className="hidden sm:inline">Templates</span>
              <span className="sm:hidden">Templates</span>
            </Button>
          </Link>

          <Link
            href="/lifts/new"
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-accent text-accent-foreground hover:bg-accent/90 px-4 py-2 rounded-md font-medium transition-colors"
          >
            <Plus className="size-4" />
            Log Lift
          </Link>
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
                <CardContent className="p-6 flex items-center justify-between">
                  <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-8">
                    <div className="flex items-center gap-3">
                      <div className="p-3 bg-accent/10 rounded-lg text-accent">
                        <Calendar className="size-5" />
                      </div>
                      <div>
                        <p className="font-bold text-lg">
                          {trainingDate(session.date).toLocaleDateString(undefined, {
                            weekday: "short",
                            month: "long",
                            day: "numeric",
                          })}
                        </p>
                        <p className="text-sm text-muted-foreground flex items-center gap-2">
                          <span>{session.exerciseCount} exercises</span>
                          <span className="w-1 h-1 rounded-full bg-muted-foreground/30" />
                          <span>{session.setCount} total sets</span>
                        </p>
                      </div>
                    </div>

                    {session.notes && (
                      <p className="text-sm text-muted-foreground italic hidden md:block max-w-sm truncate">
                        "{session.notes}"
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-6 text-right">
                    <div>
                      <p className="text-sm text-muted-foreground uppercase font-bold tracking-wider">Volume</p>
                      <p className="font-mono text-xl font-bold text-accent">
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
