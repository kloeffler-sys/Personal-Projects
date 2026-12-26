import type { RaceEvent, Run, TrainingProfile } from "@workspace/api-client-react"
import { addDays, dayDifference, mileMeters, planSessionCounts, planStatus, weekOf, type PlanSession } from "@workspace/planning"
import { planOffer } from "./event-plan.ts"
import { rankedTemplates, templateScore } from "./plan-recommendations.ts"
import type { PrebuiltTemplate, TrainingPlan } from "./plans.ts"
import { runTypes, trainingDate } from "./training.ts"
import { tipSources } from "./training-tip-sources.ts"
import { matchesScheduledRace, upcomingRaces } from "./upcoming-races.ts"

type LoggedRun = Pick<Run, "date" | "type" | "distanceMiles" | "durationSeconds">
type Session = PlanSession & { planId: number; creator?: string }
type TipProfile = Pick<TrainingProfile, "primarySport" | "focusAreas" | "favoriteModalities" | "trainingDaysPerWeek" | "weekStartsOn">
export type TipInput = {
  today: string
  runs: LoggedRun[]
  lifts: { date: string }[]
  activities: { date: string }[]
  profile: TipProfile
  plans: TrainingPlan[]
  events: RaceEvent[]
  templates: PrebuiltTemplate[]
}
type Action = { label: string; href: string }
export type TrainingTip = {
  key: string
  title: string
  text: string
  reason: string
  source?: typeof tipSources[keyof typeof tipSources]
  action: Action
  secondary?: Action
  expires: string
}

const weekday = (day: string) => trainingDate(day).toLocaleDateString("en-US", { weekday: "long" })
const miles = (value: number) => Number(value.toFixed(2)) + " mi"
const calendar = (date: string, label: string) => ({ label, href: "/calendar?date=" + date })
const signature = (s: Session) => [s.planId, s.id, s.date, s.time, s.durationMinutes, s.distanceMiles].join(".")
const available = (n?: number): n is number => n != null && Number.isFinite(n) && n > 0
function checkWith(sessions: Session[]) {
  const creator = sessions.find(s => s.creator)?.creator
  return creator ? " Check with " + creator + ", who made this plan." : ""
}

function planned(plans: TrainingPlan[], from: string) {
  const unique = new Map<string, Session>()
  for (const plan of plans) {
    for (const s of plan.programming.sessions) {
      if (s.date < from || s.status !== "planned" || !planSessionCounts(plan, s) || planStatus(plan, s.date) !== "active") continue
      const key = [s.date, s.sport, s.title.trim().replace(/\s+/g, " ").toLowerCase()].join("|")
      const other = unique.get(key)
      if (other) {
        other.creator ??= plan.following?.creatorName
        other.competition ||= s.competition
        other.distanceMiles ??= s.distanceMiles
        continue
      }
      unique.set(key, { ...s, planId: plan.id, creator: plan.following?.creatorName })
    }
  }
  return [...unique.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "24:00").localeCompare(b.time ?? "24:00"))
}

// The minimum numbers of workouts, runs and covered weeks are product choices.
// So are the 80% race-week comparison, typed time coverage and the half-time
// threshold for hard running. None of those cutoffs comes from a study.
function longRun(upcoming: Session[], runs: LoggedRun[]): TrainingTip | undefined {
  let jump: { session: Session; longest: number; ratio: number } | undefined
  for (const session of upcoming) {
    if (session.sport !== "run" || session.competition || !available(session.distanceMiles)) continue
    const from = addDays(session.date, -30)
    const before = runs.filter(r => r.date >= from && r.date < session.date)
    if (before.length < 4 || before.some(r => !available(r.distanceMiles))) continue
    const longest = before.reduce((best, r) => Math.max(best, r.distanceMiles), 0)
    const ratio = session.distanceMiles / longest
    if (ratio > 1.1 + Number.EPSILON && (!jump || ratio > jump.ratio)) jump = { session, longest, ratio }
  }
  if (!jump) return
  const { session, longest, ratio } = jump
  const percent = Number(((ratio - 1) * 100).toFixed(1))
  return {
    key: "long-run:" + signature(session), expires: addDays(session.date, 1), title: "A longer run",
    text: weekday(session.date) + "'s " + miles(session.distanceMiles!) + " run is " + percent +
      "% longer than your longest run in the past 30 days (" + miles(longest) + ")." + checkWith([session]),
    reason: "In a study of about 5,200 runners, runs more than 10% longer than the longest run of the previous 30 days went with a higher rate of overuse injuries. It shows a link, not a cause, and can't predict what happens to you.",
    source: tipSources.A, action: calendar(session.date, "View session"),
  }
}

function raceWeek({ plans, events, today }: TipInput, sessions: Session[], runs: LoggedRun[]): TrainingTip | undefined {
  const race = upcomingRaces(events, plans, today)[0]
  if (!race || race.date <= today || race.date > addDays(today, 14)) return
  const copy = sessions.find(s => s.competition && (race.event ? matchesScheduledRace(race.event, s)
    : s.date === race.date && s.title === race.name && (s.time ?? null) === race.startTime))
  if ((race.event?.sport ?? copy?.sport) !== "run") return
  const meters = race.event?.distanceMeters ?? (copy?.distanceMiles ?? 0) * mileMeters
  if (meters < 10000) return

  const from = addDays(race.date, -7)
  const end = from > today ? today : addDays(from, -1)
  const baseline = addDays(end, -27)
  const past = runs.filter(r => r.date >= baseline && r.date <= end)
  const logged = runs.filter(r => r.date >= from && r.date < race.date)
  const scheduled = sessions.filter(s => s.sport === "run" && s.date >= from && s.date < race.date)
  if ([...past, ...logged, ...scheduled].some(r => !available(r.distanceMiles))) return
  const pending = scheduled.filter(s => s.date >= today)
  const average = past.reduce((sum, r) => sum + r.distanceMiles, 0) / 4
  const total = logged.reduce((sum, r) => sum + r.distanceMiles, 0) + pending.reduce((sum, s) => sum + s.distanceMiles!, 0)
  if (!average || total <= average * 0.8) return
  return {
    key: ["race-week", race.key, race.date, race.startTime, meters].join(":"), expires: race.date, title: "Race week mileage",
    text: "You have " + miles(total) + " in the week before " + race.name + ". Your recent average is " +
      miles(average) + "." + checkWith(copy ? [copy, ...pending] : pending),
    reason: "Endurance studies found better time-trial results after tapers of up to three weeks that cut volume by 41–60% while keeping intensity and frequency the same. The right amount varies by athlete.",
    source: tipSources.B, action: calendar(from, "View week"),
  }
}

const endurance = { run: "a run", cycling: "a ride", swimming: "a swim", rowing: "a row" }
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

function closeSessions(upcoming: Session[]): TrainingTip | undefined {
  const timed = upcoming.filter(s => s.time && !s.competition)
  for (let i = 0; i < timed.length; i++) {
    const first = timed[i]
    if (!first.durationMinutes) continue
    const end = minutes(first.time!) + first.durationMinutes
    for (const second of timed.slice(i + 1)) {
      if (second.date !== first.date || minutes(second.time!) - end >= 180) break
      const sport = first.sport === "strength" ? second.sport : second.sport === "strength" ? first.sport : undefined
      if (!sport || !(sport in endurance)) continue
      return {
        key: "spacing:" + signature(first) + ":" + signature(second), expires: addDays(first.date, 1),
        title: "Two sessions close together",
        text: weekday(first.date) + " has lifting and " + endurance[sport as keyof typeof endurance] +
          " less than 3 hours apart." + checkWith([first, second]),
        reason: "A review of 43 studies found that combining the two didn't reduce muscle or maximal strength gains. Explosive strength gains were smaller, mostly when both were in the same session instead of at least 3 hours apart.",
        source: tipSources.C, action: calendar(first.date, "View day"),
      }
    }
  }
  return undefined
}

function hardRunning(recent: LoggedRun[], expires: string): TrainingTip | undefined {
  if (recent.some(r => !available(r.durationSeconds))) return
  const typed = recent.filter(r => r.type !== "Other" && runTypes.includes(r.type))
  const time = (runs: LoggedRun[]) => runs.reduce((sum, run) => sum + run.durationSeconds, 0)
  const duration = time(typed)
  if (typed.length < 8 || duration < time(recent) * 0.8) return
  const hard = time(typed.filter(r => ["Tempo", "Interval", "Race"].includes(r.type)))
  if (hard <= duration / 2) return
  return {
    key: "intensity", expires, title: "Your mix of runs",
    text: Math.round(100 * hard / duration) + "% of your running time in the past 4 weeks was Tempo, Interval or Race.",
    reason: "Endurance athletes usually do most of their training at low intensity. Studies don't show one best split for everyone. This uses the run types you picked, so a mislabeled run changes the number.",
    source: tipSources.D, action: { label: "See your runs", href: "/workout?tab=history&sport=run" },
  }
}

function profilePlan({ plans, templates, profile, events, today }: TipInput, expires: string): TrainingTip | undefined {
  const { primarySport, focusAreas, favoriteModalities, trainingDaysPerWeek } = profile
  // The profile API creates these preferences for every new account. Written
  // goals and notes are deliberately outside the input to these rules.
  if (primarySport === "running" && focusAreas.join() === "Endurance" &&
    favoriteModalities.join() === "running" && trainingDaysPerWeek === 5) return
  if (plans.some(plan => ["active", "upcoming"].includes(planStatus(plan, today))) || planOffer(events, plans, today)) return
  const template = rankedTemplates(templates, profile)[0]
  if (!template || templateScore(template, profile) <= 0) return
  return {
    key: "profile-plan", expires, title: "A plan for your profile",
    text: template.name + " matches your profile: " + template.focusAreas.join(", ") + " focus, " + template.totalWeeks + " weeks.",
    reason: "Matched to your primary sport and focus areas. It sets phases and weekly targets, and you choose the workouts.",
    action: { label: "Look at the plan", href: "/progress?tab=plans&new=1&template=" + encodeURIComponent(template.key) },
  }
}

export function trainingTips(input: TipInput, hidden: Record<string, string> = {}) {
  const { today, plans, profile, lifts, activities } = input
  const runs = input.runs.filter(r => r.date <= today)
  const pastWeek = addDays(today, -7)
  const sessions = planned(plans, pastWeek)
  const open = sessions.filter(s => s.date >= pastWeek && s.date < today)
  const through = addDays(today, 6)
  const coming = sessions.filter(s => s.date >= today && s.date <= through)
  const days = [...runs, ...lifts, ...activities].map(w => dayDifference(w.date, today))
  const enough = new Set(days.filter(n => n >= 0 && n < 28).map(n => Math.floor(n / 7))).size >= 3
  const recentStart = addDays(today, -27)
  const recent = runs.filter(r => r.date >= recentStart)
  const runner = profile.primarySport === "running" || profile.primarySport === "hybrid"
  const expires = addDays(today, 28)
  const tips: TrainingTip[] = []
  function add(tip?: TrainingTip) {
    if (tip && !(hidden[tip.key] > today)) tips.push(tip)
  }

  if (open.length) add({
    key: "unfinished:" + open.map(signature).join(","), expires: addDays(open[0].date, 8), title: "Unfinished sessions",
    text: open.length === 1 ? "1 session from the past week is still open. Log, link or skip it so your plan matches what you did." :
      open.length + " sessions from the past week are still open. Log, link or skip them so your plan matches what you did.",
    reason: "These sessions are still marked as planned. Completed and skipped sessions are excluded.",
    action: calendar(open[0].date, "Review"),
  })
  if (enough) {
    add(longRun(coming, runs))
    add(raceWeek(input, sessions, runs))
  }
  if (profile.focusAreas.some(f => f === "Power" || f === "Speed")) add(closeSessions(coming))
  if (enough && (runner || profile.focusAreas.includes("Endurance"))) add(hardRunning(recent, expires))
  if (enough && runner && recent.length >= 8 && !lifts.some(l => l.date >= recentStart && l.date <= today) &&
    !sessions.some(s => s.sport === "strength" && s.date >= today)) add({
    key: "strength", expires, title: "Strength work",
    text: "You haven't logged strength work in the past 4 weeks.",
    reason: "In studies of middle- and long-distance runners, heavy lifting and plyometrics improved running economy by a small to moderate amount. If you're new to lifting, learn the movements with someone qualified first.",
    source: tipSources.E, action: { label: "Browse templates", href: "/templates" },
  })
  const nextWeek = weekOf(today, profile.weekStartsOn, -1)
  const weekEnd = addDays(nextWeek, 6)
  const next = sessions.filter(s => s.date >= nextWeek && s.date <= weekEnd && s.sport !== "mobility" && s.sport !== "sauna")
  const count = new Set(next.map(s => s.date)).size
  if (available(profile.trainingDaysPerWeek) && count > profile.trainingDaysPerWeek) add({
    key: "training-days:" + nextWeek, expires: nextWeek, title: "Next week’s schedule",
    text: "Next week has " + count + " training days. Your profile says " + profile.trainingDaysPerWeek + "." + checkWith(next),
    reason: "This compares your schedule with your profile. It isn't based on research.",
    action: calendar(nextWeek, "View week"), secondary: { label: "Edit profile", href: "/profile" },
  })
  add(profilePlan(input, expires))
  return tips.slice(0, 2)
}
