import { z } from "zod"
import {
  activityDetailSchema, dateSchema, detailOptions, sportSessions,
  sportTypeSchema, sportTypes, workoutTypes, type SportType,
} from "@workspace/planning"

export type DeviceProvider = "garmin" | "coros"
const deviceSportSchema = z.enum(workoutTypes).exclude(["sauna"])
export type DeviceSport = z.infer<typeof deviceSportSchema>
const classification = {
  activityDetail: activityDetailSchema.nullish(),
  sportType: sportTypeSchema.nullish(),
  sportName: z.string().trim().max(40).nullish(),
  sportSession: z.enum(sportSessions).nullish(),
}

export const deviceSessionSchema = z.object({
  ...classification,
  sourceId: z.string().min(1).max(512).optional(),
  startTime: z.string().datetime({ offset: true }),
  date: dateSchema,
  sport: deviceSportSchema.nullable(),
  sportLabel: z.string().max(256),
  durationSeconds: z.number().int().positive().max(2147483647),
  distanceMeters: z.number().min(0).max(99999.999 * 1609.344).optional(),
  avgHr: z.number().finite().optional(),
  maxHr: z.number().finite().optional(),
  elevationMeters: z.number().finite().optional(),
  name: z.string().max(120).optional(),
  treadmill: z.boolean().optional(),
}).refine(s => !s.activityDetail || detailOptions(s.sport ?? "").some(d => d.value === s.activityDetail),
  "Choose a type for the selected activity.")
export type DeviceSession = z.infer<typeof deviceSessionSchema>
export function validSession(session: DeviceSession) {
  return deviceSessionSchema.safeParse(session).success
}

export const deviceReviewSchema = z.object({
  id: z.number().int().positive(),
  provider: z.enum(["garmin", "coros"]),
  reason: z.enum(["choose_activity", "no_distance", "possible_duplicate"]),
  session: deviceSessionSchema,
  pair: z.object({ edited: z.boolean(), otherLabel: z.string() }).nullish(),
})
export type DeviceReview = z.infer<typeof deviceReviewSchema>
export const reviewActionSchema = z.union([
  z.object({
    action: z.literal("add"), sport: deviceSportSchema, ...classification,
    distanceMiles: z.number().positive().max(99999.99).optional(),
  }).refine(s => !s.activityDetail || detailOptions(s.sport).some(d => d.value === s.activityDetail),
    "Choose a type for the selected activity."),
  z.object({ action: z.enum(["dismiss", "keep_both", "remove_watch"]), editedAcknowledged: z.boolean().optional() }),
])
export type ReviewAction = z.infer<typeof reviewActionSchema>

export function normalizeDeviceSession(source: Omit<DeviceSession, "sport"> & { parentSport?: string }): DeviceSession {
  const { parentSport, ...row } = source
  return deviceSessionSchema.parse({ ...row, ...deviceSport(parentSport ?? row.sportLabel, parentSport && row.sportLabel) })
}

export const deviceNames = { garmin: "Garmin", coros: "COROS" }
export const metersPerMile = 1609.344

const key = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, "")
// "Other" in a TCX file can mean any activity. Only the athlete may classify
// it as an unlisted sport.
const sports = new Map<string, SportType>([
  ["americanfootball", "football"], ["boxing", "martial-arts"], ["mixedmartialarts", "martial-arts"],
  ["hockeyice", "ice-hockey"], ["hockeyfield", "field-hockey"], ["ultimatefrisbee", "ultimate"],
])
for (const { value } of sportTypes) if (value !== "other") sports.set(key(value), value)

type DeviceMatch = Pick<DeviceSession, "sport" | "sportType" | "activityDetail">

export function deviceSport(label: string, subSport = ""): DeviceMatch {
  const parent = key(label)
  const sub = key(subSport)
  // A provider's track workout is still a run. A FIT "track" modifier
  // alone must not override another parent sport such as cycling.
  if (parent === "track" || parent === "trackworkout") return { sport: "run" }
  // FIT's ice, field and match modifiers have no meaning by themselves.
  if (parent === "hockey") {
    if (sub === "ice" || sub === "field") return { sport: "sports", sportType: sub === "ice" ? "ice-hockey" : "field-hockey" }
    return { sport: "sports" }
  }
  if (parent === "racket" || parent === "teamsport") {
    const type = sports.get(sub)
    if (type && (parent === "teamsport" || type === "tennis" || type === "pickleball")) {
      return { sport: "sports", sportType: type }
    }
    return { sport: "sports" }
  }
  const sportType = sports.get(parent)
  if (sportType) return { sport: "sports", sportType }
  // Specific FIT labels take precedence. Ambiguous modifiers like "backcountry"
  // fall through to the parent, e.g. alpineSkiing or snowboarding.
  return activity(sub) ?? activity(parent) ?? { sport: null }
}

function activity(label: string): DeviceMatch | undefined {
  switch (label) {
    case "run": case "running": case "trailrun": case "trailrunning": case "trackrun":
    case "treadmill": case "treadmillrunning": case "indoorrun": case "indoorrunning": case "virtualrun":
    case "roadrunning": case "roadrun": case "outdoorrun": case "trackrunning":
      return { sport: "run" }
    case "cycling": case "biking": case "bicycling": case "bike": case "ride": case "spin":
    case "indoorcycling": case "roadcycling": case "mountainbiking": case "virtualride":
    case "indoorbike": case "indoorride": case "bikeride": case "gravelcycling": case "spinning":
      return { sport: "cycling" }
    case "swim": case "swimming": case "lapswimming": case "poolswimming": case "openwaterswimming":
    case "poolswim": case "openwaterswim":
      return { sport: "swimming" }
    case "weighttraining": case "weightlifting": case "strength": case "strengthtraining":
      return { sport: "strength" }
    case "elliptical": case "ellipticaltrainer": return { sport: "elliptical" }
    case "stairclimbing": case "stairclimber": case "stairmaster": case "stairstepper":
      return { sport: "stairmaster" }
    case "rowing": return { sport: "rowing" }
    case "indoorrowing": case "indoorrow": case "rowerg":
      return { sport: "rowing", activityDetail: "indoor-row" }
    case "waterrow": case "onwaterrow": case "outdoorrowing": case "onwaterrowing":
      return { sport: "rowing", activityDetail: "water-row" }
    case "skiing": return { sport: "skiing" }
    case "crosscountryskiing": case "crosscountryski": case "skateskiing":
      return { sport: "skiing", activityDetail: "cross-country-ski" }
    case "alpineskiing": case "downhillski": case "downhillskiing":
      return { sport: "skiing", activityDetail: "downhill-ski" }
    case "snowboarding": case "snowboard": return { sport: "skiing", activityDetail: "snowboard" }
    case "indoorskiing": case "skierg": return { sport: "skiing", activityDetail: "ski-erg" }
    case "hike": case "hiking": return { sport: "hiking", activityDetail: "hike" }
    case "ruck": case "rucking": return { sport: "hiking", activityDetail: "ruck" }
    case "walk": case "walking": case "indoorwalking": case "casualwalking": case "speedwalking":
      return { sport: "hiking", activityDetail: "walk" }
    case "yoga": case "pilates": case "mobility": return { sport: "mobility", activityDetail: label }
    case "flexibilitytraining": case "stretching": return { sport: "mobility", activityDetail: "stretching" }
    case "conditioning": return { sport: "conditioning" }
    case "hiit": case "amrap": case "emom": case "tabata": return { sport: "conditioning", activityDetail: "hiit" }
    case "crossfit": case "hyrox": case "circuit": return { sport: "conditioning", activityDetail: label }
    default: return undefined
  }
}
