import { sportTypes, type ActivityDetail, type SportType, type SportSession } from "@workspace/planning"
import type { Sport } from "../workout/model.ts"

export type ScannedSession = {
  date: string
  time?: string
  sport: Sport
  activityDetail?: ActivityDetail
  sportType?: SportType
  sportSession?: SportSession
  title: string
  durationMinutes?: number
  notes?: string
}

export type PlanScanSuggestion = {
  name?: string
  startDate?: string
  targetDate?: string
  focusAreas?: string[]
  notes?: string
  sessions?: ScannedSession[]
}

export const maxPlanText = 50_000
const sports = {
  run: /\b(?:runs?|running|jog(?:ging)?|marathon)\b/i,
  cycling: /\b(?:bike|biking|bicycle|cycling|cycle|ride|spin)\b/i,
  swimming: /\b(?:swim(?:ming)?|freestyle|backstroke)\b/i,
  strength: /\b(?:strength|weights?|lifts?|lifting|squats?|bench press|deadlifts?|upper body|lower body|resistance training|barbell rows?|walking lunges?|farmer['’]?s walks?)\b/i,
  elliptical: /\belliptical\b/i,
  stairmaster: /\bstair(?:master| climber| climbing|s)\b/i,
  sauna: /\bsauna\b/i,
}

// Check these after the existing workout names so "Easy run then yoga" stays a run.
const crossTraining: [Sport, RegExp, ActivityDetail?][] = [
  ["rowing", /\bindoor row(?:ing)?\b|\brow(?:er|[- ]?erg)\b/i, "indoor-row"],
  ["rowing", /\bon[- ]water row(?:ing)?\b/i, "water-row"],
  ["rowing", /\browing\b/i],
  ["skiing", /\bski[- ]?erg\b/i, "ski-erg"],
  ["skiing", /\bcross[- ]country ski(?:ing)?\b/i, "cross-country-ski"],
  ["skiing", /\bdownhill ski(?:ing)?\b/i, "downhill-ski"],
  ["skiing", /\bsnowboard(?:ing)?\b/i, "snowboard"],
  ["skiing", /\bskiing\b/i],
  ["hiking", /\bhik(?:e|ing)\b/i, "hike"],
  ["hiking", /\bruck(?:ing)?\b/i, "ruck"],
  ["hiking", /\bwalk(?:ing)?\b/i, "walk"],
  ["mobility", /\byoga\b/i, "yoga"],
  ["mobility", /\bmobility\b/i, "mobility"],
  ["mobility", /\bpilates\b/i, "pilates"],
  ["mobility", /\bstretching\b/i, "stretching"],
  ["conditioning", /\bcrossfit\b/i, "crossfit"],
  ["conditioning", /\bhyrox\b/i, "hyrox"],
  ["conditioning", /\bhiit\b/i, "hiit"],
  ["conditioning", /\bcircuit\b/i, "circuit"],
]

// Don't interpret "other" on its own as a sport, or override a run, ride or swim.
const teamSports = sportTypes.filter(s => s.value !== "other").map(({ value }) => ({
  value, pattern: new RegExp("\\b" + value.replaceAll("-", "[-\\s]+") + "\\b", "i"),
}))

const datePattern = /\b(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})\/(\d{1,2})\/(\d{4})|(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2}),?\s+(\d{4}))\b/i
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ")
const weekdays = "sun mon tue wed thu fri sat".split(" ")
const weekdayPattern = /^(sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)\b\.?/i
const startPattern = /^start(?:s|ing)?(?: date)?\b/i
const endPattern = /^(?:end|target|race|finish)(?: date| day)?\b/i
const namePattern = /^(?:plan(?: name)?|name|title)\s*[:=-]\s*/i
const dayPattern = /^day\s*(\d{1,3})\b/i
const weekPattern = /^week\s*(\d{1,2})\b/i
const clean = (line: string) => line.replace(/^[\s*,|:•#–—-]+|[\s*,|:•–—-]+$/g, "")

function readDate(line: string) {
  const match = line.match(datePattern)
  if (!match) return
  const month = Number(match[2] || match[4]) || months.indexOf(match[7]?.slice(0, 3).toLowerCase()) + 1
  const day = Number(match[3] || match[5] || match[8])
  const year = Number(match[1] || match[6] || match[9])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
    return date.toISOString().slice(0, 10)
  }
  return undefined
}

function addDays(date: string, offset: number) {
  return new Date(Date.parse(date) + offset * 86_400_000).toISOString().slice(0, 10)
}

function startTime(line: string) {
  // A standalone pace or finish time later in a workout isn't a start time.
  const match = line.match(/(?:^|\s(?:at|@)\s+)([01]?\d|2[0-3]):([0-5]\d)(?:\s*([ap])\.?m\.?)?(?=$|[\s,|–—-])/i)
  if (!match || /^(?:pace|per|\/)/i.test(line.slice((match.index ?? 0) + match[0].length).trim())) return
  let hour = Number(match[1])
  if (match[3]) {
    if (hour > 12 || hour === 0) return
    hour = hour % 12 + (match[3].toLowerCase() === "p" ? 12 : 0)
  }
  return { time: String(hour).padStart(2, "0") + ":" + match[2], title: clean(line.replace(match[0], "")) }
}

function duration(line: string) {
  // Interval reps, pace, decimals and ranges aren't reliable total durations.
  if (/\d\s*(?:[x×./–—-])\s*\d|\b(?:pace|per)\b|\/(?:mi|km)/i.test(line)) return
  // A standalone "m" usually means metres on an endurance plan.
  const matches = [...line.matchAll(/\b(\d{1,2})\s*(?:hours?|hrs?|h)(?:\s*(\d{1,2})\s*(?:minutes?|mins?|m))?\b|\b(\d{1,4})\s*(?:minutes?|mins?)\b/gi)]
  if (matches.length !== 1) return
  const [, hours, minutes, minutesOnly] = matches[0]
  if (Number(minutes) >= 60) return
  const value = Number(hours || 0) * 60 + Number(minutes || minutesOnly || 0)
  return value > 0 && value <= 1440 ? value : undefined
}

function focusAreas(text: string, sessions: ScannedSession[]) {
  const has = (sport: Sport) => sessions.some((s) => s.sport === sport)
  const areas: string[] = []
  if (/\b(?:endurance|aerobic|marathon|cardio)\b/i.test(text) || has("run") || has("cycling") || has("swimming") || has("elliptical") || has("stairmaster")) areas.push("Endurance")
  if (/\b(?:strength|lifting)\b/i.test(text) || has("strength")) areas.push("Strength")
  if (/\b(?:speed|sprints?|sprinting)\b/i.test(text)) areas.push("Speed")
  if (/\b(?:power|explosive)\b/i.test(text)) areas.push("Power")
  if (/\b(?:hypertrophy|muscle growth)\b/i.test(text)) areas.push("Hypertrophy")
  return areas
}

/** One session per line. Only resolve weekly and Day N rows with an explicit anchor. */
export function parsePlanText(text: string, anchor?: string) {
  const lines = text.slice(0, maxPlanText).split(/\r\n?|\n/).map(clean).filter(Boolean)
  const start = lines.find((line) => startPattern.test(line) && readDate(line))
  const end = lines.find((line) => endPattern.test(line) && readDate(line))
  const dayOne = readDate(anchor ?? "") ?? (start && readDate(start))
  const heading = lines.find((line) => namePattern.test(line)) ?? lines[0] ?? ""
  const name = namePattern.test(heading) ? heading.replace(namePattern, "").slice(0, 100)
    : !datePattern.test(heading) && !/^(?:date|week|day|focus|notes?|goal|start|target)\b/i.test(heading)
      && !weekdayPattern.test(heading) && heading.length <= 100 && !duration(heading) ? heading : undefined

  const sessions: ScannedSession[] = []
  const keys = new Set<string>()
  let skipped = 0
  let relative = false
  let week = 1
  for (const line of lines) {
    if (line === start || line === end || namePattern.test(line)) continue
    const weekMarker = line.match(weekPattern)
    if (weekMarker) week = Number(weekMarker[1])
    const row = clean(line.replace(weekPattern, ""))
    if (!row || /^(?:rest|off)(?: day)?$/i.test(row)) continue
    const day = row.match(dayPattern)
    const weekday = row.match(weekdayPattern)
    const dated = row.match(datePattern)
    if (!dated && !day && !weekday) continue
    const content = clean(row.replace(datePattern, "").replace(dayPattern, "").replace(weekdayPattern, ""))
    const timed = startTime(content)
    const title = timed?.title ?? content
    if (!title || /^(?:rest|off|recovery day)\b/i.test(title)) continue
    let date = readDate(row)
    if (!dated && (day || weekday)) {
      relative = true
      if (dayOne && week > 0) {
        const offset = day ? Number(day[1]) - 1
          : (weekdays.indexOf(weekday![1].slice(0, 3).toLowerCase()) - new Date(dayOne).getUTCDay() + 7) % 7
        if (offset >= 0) date = addDays(dayOne, (week - 1) * 7 + offset)
      }
    }
    const found: Sport[] = (Object.keys(sports) as (keyof typeof sports)[]).filter(sport => sports[sport].test(title))
    if (!found.length && /\b(?:5k|10k)\b/i.test(title)) found.push("run")
    const matches = found.length ? [] : teamSports.filter(({ pattern }) => pattern.test(title))
    const sportType = matches.length === 1 ? matches[0]?.value : undefined
    const cross = found.length ? [] : crossTraining.filter(([, pattern]) => pattern.test(title))
    const activityDetail = cross[0]?.[2]
    if (matches.length > 1 || (matches.length && cross.length)) {
      skipped++
      continue
    }
    if (sportType) found.push("sports")
    else found.push(...new Set(cross.map(([sport]) => sport)))
    if (!found.length && /\b(?:sprints?|sprinting|(?:vertical|broad|long|triple|high|box)[- ]+jumps?|plyometrics|plyos)\b/i.test(title)) {
      found.push("track")
    }
    const key = date + "|" + (timed?.time ?? "") + "|" + title.toLowerCase()
    if (!date || found.length !== 1 || datePattern.test(title) || keys.has(key) || title.length > 120) {
      skipped++
      continue
    }
    keys.add(key)
    const sportSession = /\bpractice\b/i.test(title) ? "practice" : /\bgame\b/i.test(title) ? "game" : undefined
    sessions.push({ date, time: timed?.time, sport: found[0], title, durationMinutes: duration(title),
      ...(activityDetail && { activityDetail }), ...(sportType && { sportType, sportSession }) })
  }
  sessions.sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")))
  const startDate = dayOne || sessions[0]?.date
  const last = sessions.at(-1)?.date
  const targetDate = (end && readDate(end)) || (last && startDate && last > startDate ? last : undefined)
  return { name, startDate, targetDate, focusAreas: focusAreas(text, sessions), sessions, skipped, relative, dayOne }
}

type PlanPreferences = { trainingDaysPerWeek: number, focusAreas: string[] }

export function planFeedback(sessions: ScannedSession[], focus: string[], profile?: PlanPreferences) {
  const messages: string[] = []
  const dates = [...new Set(sessions.map((s) => s.date))].sort()
  if (dates.length) {
    let first = 0
    let peak = 0
    for (const [index, date] of dates.entries()) {
      while (date >= addDays(dates[first], 7)) first++
      peak = Math.max(peak, index - first + 1)
    }
    const days = peak === 1 ? "1 training day" : peak + " training days"
    if (profile && peak > profile.trainingDaysPerWeek) {
      messages.push("Your busiest seven days include " + days + ". You prefer " + profile.trainingDaysPerWeek + " per week. Review which sessions can move before you save.")
    } else {
      messages.push("Your busiest seven days include " + days + (profile ? ", within your weekly preference." : ".") + " Pick a time for the first session to help you get started.")
    }
    const missing = sessions.filter((s) => !s.durationMinutes).length
    if (missing) messages.push("Check the duration for " + missing + (missing === 1 ? " session." : " sessions.") + " Use a total like “45 min” if you know it.")
  }
  if (profile?.focusAreas.length && focus.length && !profile.focusAreas.some((f) => focus.includes(f))) {
    messages.push("Your profile focuses on " + profile.focusAreas.join(" and ") + ". Check whether this plan covers those goals.")
  }
  return messages
}
