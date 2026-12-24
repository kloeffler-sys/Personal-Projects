import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react"
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query"
import { bindAthlete, sessionFetch } from "@workspace/api-client-react"
import { ArrowRight, Eye, EyeOff, LoaderCircle, LogOut, WifiOff } from "lucide-react"
import { Link, Redirect, useLocation, useSearch } from "wouter"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { authPath, returnPath } from "@/lib/account-path"
import { randomUuid } from "@/lib/uuid"
import { clearDrafts, hasSavedDraft, WorkoutProvider } from "@/workout/store"
import { useWorkout } from "@/workout/context"

type Athlete = { id: number; email: string }
const Account = createContext<Athlete | null>(null)
const base = import.meta.env.BASE_URL.replace(/\/$/, "")
const auth = "/api/auth/"
const changed = "uft.account-change"

function notifyTabs() {
  try { localStorage.setItem(changed, randomUuid()) } catch { /* Recheck the cookie on focus. */ }
}

function currentPath() {
  return returnPath(location.pathname.slice(base.length) + location.search + location.hash)
}

async function readAthlete(): Promise<Athlete | null> {
  const response = await fetch(auth + "me", { cache: "no-store" })
  if (response.status === 401) return null
  if (!response.ok) throw new Error("Couldn’t check your session.")
  return response.json()
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [path] = useLocation()
  const search = useSearch()
  const client = useQueryClient()
  const session = useQuery({
    queryKey: ["auth", "me"], queryFn: readAthlete, retry: false, refetchOnWindowFocus: "always",
  })
  useEffect(() => {
    // Reload after account changes in another tab, including restored pages.
    const sync = (event: StorageEvent) => {
      if (event.key === changed) {
        client.clear()
        window.location.reload()
      }
    }
    const restore = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload() }
    addEventListener("storage", sync)
    addEventListener("pageshow", restore)
    return () => {
      removeEventListener("storage", sync)
      removeEventListener("pageshow", restore)
    }
  }, [client])

  const signup = path === "/create-account"
  const entry = signup || path === "/sign-in"
  const destination = returnPath(new URLSearchParams(search).get("returnTo"))
  const target = destination === "/join" ? destination + location.hash : destination
  if (import.meta.env.PROD && session.data === undefined &&
      (session.isPaused || !navigator.onLine || session.error instanceof TypeError)) {
    return <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-sm space-y-4" role="status">
        <WifiOff className="mx-auto size-8 text-muted-foreground" aria-hidden />
        <h1 className="text-2xl font-semibold tracking-tight">You're offline.</h1>
        {hasSavedDraft() && <p>Your in-progress workout is saved on this device.</p>}
        <p className="text-sm text-muted-foreground">Reconnect to open your training log.</p>
        <Button className="h-11 px-6" onClick={() => window.location.reload()}>Try again</Button>
      </div>
    </main>
  }
  if (session.isPending || (session.isError && !session.data)) {
    return <main className="grid min-h-dvh place-items-center px-5 text-sm text-muted-foreground">
      {session.isError ? <div role="alert" className="space-y-3 text-center">
        <p>Couldn’t check your session. Check your connection and try again.</p>
        <Button onClick={() => session.refetch()}>Try again</Button>
      </div> : <p role="status">Checking your session…</p>}
    </main>
  }
  if (!session.data) {
    return entry ? <Credentials key={path} signup={signup} target={target} />
      : <Redirect replace to={authPath(false, currentPath())} />
  }
  if (entry) return <Redirect replace to={target} />
  return <AthleteWorkspace key={session.data.id} user={session.data}>{children}</AthleteWorkspace>
}

function AthleteWorkspace({ user, children }: { user: Athlete; children: ReactNode }) {
  // A new user gets a new cache and workout provider, even on a focus refetch.
  const [client] = useState(() => {
    const data = new QueryClient()
    clearDrafts(user.id)
    bindAthlete(user.id, () => {
      data.clear()
      // Preserve this athlete’s own draft through reauthentication.
      window.location.replace(base + authPath(false, currentPath()))
    })
    return data
  })
  useEffect(() => () => client.clear(), [client])
  return <Account.Provider value={user}>
    <QueryClientProvider client={client}>
      <WorkoutProvider userId={user.id}>{children}</WorkoutProvider>
    </QueryClientProvider>
  </Account.Provider>
}

function Credentials({ signup, target }: { signup: boolean; target: string }) {
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  const [claim, setClaim] = useState(false)
  const [error, setError] = useState("")
  const action = signup ? "Create account" : "Sign in"
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError("")
    try {
      const response = await fetch(auth + (signup ? "signup" : "login"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(form)),
      })
      const result = await response.json()
      if (!response.ok) {
        if (result.code === "claim_required") setClaim(true)
        setError(result.error || "Couldn’t sign in. Try again.")
        setBusy(false)
        return
      }
      clearDrafts(result.id)
      notifyTabs()
      window.location.replace(base + target)
    } catch {
      setBusy(false)
      setError("Couldn’t reach your training log. Try again.")
    }
  }

  return <main className="grid min-h-dvh place-items-center bg-background px-4 py-10">
    <div className="w-full max-w-[26rem] space-y-6">
      <div className="flex items-center justify-center gap-3 font-semibold tracking-tight">
        <span className="grid size-10 place-items-center rounded-xl bg-muted font-mono text-sm font-bold text-foreground">UFT</span>
        Unified Fitness Training
      </div>
      <Card className="space-y-6 rounded-2xl p-6 shadow-xl shadow-black/5 sm:p-8">
        <header className="space-y-1.5">
          <h1 className="text-3xl font-bold tracking-tight">{signup ? "Create your account" : "Welcome back"}</h1>
          <p className="text-sm text-muted-foreground">{signup
            ? "Keep your workouts, training plans and records together."
            : "Sign in to your training log."}</p>
        </header>
        <form className="space-y-4" onSubmit={submit}>
          <label className="block space-y-1.5 text-sm font-medium">Email
            <Input required type="email" name="email" autoComplete="email" maxLength={254} autoCapitalize="none"
              className="h-11 rounded-lg text-base" placeholder="you@example.com" />
          </label>
          <div className="space-y-1.5">
            <label htmlFor="password" className="text-sm font-medium">Password</label>
            <div className="relative">
              <Input required id="password" name="password" type={visible ? "text" : "password"}
                className="h-11 rounded-lg pr-12 text-base" minLength={signup ? 12 : undefined} maxLength={256}
                autoComplete={signup ? "new-password" : "current-password"} />
              <Button type="button" size="icon" variant="ghost" aria-label={visible ? "Hide password" : "Show password"}
                className="absolute right-0 top-0 size-11 text-muted-foreground" onClick={() => setVisible(v => !v)}>
                {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </Button>
            </div>
            {signup && <p className="text-xs text-muted-foreground">Use at least 12 characters.</p>}
          </div>
          {claim && <label className="block space-y-1.5 text-sm font-medium">One-time setup code
            <Input type="password" name="claimCode" required autoComplete="off" className="h-11 text-base" />
          </label>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="h-11 w-full gap-2 rounded-lg font-semibold" disabled={busy}>
            {action}{busy ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
          </Button>
        </form>
        <p className="border-t pt-5 text-center text-sm text-muted-foreground">
          {signup ? "Already have an account? " : "New to UFT? "}
          <Link className="font-semibold text-primary hover:underline" href={authPath(!signup, target)}>
            {signup ? "Sign in" : "Create account"}
          </Link>
        </p>
      </Card>
    </div>
  </main>
}

export function AccountSettings() {
  const user = useContext(Account)
  const { workout } = useWorkout()
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function logout() {
    if (workout && !window.confirm("Signing out will discard the unsaved workout on this device. Sign out?")) return
    setBusy(true)
    setError(false)
    try {
      const result = await sessionFetch(auth + "logout", { method: "POST" })
      if (!result.ok) throw new Error()
      client.clear()
      clearDrafts()
      notifyTabs()
      window.location.replace(base + "/sign-in")
    } catch {
      setError(true)
      setBusy(false)
    }
  }
  return <div className="flex min-w-0 flex-wrap items-center gap-3 text-sm">
    <span className="max-w-52 truncate text-muted-foreground">{user?.email}</span>
    <Button size="sm" variant="outline" className="gap-2" disabled={busy} onClick={logout}>
      <LogOut className="size-4" /> Sign out
    </Button>
    {error && <p role="alert">Sign out failed. Try again.</p>}
  </div>
}
