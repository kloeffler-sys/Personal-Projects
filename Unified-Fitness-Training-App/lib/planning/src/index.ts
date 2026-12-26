import { z } from "zod"

// Calendar arithmetic uses date-only strings. The user's local "today" is
// supplied by the caller so DST transitions never change the number of days.
const day = 86_400_000
export function validDate(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * day).toISOString().slice(0, 10)
}

export type WeekStart = 0 | 1 | 6

// Workouts keep their actual dates. A change to this preference only regroups them.
export function weekOf(day: string, firstDay: WeekStart = 1, weeksAgo = 0) {
  return addDays(day, -((new Date(day).getUTCDay() - firstDay + 7) % 7) - 7 * weeksAgo)
}

// Date-only ISO values stay a whole number of days apart across DST.
export function dayDifference(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / day
}

export function countdown(date: string, today: string) {
  const days = dayDifference(today, date)
  if (days < 0) return null
  if (days === 0) return "Today"
  if (days === 1) return "Tomorrow"
  return days < 14 ? days + " days left" : Math.floor(days / 7) + " weeks left"
}

export function weeksBetween(start: string, target: string) {
  if (!validDate(start) || !validDate(target) || start > target) return 0
  return Math.floor((Date.parse(target) - Date.parse(start)) / (7 * day)) + 1
}

// Plans own inclusive calendar days. endedOn is the first day given back.
export type PlanDates = {
  id?: number; startDate?: string | null; inferredStartDate?: string; targetDate?: string | null
  createdAt?: Date | string; totalWeeks: number; endedOn?: string | null
  forGroup?: boolean; following?: unknown
}
export type PlanSlot = "personal" | "shared"

export function startOfPlan(plan: PlanDates) {
  if (plan.startDate) return plan.startDate
  if (plan.inferredStartDate) return plan.inferredStartDate
  if (typeof plan.createdAt === "string" && validDate(plan.createdAt)) return plan.createdAt
  if (!plan.createdAt) throw new Error("Missing plan start or creation date.")
  const created = new Date(plan.createdAt)
  return [created.getFullYear(), String(created.getMonth() + 1).padStart(2, "0"),
    String(created.getDate()).padStart(2, "0")].join("-")
}

export function plannedEndOfPlan(plan: PlanDates) {
  return plan.targetDate ?? addDays(startOfPlan(plan), plan.totalWeeks * 7 - 1)
}

export function endOfPlan(plan: PlanDates) {
  const last = plannedEndOfPlan(plan)
  return plan.endedOn && plan.endedOn <= last ? addDays(plan.endedOn, -1) : last
}

export function coversDate(plan: PlanDates, date: string) {
  return startOfPlan(plan) <= date && date <= endOfPlan(plan)
}

export function planStatus(plan: PlanDates, today: string) {
  if (plan.endedOn) return "ended"
  if (today < startOfPlan(plan)) return "upcoming"
  return today > plannedEndOfPlan(plan) ? "completed" : "active"
}

export function planSlot(plan: Pick<PlanDates, "forGroup" | "following">): PlanSlot {
  return plan.forGroup || plan.following ? "shared" : "personal"
}

export function plansOverlap(a: PlanDates, b: PlanDates) {
  const first = startOfPlan(a), second = startOfPlan(b)
  const start = first > second ? first : second
  return start <= endOfPlan(a) && start <= endOfPlan(b)
}

// A follower may have kept results outside the creator's revised dates.
// Preview the same extended personal plan that leaving will actually save.
export function personalCopyDates(plan: PlanDates & { programming: { sessions: { date: string }[]; restDays?: string[] } }) {
  let startDate = startOfPlan(plan), last = plannedEndOfPlan(plan)
  for (const date of [...plan.programming.sessions.map(s => s.date), ...(plan.programming.restDays ?? [])]) {
    if (date < startDate) startDate = date
    if (date > last) last = date
  }
  return { startDate, targetDate: plan.targetDate ? last : null, totalWeeks: weeksBetween(startDate, last), forGroup: false }
}

// Existing overlaps must not lock an athlete out of editing their schedule.
// A slot change or an extension always has to pass the full check.
export function planConflict<T extends PlanDates>(candidate: PlanDates, plans: readonly T[], original?: PlanDates) {
  const slot = planSlot(candidate)
  if (original && planSlot(original) === slot &&
      startOfPlan(candidate) >= startOfPlan(original) && endOfPlan(candidate) <= endOfPlan(original)) return
  const id = original?.id ?? candidate.id
  return plans.find(p => (id == null || p.id !== id) && planSlot(p) === slot && plansOverlap(candidate, p))
}

export function planSessionCounts(plan: Pick<PlanDates, "endedOn">, session: { date: string; status?: string }) {
  return !plan.endedOn || session.date < plan.endedOn || session.status === "completed" || session.status === "skipped"
}

// Include the starting day, through the day before the corresponding date
// next month. For a missing anniversary (e.g. Jan 31), stop at month end.
function lastDayOfWindow(start: string) {
  const date = new Date(start)
  const month = date.getUTCMonth()
  const last = new Date(Date.UTC(date.getUTCFullYear(), month + 2, 0)).getUTCDate()
  date.setUTCMonth(month + 1, Math.min(date.getUTCDate() - 1, last))
  return date.toISOString().slice(0, 10)
}

export const dateSchema = z.string().refine(validDate, "Use a valid calendar date.")
export const plannedRunTypes = ["Easy", "Tempo", "Interval", "Long Run", "Trail", "Other"] as const
export const workoutTypes = [
  "strength", "run", "track", "cycling", "swimming", "rowing", "skiing", "hiking", "elliptical",
  "stairmaster", "conditioning", "sports", "mobility", "sauna",
] as const
export const timedActivityNames = {
  track: "Track & Jumps", cycling: "Bike", swimming: "Swim", rowing: "Rowing", skiing: "Skiing", hiking: "Hike/Ruck",
  elliptical: "Elliptical", stairmaster: "StairMaster", conditioning: "Conditioning",
  sports: "Sports", mobility: "Mobility", sauna: "Sauna",
} as const
export const sportNames = { strength: "Strength", run: "Run", ...timedActivityNames } as const satisfies Record<typeof workoutTypes[number], string>

export const activityDetails = {
  rowing: [
    { value: "indoor-row", label: "Indoor row" }, { value: "water-row", label: "On-water row" },
  ],
  skiing: [
    { value: "cross-country-ski", label: "Cross-country ski" }, { value: "downhill-ski", label: "Downhill ski" },
    { value: "snowboard", label: "Snowboard" }, { value: "ski-erg", label: "SkiErg" },
  ],
  hiking: [
    { value: "hike", label: "Hike" }, { value: "ruck", label: "Ruck" }, { value: "walk", label: "Walk" },
  ],
  conditioning: [
    { value: "crossfit", label: "CrossFit" }, { value: "hyrox", label: "Hyrox" },
    { value: "hiit", label: "HIIT" }, { value: "circuit", label: "Circuit" },
  ],
  mobility: [
    { value: "yoga", label: "Yoga" }, { value: "mobility", label: "Mobility" },
    { value: "pilates", label: "Pilates" }, { value: "stretching", label: "Stretching" },
  ],
} as const
type DetailOption = typeof activityDetails[keyof typeof activityDetails][number]
export type ActivityDetail = DetailOption["value"]
export const activityDetailSchema = z.enum(Object.values(activityDetails).flat().map(d => d.value) as [ActivityDetail, ...ActivityDetail[]])
export function detailOptions(sport: string): readonly DetailOption[] {
  return Object.hasOwn(activityDetails, sport) ? activityDetails[sport as keyof typeof activityDetails] : []
}

export function activityLabel(sport: string, details: SportsDetails & { activityDetail?: string | null } = {}) {
  if (sport === "sports") return sportsLabel(details)
  return detailOptions(sport).find(d => d.value === details.activityDetail)?.label
    ?? (Object.hasOwn(sportNames, sport) ? sportNames[sport as keyof typeof sportNames] : "Activity")
}

export const swimUnitSchema = z.enum(["m", "yd"]).nullable()
export type SwimUnit = z.infer<typeof swimUnitSchema>
export type ActivityDistanceUnit = "mi" | "m" | "yd"

// The stored unit applies only to swims. Null on a legacy swim, or no unit on
// a plan target or aggregate, continues to mean miles.
export function activityDistanceUnit(sport: string, detail?: string | null, distanceUnit?: SwimUnit): ActivityDistanceUnit {
  if (sport === "swimming") return distanceUnit ?? "mi"
  return sport === "rowing" || (sport === "skiing" && detail === "ski-erg") ? "m" : "mi"
}
export function usesMeters(sport: string, detail?: string | null, distanceUnit?: SwimUnit) {
  return activityDistanceUnit(sport, detail, distanceUnit) === "m"
}
const metersPerMile = 1609.344
const yardsPerMile = 1760
export const metersToMiles = (meters: number) => Number((meters / metersPerMile).toFixed(5))
export const milesToMeters = (miles: number) => Math.round(miles * metersPerMile)
export function distanceToMiles(value: number, unit: ActivityDistanceUnit) {
  if (unit === "mi") return value
  return unit === "m" ? metersToMiles(value) : Number((value / yardsPerMile).toFixed(5))
}
export function milesToDistance(miles: number, unit: ActivityDistanceUnit) {
  if (unit === "mi") return miles
  return unit === "m" ? milesToMeters(miles) : Math.round(miles * yardsPerMile)
}
export function formatActivityDistance(miles: number, sport: string, detail?: string | null, milesText?: string, distanceUnit?: SwimUnit) {
  const unit = activityDistanceUnit(sport, detail, distanceUnit)
  if (unit === "mi") return (milesText ?? String(Number(miles.toFixed(2)))) + " mi"
  return milesToDistance(miles, unit).toLocaleString("en-US") + " " + unit
}
export function swimPaceSeconds(milesPerHour: number, distanceUnit?: SwimUnit) {
  return Math.round(3600 * 100 / ((distanceUnit === "m" ? metersPerMile : yardsPerMile) * milesPerHour))
}

// These are independent readings. A device can report either one, both, or neither.
export function stairStats({ floorsClimbed, stepsClimbed }: { floorsClimbed?: number | null; stepsClimbed?: number | null }) {
  const stats: string[] = []
  if (floorsClimbed != null) stats.push(floorsClimbed.toLocaleString("en-US") + (floorsClimbed === 1 ? " floor" : " floors"))
  if (stepsClimbed != null) stats.push(stepsClimbed.toLocaleString("en-US") + (stepsClimbed === 1 ? " step" : " steps"))
  return stats
}

export const sportTypes = [
  { value: "soccer", label: "Soccer" },
  { value: "football", label: "Football" },
  { value: "rugby", label: "Rugby" },
  { value: "basketball", label: "Basketball" },
  { value: "baseball", label: "Baseball" },
  { value: "softball", label: "Softball" },
  { value: "volleyball", label: "Volleyball" },
  { value: "lacrosse", label: "Lacrosse" },
  { value: "ice-hockey", label: "Ice hockey" },
  { value: "field-hockey", label: "Field hockey" },
  { value: "ultimate", label: "Ultimate" },
  { value: "tennis", label: "Tennis" },
  { value: "pickleball", label: "Pickleball" },
  { value: "golf", label: "Golf" },
  { value: "martial-arts", label: "Martial arts" },
  { value: "other", label: "Other" },
] as const
export const sportSessions = ["practice", "game"] as const
export type SportType = typeof sportTypes[number]["value"]
export const sportTypeSchema = z.enum(sportTypes.map(s => s.value) as [SportType, ...SportType[]])
export type SportSession = typeof sportSessions[number]
export type SportsDetails = {
  sportType?: SportType | null
  sportName?: string | null
  sportSession?: SportSession | null
}

// PATCH keeps omitted fields, so explicitly clear an empty name or toggle.
export function sportsPayload({ sportType, sportName, sportSession }: SportsDetails = {}) {
  return {
    sportType: sportType ?? null,
    sportName: sportType === "other" ? sportName?.trim() || null : null,
    sportSession: sportSession ?? null,
  }
}

export function sportsLabel({ sportType, sportName, sportSession }: SportsDetails) {
  const name = sportType === "other" ? sportName?.trim() || "Other sport"
    : sportTypes.find(s => s.value === sportType)?.label
  if (!name) return "Sports"
  return sportSession ? name + " " + sportSession : name
}

export const workoutTemplateUnavailable = "A workout template you picked is no longer available. Choose another."

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid start time.")

export function eventFields(sport?: string | null) {
  const distance = !!sport && ["run", "cycling", "swimming", "rowing", "skiing", "hiking"].includes(sport)
  return { distance, time: distance || !sport || sport === "conditioning" }
}

export const eventDistanceUnits = ["mi", "km", "m", "yd"] as const
export type EventDistanceUnit = typeof eventDistanceUnits[number]

const eventProperties = z.object({
  name: z.string().trim().min(1, "Enter an event name.").max(100, "Limit the event name to 100 characters."),
  date: dateSchema,
  startTime: timeOfDay.nullish(),
  sport: z.enum(workoutTypes).nullish(),
  distanceMeters: z.number().positive().max(99999999.99)
    .refine(n => Number(n.toFixed(2)) === n, "Use up to two decimal places in meters.").nullish(),
  distanceUnit: z.enum(eventDistanceUnits).nullish(),
  goalTimeSeconds: z.number().int().min(1).max(359999).nullish(),
  goal: z.string().trim().max(100, "Limit the goal to 100 characters.").transform(value => value || null).nullish(),
  location: z.string().trim().max(150, "Limit the location to 150 characters.").nullish(),
  notes: z.string().trim().max(2000, "Limit notes to 2,000 characters.").nullish(),
}).strict()

// PATCH validates the supplied fields first, then applies this same rule to
// the complete event, including the sport and unit it already had.
export function validEventGoal(event: z.infer<typeof eventProperties>) {
  const allowed = eventFields(event.sport)
  return (event.distanceMeters == null) === (event.distanceUnit == null)
    && (allowed.distance || event.distanceMeters == null)
    && (allowed.time || event.goalTimeSeconds == null)
}

export const eventInputSchema = eventProperties.refine(validEventGoal, "Check the distance, unit and time for this activity.")
export const eventPatchSchema = eventProperties.partial().extend({ planPromptHidden: z.boolean().optional() })
  .refine(patch => Object.keys(patch).length > 0)

// Calendar races can span multiple days. Competition sessions allow the full
// event range converted to whole minutes and hundredths of a mile.
const competitionLimits = { minutes: Math.ceil(359999 / 60), miles: Math.round(99999999.99 / metersPerMile * 100) / 100 }
const trainingLimits = { minutes: 1440, miles: 999.99 }
export function sessionLimits(competition?: boolean) {
  return competition ? competitionLimits : trainingLimits
}

export const sessionFields = z.object({
  id: z.string().uuid(),
  date: dateSchema,
  time: timeOfDay.optional(),
  sport: z.enum(workoutTypes),
  templateId: z.number().int().positive().max(2147483647).optional(),
  activityDetail: activityDetailSchema.optional(),
  sportType: sportTypeSchema.optional(),
  sportName: z.string().trim().min(1).max(40).optional(),
  sportSession: z.enum(sportSessions).optional(),
  title: z.string().trim().min(1, "Name each session.").max(150),
  durationMinutes: z.number().int().min(1).max(competitionLimits.minutes).optional(),
  competition: z.boolean().optional(),
  runType: z.enum(plannedRunTypes).optional(),
  treadmill: z.boolean().optional(),
  inclinePercent: z.number().min(0).max(30).multipleOf(0.1).optional(),
  distanceMiles: z.number().positive().max(competitionLimits.miles).refine(miles => Math.round(miles * 100) / 100 === miles,
    "Use at most two decimal places.").optional(),
  notes: z.string().max(2000).optional(),
})
export type PlanSession = z.infer<typeof sessionFields>

export function plannedTargets({ distanceMiles, durationMinutes }: Pick<PlanSession, "distanceMiles" | "durationMinutes">) {
  return [distanceMiles != null && distanceMiles + " mi", durationMinutes != null && durationMinutes + " min"]
    .filter(Boolean).join(" · ")
}

export function plannedDetails(session: SportsDetails & Pick<PlanSession, "sport" | "activityDetail" | "runType" | "treadmill" | "inclinePercent" | "distanceMiles" | "durationMinutes">, includeTargets = true) {
  const { sport, runType, treadmill, inclinePercent } = session
  return [activityLabel(sport, session), sport === "run" && runType,
    sport === "run" && treadmill && (inclinePercent == null ? "Treadmill" : "Treadmill " + inclinePercent + "%"),
    includeTargets && plannedTargets(session)].filter(Boolean).join(" · ")
}

export function plannedRunType(plan?: { competition?: boolean; runType?: string }) {
  return plan?.competition ? "Race" : plan?.runType ?? "Easy"
}

export function allowsDistance(sport: PlanSession["sport"], detail?: ActivityDetail) {
  return allowedMetrics(sport).includes("miles") && !usesMeters(sport, detail)
}

export const sessionSchema = sessionFields
  .refine(s => s.durationMinutes == null || s.durationMinutes <= sessionLimits(s.competition).minutes, {
    message: "Training sessions can last up to 1,440 minutes.", path: ["durationMinutes"],
  })
  .refine(s => s.distanceMiles == null || s.distanceMiles <= sessionLimits(s.competition).miles, {
    message: "Training sessions can cover up to 999.99 miles.", path: ["distanceMiles"],
  })
  .refine(s => s.sport !== "run" || s.inclinePercent == null || s.treadmill, {
    message: "Incline requires a treadmill run.", path: ["inclinePercent"],
  })
  .refine(s => s.distanceMiles == null || allowsDistance(s.sport), {
    message: "This activity does not track distance.", path: ["distanceMiles"],
  })
  .transform((session): PlanSession => {
    if (session.sport !== "strength") delete session.templateId
    if (session.sport !== "run") {
      // Zod has already cloned the input. Keep stale run settings out of stored plans.
      delete session.runType
      delete session.treadmill
      delete session.inclinePercent
    }
    if (session.sport !== "sports") {
      delete session.sportType
      delete session.sportSession
    }
    if (session.sportType !== "other") delete session.sportName
    if (!detailOptions(session.sport).some(d => d.value === session.activityDetail)) delete session.activityDetail
    if (session.activityDetail === "ski-erg") delete session.distanceMiles
    return session
  })
export const programmingSchema = z.object({
  interval: z.enum(["day", "weeks", "month"]),
  weeks: z.number().int().min(1).max(4),
  sessions: z.array(sessionSchema),
  restDays: z.array(dateSchema).refine(days => new Set(days).size === days.length, "Duplicate rest day.").optional(),
}).refine(p => new Set(p.sessions.map(s => s.id.toLowerCase())).size === p.sessions.length, "Duplicate session ID.")

// The server records the calendar day of the last schedule save. Leave it
// out of the input schema so clients cannot set it on a plan.
export type Programming = z.infer<typeof programmingSchema> & { savedOn?: string }
export type Cadence = Pick<Programming, "interval" | "weeks">

export function programmingWindow(start: string, target: string, today: string, cadence: Cadence) {
  const from = start > today ? start : today
  const through = cadence.interval === "month" ? lastDayOfWindow(from)
    : addDays(from, cadence.interval === "day" ? 0 : cadence.weeks * 7 - 1)
  const to = through > target ? target : through
  return { from, to, contains: (date: string) => date >= from && date <= to }
}

export function outlineError(phases: { phaseName: string; weekStart: number; weekEnd: number }[], weeks: number) {
  let next = 1
  for (const phase of phases) {
    if (!phase.phaseName.trim()) return "Name each phase."
    if (phase.weekStart !== next || phase.weekEnd < next || phase.weekEnd > weeks ||
        !Number.isInteger(phase.weekEnd)) return "Give each phase at least one week, without gaps or overlap."
    next = phase.weekEnd + 1
  }
  return next === weeks + 1 ? null : "Include all " + weeks + " weeks in your outline."
}

export function compareSessions(a: PlanSession, b: PlanSession) {
  return a.date.localeCompare(b.date) || (a.time ?? "24:00").localeCompare(b.time ?? "24:00")
}

// Outcomes come from the relational link, never from user-supplied schedule JSON.
export type WorkoutKind = "run" | "lift" | "activity"
export type PlanTarget = { planId: number; sessionId: string }
export type WorkoutSummary = {
  results?: import("./track.ts").TrackResult[]
  kind: WorkoutKind; workoutId: number; date: string
  durationSeconds: number | null; distanceMiles?: number | null; tonnage?: number
  activityType?: string; activityDetail?: ActivityDetail | null; distanceUnit?: SwimUnit
}
export type SessionOutcome =
  | { status: "planned"; workout: null; skipReason: null }
  | { status: "skipped"; workout: null; skipReason: string | null }
  | { status: "completed"; workout: WorkoutSummary; skipReason: null }
export type ScheduledWorkout = PlanSession & SessionOutcome

export function sportMatches(sport: PlanSession["sport"], kind: WorkoutKind, activityType?: string) {
  if (sport === "strength") return kind === "lift"
  if (sport === "run") return kind === "run"
  return kind === "activity" && sport === activityType
}

const volumeMetricSchema = z.enum(["miles", "minutes", "sessions"])
export type VolumeMetric = z.infer<typeof volumeMetricSchema>

// The first supported unit is also the default for a newly selected sport.
const metricsBySport = {
  track: ["sessions", "minutes"],
  run: ["miles", "minutes", "sessions"],
  strength: ["sessions", "minutes"],
  cycling: ["minutes", "miles", "sessions"],
  swimming: ["minutes", "miles", "sessions"],
  rowing: ["minutes", "sessions"],
  skiing: ["minutes", "miles", "sessions"],
  hiking: ["miles", "minutes", "sessions"],
  elliptical: ["minutes", "miles", "sessions"],
  stairmaster: ["minutes", "miles", "sessions"],
  conditioning: ["sessions", "minutes"],
  sports: ["sessions", "minutes"],
  mobility: ["sessions", "minutes"],
  sauna: ["sessions", "minutes"],
} as const satisfies Record<PlanSession["sport"], readonly VolumeMetric[]>

export function allowedMetrics(sport: PlanSession["sport"]): readonly VolumeMetric[] {
  return metricsBySport[sport]
}

export function defaultMetric(sport: PlanSession["sport"]): VolumeMetric {
  return metricsBySport[sport][0]
}

export const volumeTargetSchema = z.object({
  sport: sessionFields.shape.sport,
  metric: volumeMetricSchema,
  value: z.number().min(0).max(99999.9),
}).refine(target => allowedMetrics(target.sport).includes(target.metric), {
  message: "Choose a supported unit for this sport.", path: ["metric"],
})
export type VolumeTarget = z.infer<typeof volumeTargetSchema>

export const volumeTargetsSchema = z.array(volumeTargetSchema).refine(
  targets => new Set(targets.map(target => target.sport)).size === targets.length,
  "Use only one weekly target per sport in each phase.",
)

export function quickFill(phaseNames: readonly string[], start: number, peak: number): number[] {
  const taper = phaseNames.map(name => name.trim().toLowerCase() === "taper")
  const steps = taper.filter(isTaper => !isTaper).length - 1
  let index = 0
  return taper.map(isTaper => {
    if (isTaper) return Math.round(peak * 6) / 10
    const step = index++
    if (step === 0) return start
    if (step === steps) return peak
    return Math.round((start + (peak - start) * step / steps) * 10) / 10
  })
}

type LegacyVolume = { weeklyMileageTarget?: number | null; weeklyStrengthSessions?: number | null }

export function targetsFromLegacy({ weeklyMileageTarget, weeklyStrengthSessions }: LegacyVolume): VolumeTarget[] {
  const targets: VolumeTarget[] = []
  if (weeklyMileageTarget != null) targets.push({ sport: "run", metric: "miles", value: weeklyMileageTarget })
  if (weeklyStrengthSessions != null) targets.push({ sport: "strength", metric: "sessions", value: weeklyStrengthSessions })
  return targets
}

// Only the compatibility columns lose precision. Keep the original JSON values
// for the editor and trends, including fractional weekly session averages.
export function legacyFromTargets(targets: readonly VolumeTarget[]) {
  const miles = targets.find(t => t.sport === "run" && t.metric === "miles")?.value
  const lifts = targets.find(t => t.sport === "strength" && t.metric === "sessions")?.value
  return {
    weeklyMileageTarget: miles == null ? null : Math.round(miles * 10) / 10,
    weeklyStrengthSessions: lifts == null ? null : Math.round(lifts),
  }
}
export * from "./track.ts"
export * from "./performance.ts"
