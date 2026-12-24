import { Decoder, Profile, Stream, Utils, type FitMessages, type SessionMesg, type LapMesg } from "@garmin/fitsdk"
import { deviceSport } from "./sessions.ts"
import { lapIntensities, normalizeRecording, type Sample, type Pause, type WorkoutRecording } from "./recording.ts"

export const fitDate = (time: number | Date | "min") =>
  time instanceof Date ? time : time === "min" ? new Date(NaN) : Utils.convertDateTimeToDate(time)

export function fitLocalOffset(messages: FitMessages) {
  const activity = messages.activityMesgs?.[0]
  return activity?.localTimestamp != null && activity.timestamp != null
    ? +fitDate(activity.localTimestamp) - +fitDate(activity.timestamp) : NaN
}

export function decodeFit(bytes: Uint8Array): FitMessages {
  const decoder = () => new Decoder(Stream.fromBuffer(bytes))
  const reader = decoder()
  if (!reader.isFIT() || !reader.checkIntegrity()) throw new Error("Invalid or damaged FIT file.")
  let mixed = false
  const read = (source: Decoder, mergeHeartRates: boolean) => {
    const { messages, errors } = source.read({
      mergeHeartRates,
      mesgDefinitionListener(definition) {
        if (definition.globalMessageNumber !== Profile.MesgNum.RECORD) return
        const fields = Profile.messages[Profile.MesgNum.RECORD].fields
        const names = definition.fieldDefinitions.map(f => fields[f.fieldDefinitionNumber]?.name)
        if ((names.includes("speed") && names.includes("enhancedSpeed")) ||
          (names.includes("altitude") && names.includes("enhancedAltitude"))) mixed = true
      },
    })
    if (errors.length) throw new Error("Couldn’t decode the FIT activity.")
    return messages
  }
  let messages: FitMessages
  try {
    messages = read(reader, true)
  } catch {
    // A strap can contain incomplete timestamp anchors. Retry with the
    // original watch HR stream instead of losing the entire workout.
    messages = read(decoder(), false)
  }
  // The SDK expands legacy speed and altitude into the enhanced fields,
  // overwriting higher precision values when both are encoded together.
  if (mixed) {
    const raw = decoder().read({ mergeHeartRates: false, expandComponents: false })
    if (!raw.errors.length) raw.messages.recordMesgs?.forEach((record, i) => {
      const point = messages.recordMesgs?.[i]
      if (!point) return
      if (record.enhancedSpeed != null) point.enhancedSpeed = record.enhancedSpeed
      if (record.enhancedAltitude != null) point.enhancedAltitude = record.enhancedAltitude
    })
  }
  return messages
}

type FitTime = SessionMesg["startTime"]
const millis = (time: FitTime) => time == null ? NaN : +fitDate(time)
const startOf = (session: SessionMesg) => millis(session.startTime)

function timerPauses(messages: FitMessages, seconds: (time: FitTime) => number, end: number) {
  const pauses: Pause[] = []
  let stop: number | undefined
  for (const event of messages.eventMesgs ?? []) {
    if (event.event !== "timer") continue
    const time = seconds(event.timestamp)
    if (!(time >= 0 && time <= end)) continue
    if (event.eventType === "start") {
      if (stop != null && time > stop) pauses.push({ start: stop, end: time })
      stop = undefined
    } else if (String(event.eventType).startsWith("stop")) stop ??= time
  }
  if (stop != null && stop < end) pauses.push({ start: stop, end })
  return pauses
}

// Pool records are often sparse or report zero speed. Use active length
// boundaries and measured length speed, retaining in-water strap readings.
function poolSamples(samples: Sample[], messages: FitMessages, seconds: (time: FitTime) => number,
  end: number, poolLength?: number) {
  const pool: Sample[] = []
  let cursor = 0, distance = 0, previousEnd = 0
  for (const length of messages.lengthMesgs ?? []) {
    if (length.lengthType === "idle" || length.lengthType === 0) continue
    const duration = length.totalTimerTime || length.totalElapsedTime
    if (!duration || duration <= 0) continue
    const start = length.startTime == null ? seconds(length.timestamp) - duration : seconds(length.startTime)
    if (!(start >= previousEnd && start < end && start < 31 * 86400)) continue
    const stop = Math.min(start + duration, end, 31 * 86400)
    const speed = length.avgSpeed || (poolLength && poolLength / duration)
    if (!speed) continue
    const at = (time: number, point?: Sample): Sample => ({
      ...point, time, speed, distance: distance + (poolLength ?? duration * speed) * ((time - start) / duration),
      cadence: point?.cadence ?? length.avgSwimmingCadence,
      breakBefore: time === start && previousEnd < start,
    })
    while (cursor < samples.length && samples[cursor].time < start) cursor++
    const first = samples[cursor]
    if (pool.at(-1)?.time !== start && first?.time !== start) pool.push(at(start))
    // A long length still supplies continuous pace. Fill only that
    // measurement, leaving absent strap readings empty.
    const paceUntil = (time: number) => {
      let last = pool.at(-1)?.time ?? start
      while (time - last > 30) {
        last += 30
        pool.push(at(last))
      }
    }
    while (cursor < samples.length && samples[cursor].time <= stop) {
      const point = samples[cursor++]
      paceUntil(point.time)
      pool.push(at(point.time, point))
    }
    paceUntil(stop)
    if (pool.at(-1)?.time !== stop) pool.push(at(stop))
    previousEnd = stop
    distance += poolLength ?? duration * speed
  }
  return pool.length ? pool : samples
}

export function fitRecording(messages: FitMessages, startTimeMs?: number, sportOverride?: string | null): WorkoutRecording | null {
  const sessions = messages.sessionMesgs ?? []
  const delta = (session: SessionMesg) => Math.abs(startOf(session) - (startTimeMs ?? NaN))
  const session = sessions.length === 1 ? sessions[0] :
    sessions.filter(s => delta(s) <= 5000).sort((a, b) => delta(a) - delta(b))[0]
  if (!session || !Number.isFinite(startOf(session))) return null
  const start = startOf(session)
  const seconds = (time: FitTime) => (millis(time) - start) / 1000
  const next = sessions.reduce((next, s) => startOf(s) > start ? Math.min(next, seconds(s.startTime)) : next, Infinity)
  const elapsed = session.totalElapsedTime || seconds(session.timestamp)
  const end = Math.min(elapsed > 0 ? elapsed : Infinity, next)
  const match = deviceSport(String(session.sport), String(session.subSport))
  const sport = sportOverride ? deviceSport(sportOverride).sport ?? match.sport : match.sport
  const factor = sport === "run" || match.activityDetail === "walk" || sportOverride === "walk" ? 2 : 1
  const cadence = (value?: number, fraction?: number) => value == null ? undefined : (value + (fraction ?? 0)) * factor
  const average = (row: SessionMesg | LapMesg) =>
    cadence(row.avgRunningCadence ?? row.avgCadence ?? row.avgSwimmingCadence, row.avgFractionalCadence)
  const samples: Sample[] = []
  let offset = 0
  const laterLeg = sessions.some(s => startOf(s) < start)
  for (const record of messages.recordMesgs ?? []) {
    const time = seconds(record.timestamp)
    if (!(time >= 0 && time <= end && time < next) || time <= (samples.at(-1)?.time ?? -1)) continue
    if (laterLeg && time === 0) offset = record.distance ?? 0
    samples.push({
      time, distance: record.distance == null ? undefined : record.distance - offset, heartRate: record.heartRate,
      speed: record.enhancedSpeed ?? record.speed, elevation: record.enhancedAltitude ?? record.altitude,
      cadence: cadence(record.cadence, record.fractionalCadence) ?? cadence(record.cadence256), power: record.power,
    })
  }
  const laps = (messages.lapMesgs ?? []).flatMap(lap => {
    const start = seconds(lap.startTime)
    const duration = lap.totalTimerTime || lap.totalElapsedTime || (seconds(lap.timestamp) - start)
    if (!(start >= 0 && start < end && duration > 0)) return []
    const speed = lap.enhancedAvgSpeed || lap.avgSpeed
    return [{ start, intensity: lapIntensities.find(v => v === lap.intensity), duration: Math.min(end - start, duration), distance: lap.totalDistance,
      averageHeartRate: lap.avgHeartRate, maxHeartRate: lap.maxHeartRate, averageCadence: average(lap),
      averagePace: speed && 1000 / speed }]
  })
  return normalizeRecording({
    sport, treadmill: session.subSport === "treadmill", laps, pauses: timerPauses(messages, seconds, end),
    samples: sport === "swimming" && messages.lengthMesgs?.length
      ? poolSamples(samples, messages, seconds, end, session.poolLength) : samples,
    stats: {
      durationSeconds: session.totalTimerTime, elapsedSeconds: elapsed, distanceMeters: session.totalDistance,
      movingSeconds: session.totalMovingTime, averageHeartRate: session.avgHeartRate, maxHeartRate: session.maxHeartRate,
      elevationGain: session.totalAscent, elevationLoss: session.totalDescent, averageCadence: average(session),
      averagePower: session.avgPower, maxPower: session.maxPower, calories: session.totalCalories,
    },
  })
}
