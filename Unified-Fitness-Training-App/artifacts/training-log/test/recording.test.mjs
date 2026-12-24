import assert from "node:assert/strict"
import test from "node:test"
import { Encoder, Profile, Utils } from "@garmin/fitsdk"
import { DOMParser } from "@xmldom/xmldom"
import { decodeFit, fitRecording, fitLocalOffset, tcxRecording } from "@workspace/devices"

const start = Date.parse("2026-12-20T09:00:00Z")
const at = second => Utils.convertDateToDateTime(new Date(start)) + second
const { SESSION, ACTIVITY, RECORD, LAP, EVENT, LENGTH, HR } = Profile.MesgNum
const session = (sport, fields = {}, second = 0) => ({ mesgNum: SESSION, sport, startTime: at(second), ...fields })
const point = (second, fields = {}) => ({ mesgNum: RECORD, timestamp: at(second), ...fields })
const lap = (second, duration, fields = {}) => ({
  mesgNum: LAP, startTime: at(second), totalTimerTime: duration, ...fields,
})
const timer = (second, eventType) => ({ mesgNum: EVENT, timestamp: at(second), event: "timer", eventType })
function fit(...rows) {
  const encoder = new Encoder()
  for (const row of rows) encoder.writeMesg(row)
  return decodeFit(encoder.close())
}

test("FIT treadmill, enhanced measurements, fractional cadence, preferred totals and no GPS or metadata", () => {
  const messages = fit(
    point(0, { heartRate: 124, distance: 0, cadence: 74, fractionalCadence: 0.5,
      positionLat: 123456789, positionLong: 456789123, altitude: 13, enhancedAltitude: 15, speed: 2, enhancedSpeed: 3.1 }),
    point(1, { heartRate: 127, distance: 3, altitude: 14, speed: 3 }),
    point(2, { heartRate: 140, distance: 6, speed: 3, altitude: 15 }),
    session("running", { subSport: "treadmill", totalElapsedTime: 3, totalTimerTime: 2, totalMovingTime: 1,
      avgHeartRate: 129, maxHeartRate: 144, avgCadence: 80, avgFractionalCadence: 0.5, totalCalories: 10,
      totalAscent: 8, totalDescent: 4, avgPower: 190, maxPower: 303, totalDistance: 7 }),
    { mesgNum: ACTIVITY, timestamp: at(3), localTimestamp: at(3 - 21600) },
  )
  assert.equal(fitLocalOffset(messages), -6 * 3600000)
  const result = fitRecording(messages, start + 10000)
  assert.equal(result.version, 1)
  assert.deepEqual(result.stats, {
    durationSeconds: 2, elapsedSeconds: 3, movingSeconds: 1, averageHeartRate: 129, maxHeartRate: 144,
    averageCadence: 161, calories: 10, elevationGain: 8, elevationLoss: 4, averagePower: 190, maxPower: 303,
    distanceMeters: 7,
  })
  assert.deepEqual(result.readings.speed, [3.1, 3, 3])
  assert.deepEqual(result.readings.elevation, [15, 14, 15])
  assert.deepEqual(result.readings.cadence, [149, null, null])
  assert.doesNotMatch(JSON.stringify(result), /position|timestamp|startTime|123456789|456789123/i)
})

test("pauses exclude idle points, preserve elapsed seconds, and separate gaps over 30s before calculating speed", () => {
  const result = fitRecording(fit(
    timer(0, "start"), timer(3, "stopAll"), timer(8, "start"), timer(80, "stop"),
    point(0, { distance: 0, heartRate: 0, cadence: 58 }),
    point(3, { distance: 6, heartRate: 24 }), point(4, { heartRate: 180 }),
    point(8, { distance: 6, heartRate: 251 }), point(7, { distance: 7, heartRate: 120 }),
    point(11, { distance: 12, heartRate: 255 }), point(41, { distance: 42, heartRate: 140 }),
    point(72, { distance: 47, heartRate: 25 }), point(80, { distance: 55, heartRate: 250 }),
    session("walking", { totalElapsedTime: 80 }),
  ))
  assert.deepEqual(result.readings.time, [0, 3, 8, 11, 41, 72, 80])
  assert.deepEqual(result.readings.breaks, [2, 5])
  assert.deepEqual(result.readings.speed, [null, 2, null, 2, 1, null, 1])
  assert.deepEqual(result.readings.heartRate, [null, null, null, null, 140, 25, 250])
  assert.equal(result.readings.cadence[0], 116)
  assert.equal(result.stats.durationSeconds, 75)
  assert.equal(result.stats.elapsedSeconds, 80)
  assert.equal(result.stats.maxHeartRate, 250)
  assert.equal(result.stats.movingSeconds, undefined)
})

test("separate water HR is merged and missing HR anchors fall back to watch readings", () => {
  for (const valid of [true, false]) {
    const data = fit(...[0, 1, 2].map(i => point(i, { heartRate: 90 + i })),
      ...[0, 1, 2, 3].map(i => ({ mesgNum: HR, ...(valid && { timestamp: at(i) }),
        filteredBpm: [122 + i], eventTimestamp: [5 + i] })),
      session("swimming", { totalTimerTime: 2 }))
    assert.equal(fitRecording(data).readings.heartRate[0], valid ? 122 : 90)
  }
})

test("pool lengths supply speed even without records, skipping recovery and retaining a break", () => {
  const length = (start, duration, type, fields) => ({
    mesgNum: LENGTH, startTime: at(start), totalTimerTime: duration, lengthType: type, ...fields,
  })
  const result = fitRecording(fit(
    length(0, 20, "active", { avgSpeed: 1.25 }), length(20, 10, "idle"), length(30, 25, "active"),
    session("swimming", { subSport: "lapSwimming", poolLength: 25, totalTimerTime: 45, totalElapsedTime: 55 }),
  ))
  assert.deepEqual(result.readings.time, [0, 20, 30, 55])
  assert.deepEqual(result.readings.breaks, [2])
  assert.deepEqual(result.readings.speed, [1.25, 1.25, 1, 1])
  assert.deepEqual(result.readings.distance, [0, 25, 25, 50])
  assert.equal(result.stats.averageHeartRate, undefined)
})

test("strength HR and power without distance, empty data and corrupt FIT", () => {
  const result = fitRecording(fit(point(0, { heartRate: 100, power: 10 }), point(1, { heartRate: 130, power: 40 }),
    point(3, { heartRate: 160, power: 70 }), session("training", { subSport: "strengthTraining" })))
  assert.deepEqual(result.readings.distance, [null, null, null])
  assert.deepEqual(result.readings.speed, [null, null, null])
  assert.equal(result.stats.averageHeartRate, 135)
  assert.equal(result.stats.averagePower, 45)
  assert.equal(result.stats.maxPower, 70)
  assert.deepEqual(result.laps, [])
  assert.equal(fitRecording({}), null)
  assert.throws(() => decodeFit(new Uint8Array(24)), /damaged/)
})

test("multisport matches within five seconds, slices records and laps, and rebases cumulative distance", () => {
  const messages = fit(
    point(0, { heartRate: 90, distance: 0 }), point(10, { heartRate: 120, distance: 50 }),
    point(20, { heartRate: 150, distance: 100 }), point(25, { heartRate: 151, distance: 125 }),
    point(30, { heartRate: 160, distance: 155 }), point(32, { heartRate: 170, distance: 160 }),
    lap(0, 10), lap(10, 10), lap(20, 5, { avgCadence: 70, totalDistance: 25, avgHeartRate: 144 }),
    lap(25, 5, { totalDistance: 30, maxHeartRate: 176 }),
    session("running", { totalElapsedTime: 20 }), session("cycling", { totalElapsedTime: 10 }, 20),
  )
  assert.equal(fitRecording(messages, start + 14000), null)
  assert.equal(fitRecording(messages), null)
  assert.deepEqual(fitRecording(messages, start).readings.heartRate, [90, 120])
  const result = fitRecording(messages, start + 25000)
  assert.deepEqual(result.readings.heartRate, [150, 151, 160])
  assert.deepEqual(result.readings.distance, [0, 25, 55])
  assert.equal(result.splitType, "laps")
  assert.deepEqual(result.laps.map(l => l.start), [0, 5])
  assert.equal(result.laps[0].averageCadence, 70)
  assert.equal(result.laps[0].averagePace, 200)
  assert.equal(result.laps[0].averageHeartRate, 144)
  assert.equal(result.laps[1].maxHeartRate, 176)
})

test("one lap or no laps uses distance crossings and a partial final split for each supported modality", () => {
  for (const [sport, step] of [["running", 1609.344], ["walking", 1609.344], ["hiking", 1609.344],
    ["rowing", 500], ["cycling", 8046.72]]) {
    const totalDistance = step * 1.5
    const result = fitRecording(fit(point(0, { distance: 0, cadence: 72 }), point(90, { distance: step * 0.5 }),
      point(210, { distance: totalDistance }), ...(sport === "rowing" ? [] : [lap(0, 210, { totalDistance })]),
      session(sport, { totalDistance, totalTimerTime: 210 })))
    assert.equal(result.splitType, "splits")
    assert.equal(result.laps.length, 2)
    assert.equal(result.laps[0].distance, step)
    assert.ok(Math.abs(result.laps[0].duration - 150) < 0.01)
    assert.ok(Math.abs(result.laps[1].duration - 60) < 0.01)
    assert.ok(Math.abs(result.laps[1].distance - step / 2) < 0.01)
    if (["rowing", "cycling"].includes(sport)) assert.equal(result.readings.cadence[0], 72)
  }
})

test("a day of data is averaged into 2,000 points, preserving adjacent HR extrema and pauses", () => {
  const encoder = new Encoder()
  for (let i = 0; i <= 86400; i++) encoder.writeMesg(point(i, {
    distance: 2 * i, heartRate: i === 3202 ? 225 : i === 3203 ? 47 : 100 + i % 2,
  }))
  encoder.writeMesg(timer(3600, "stop"))
  encoder.writeMesg(timer(3900, "start"))
  encoder.writeMesg(session("running", { totalElapsedTime: 86400 }))
  const { readings, stats } = fitRecording(decodeFit(encoder.close()))
  assert.equal(readings.time.length, 2000)
  assert.ok(readings.time.every((t, i) => !i || t > readings.time[i - 1]))
  assert.equal(readings.time[0], 0)
  assert.equal(readings.time.at(-1), 86400)
  assert.equal(readings.breaks.length, 1)
  const gap = readings.breaks[0]
  assert.ok(readings.time[gap - 1] <= 3600 && readings.time[gap] >= 3900)
  assert.equal(stats.maxHeartRate, 225)
  assert.equal(Math.max(...readings.heartRate), 225)
  assert.equal(Math.min(...readings.heartRate), 47)
  assert.ok(readings.heartRate.some(n => n > 100 && n < 101))
})

test("namespaced TCX direct trackpoint values, distance-derived speed, tracks and privacy", () => {
  const activity = new DOMParser().parseFromString(`<Activity xmlns="urn:tcx" Sport="Biking">
    <Lap StartTime="2026-12-20T03:00:00-06:00"><TotalTimeSeconds>5</TotalTimeSeconds><DistanceMeters>15</DistanceMeters>
    <Track><Trackpoint><Time>2026-12-20T09:00:00Z</Time><DistanceMeters>0</DistanceMeters>
      <Position><LatitudeDegrees>123.456</LatitudeDegrees></Position><Cadence>75</Cadence>
      <HeartRateBpm><Value>123</Value></HeartRateBpm></Trackpoint>
      <Trackpoint><Time>2026-12-20T09:00:03Z</Time><DistanceMeters>9</DistanceMeters>
      <HeartRateBpm><Value>0</Value></HeartRateBpm></Trackpoint></Track>
    <Track><Trackpoint><Time>2026-12-20T09:00:05Z</Time><DistanceMeters>15</DistanceMeters>
    <Extensions><TPX xmlns="urn:ext"><Watts>231</Watts></TPX></Extensions></Trackpoint></Track>
    </Lap></Activity>`, "application/xml").documentElement
  const result = tcxRecording(activity)
  assert.deepEqual(result.readings.time, [0, 3, 5])
  assert.deepEqual(result.readings.heartRate, [123, null, null])
  assert.deepEqual(result.readings.speed, [null, 3, null])
  assert.deepEqual(result.readings.cadence, [75, null, null])
  assert.deepEqual(result.readings.power, [null, null, 231])
  assert.deepEqual(result.readings.breaks, [2])
  assert.doesNotMatch(JSON.stringify(result), /position|latitude|123\.456/i)
})
