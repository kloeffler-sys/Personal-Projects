import assert from "node:assert/strict"
import { test } from "node:test"
import { Encoder, Profile, Utils } from "@garmin/fitsdk"
import { DOMParser } from "@xmldom/xmldom"
import { readDeviceFile } from "../src/lib/device-import.ts"
import { deviceSport, canImport, logEntry, matchesWorkout, possibleMatch, reviewSessions, startMarker, storedMiles } from "@workspace/devices"

globalThis.DOMParser = DOMParser
const file = (content, name) => new File([content], name)
const run = {
  date: "2026-12-14", startTime: "2026-12-15T00:25:00Z", sport: "run", sportLabel: "running",
  durationSeconds: 1800, distanceMeters: 4828.032,
}

test("watch track runs stay runs unless the athlete selects Track & Jumps in review", async () => {
  for (const label of ["Track", "Track Workout", "Track Run", "track_running", "trackRunning"]) {
    assert.deepEqual(deviceSport(label), { sport: "run" })
  }
  assert.deepEqual(deviceSport("running", "track"), { sport: "run" })
  assert.deepEqual(deviceSport("cycling", "track"), { sport: "cycling" })
  for (const provider of ["garmin", "coros"]) {
    const [row] = await reviewSessions(provider, [{ ...run, sportLabel: "Track Run" }], [])
    assert.equal(logEntry(provider, row).kind, "run")
    const changed = { ...row, sport: "track" }
    assert.ok(canImport(changed))
    assert.equal(storedMiles(changed), null)
    const { kind, body } = logEntry(provider, changed)
    assert.deepEqual([kind, body.activityType, body.durationSeconds, body.distanceMiles], ["activity", "track", 1800, null])
    assert.equal(body.results, undefined)
  }
})

test("sync duplicate candidates respect inclusive time, distance and known start tolerances", () => {
  const watch = { ...run, clientSessionId: null, distanceMiles: 10, notes: startMarker("garmin", run) }
  const matches = fields => matchesWorkout(watch, { ...watch, ...fields })
  assert.ok(matches({ durationSeconds: 1620, distanceMiles: 9.5 }))
  assert.ok(matches({ distanceMiles: null, notes: null }))
  assert.ok(!matches({ durationSeconds: 1619 }))
  assert.ok(!matches({ distanceMiles: 9.49 }))
  assert.ok(!matches({ durationSeconds: null }))
  assert.ok(!matches({ sport: "cycling" }))
  assert.ok(!matches({ date: "2026-12-15" }))
  assert.ok(matches({ notes: startMarker("coros", { startTime: "2026-12-15T00:35:00Z" }) }))
  assert.ok(!matches({ notes: startMarker("coros", { startTime: "2026-12-15T00:35:01Z" }) }))
  const short = { ...watch, durationSeconds: 600 }
  assert.ok(matchesWorkout(short, { ...watch, durationSeconds: 480 }))
  assert.ok(!matchesWorkout(short, { ...watch, durationSeconds: 479 }))
})

test("FIT decodes each multisport leg, timer time, metric units and the local start date", async () => {
  const encoder = new Encoder()
  const start = Utils.convertDateToDateTime(new Date(run.startTime))
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.SESSION, startTime: start, sport: "running", subSport: "treadmill",
    totalTimerTime: 1800, totalElapsedTime: 1900, totalDistance: 4828.03,
    avgHeartRate: 146, maxHeartRate: 176, totalAscent: 100,
  })
  encoder.writeMesg({
    mesgNum: Profile.MesgNum.SESSION, startTime: start + 1900, sport: "cycling",
    totalTimerTime: 63, totalDistance: 1609.344,
  })
  encoder.writeMesg({ mesgNum: Profile.MesgNum.ACTIVITY, timestamp: start + 1963, localTimestamp: start + 1963 - 6 * 3600 })
  const data = encoder.close()
  const sessions = await readDeviceFile(file(data, "workout.FIT"))
  assert.equal(sessions.length, 2)
  assert.equal(sessions[0].date, "2026-12-14")
  assert.equal(sessions[0].startTime, "2026-12-15T00:25:00.000Z")
  assert.equal(sessions[0].durationSeconds, 1800)
  const rows = await reviewSessions("garmin", sessions, [])
  const { body } = logEntry("garmin", rows[0])
  assert.deepEqual([body.distanceMiles, body.avgHr, body.maxHr, body.elevationGainFeet, body.treadmill],
    [3, 146, 176, 328, true])
  const bike = logEntry("garmin", rows[1])
  assert.equal(bike.body.activityType, "cycling")
  assert.deepEqual([bike.body.durationSeconds, bike.body.durationMinutes, bike.body.distanceMiles], [63, 1, 1])
  data[data.length - 1] ^= 1
  await assert.rejects(readDeviceFile(file(data, "corrupt.fit")), /damaged/)
})

test("TCX reads namespaced laps, weights average HR by time and preserves offset dates", async () => {
  const lap = (seconds, meters, hr) => `<Lap StartTime="2026-12-14T23:25:00-06:00">
    <TotalTimeSeconds>${seconds}</TotalTimeSeconds><DistanceMeters>${meters}</DistanceMeters>
    <AverageHeartRateBpm><Value>${hr}</Value></AverageHeartRateBpm>
    <MaximumHeartRateBpm><Value>${hr + 5}</Value></MaximumHeartRateBpm>
  </Lap>`
  const tcx = `<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
    <Activities><Activity Sport="Biking">${lap(600, 5000, 142)}${lap(1200, 10000, 160)}</Activity>
    <Activity Sport="Other">${lap(300, 0, 110)}</Activity></Activities></TrainingCenterDatabase>`
  const [bike, other] = await readDeviceFile(file(tcx, "ride.tcx"))
  assert.equal(bike.sport, "cycling")
  assert.equal(bike.date, "2026-12-14")
  assert.equal(bike.startTime, "2026-12-15T05:25:00.000Z")
  assert.deepEqual([bike.durationSeconds, bike.distanceMeters, bike.avgHr, bike.maxHr], [1800, 15000, 154, 165])
  assert.equal(other.sport, null)
})

test("GPX estimates distance only within segments and never persists the GPS points", async () => {
  const gpx = `<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Lunch</name><type>Running</type>
    <trkseg>
      <trkpt lat="0" lon="0"><time>2026-10-01T09:00:00Z</time></trkpt>
      <trkpt lat="0" lon="0.01"><time>2026-10-01T09:05:00Z</time></trkpt>
    </trkseg><trkseg>
      <trkpt lat="0" lon="1"><time>2026-10-01T09:10:00Z</time></trkpt>
      <trkpt lat="0" lon="1.01"><time>2026-10-01T09:15:00Z</time></trkpt>
    </trkseg></trk></gpx>`
  const [record] = await readDeviceFile(file(gpx, "run.gpx"))
  assert.equal(record.durationSeconds, 900)
  assert.equal(Math.round(record.distanceMeters), 2224)
  const [row] = await reviewSessions("coros", [record], [])
  assert.doesNotMatch(JSON.stringify(logEntry("coros", row)), /trkpt|lat=|lon=/)
  await assert.rejects(readDeviceFile(file(gpx.replace(/<time>.*?<\/time>/, ""), "untimed.gpx")), /timestamps/)
  await assert.rejects(readDeviceFile(file(gpx.replace('lat="0"', 'lat="91"'), "corrupt.gpx")), /coordinates/)
})

test("rejects unsafe XML, oversized files, routes and unsupported file formats", async () => {
  await assert.rejects(readDeviceFile(file('<!DOCTYPE gpx [<!ENTITY example "x">]><gpx/>', "x.gpx")), /XML/)
  await assert.rejects(readDeviceFile({ size: 17 * 1024 * 1024, name: "huge.tcx" }), /16 MB/)
  await assert.rejects(readDeviceFile(file("<gpx><rte/></gpx>", "route.gpx")), /No recorded/)
  await assert.rejects(readDeviceFile(file("archive", "workout.zip")), /Unzip/)
})

test("existing file and provider import IDs remain stable across the move to shared code", async () => {
  for (const [provider, sourceId, expected] of [
    ["garmin", undefined, "45018999-148e-5915-a491-d919f7dc688c"],
    ["coros", undefined, "45018999-148e-5915-a491-d919f7dc688c"],
    ["garmin", "123", "4e4cfb68-f2a6-5b08-b581-86a5592d75d2"],
    ["coros", "123", "d2c62b20-f24e-5339-bb18-e15efa24ca14"],
    ["coros", "workout/0042", "ef1c49a5-65b5-5d88-92f1-054db12320f3"],
  ]) {
    const [row] = await reviewSessions(provider, [{ ...run, sourceId }], [])
    assert.equal(row.clientSessionId, expected)
  }
})

test("phone HTTP creates the same file and provider import IDs as local Web Crypto", async t => {
  const records = [run, ...Array.from({ length: 100 }, (_, i) => ({
    ...run, sourceId: "ride-" + "x".repeat(i),
  }))]
  const secure = await reviewSessions("garmin", records, [])
  t.mock.getter(globalThis, "crypto", () => ({}))
  const phone = await reviewSessions("garmin", records, [])
  assert.deepEqual(phone.map(row => row.clientSessionId), secure.map(row => row.clientSessionId))
})

test("repeat exports, edited provider pulls, and pulls after a file import are skipped", async () => {
  const [first, second] = await reviewSessions("coros", [run, { ...run, distanceMeters: 5000 }], [])
  assert.equal(first.selected, true)
  assert.equal(second.selected, false)
  assert.match(second.duplicate, /batch/)
  const logged = { ...logEntry("coros", first).body, sport: "run" }
  const [pull] = await reviewSessions("coros", [{ ...run, sourceId: "123" }], [logged])
  assert.equal(pull.selected, false)
  assert.match(pull.duplicate, /your log/)
  const [saved] = await reviewSessions("garmin", [{ ...run, sourceId: "123" }], [])
  const [edited] = await reviewSessions("garmin", [
    { ...run, sourceId: "123", startTime: "2026-12-15T00:25:05Z", durationSeconds: 1900 },
  ], [{ ...logEntry("garmin", saved).body, sport: "run", notes: null }])
  assert.equal(edited.clientSessionId, saved.clientSessionId)
  assert.notEqual(pull.clientSessionId, saved.clientSessionId)
  assert.match(edited.duplicate, /your log/)
  assert.throws(() => logEntry("garmin", edited), /valid activity/)
})

test("exact historical matches such as Strava are unchecked while separate workouts can be included", async () => {
  const history = [{ sport: "run", date: run.date, durationSeconds: 1800, distanceMiles: 3, clientSessionId: null }]
  const [row] = await reviewSessions("garmin", [run], history)
  assert.equal(possibleMatch(row, history), true)
  assert.equal(row.selected, false)
  assert.equal(canImport(row), true)
  assert.equal(possibleMatch({ ...row, durationSeconds: 1850 }, history), false)
})

test("unknown activities require classification and strength imports add no made-up sets", async () => {
  for (const label of ["sauna", "training", "cardioTraining", "backcountry", "paddling", "jumpRope"]) {
    assert.deepEqual(deviceSport(label), { sport: null })
  }
  assert.deepEqual(deviceSport("training", "cardioTraining"), { sport: null })
  assert.deepEqual(deviceSport("training", "backcountry"), { sport: null })
  const [row] = await reviewSessions("garmin", [{ ...run, sport: null, distanceMeters: 0 }], [])
  assert.equal(row.selected, false)
  assert.equal(canImport({ ...row, sport: "run" }), false)
  assert.deepEqual(logEntry("garmin", { ...row, sport: "strength" }).body.exercises, [])
})

test("provider sports labels map to one activity without assuming competition or a game", () => {
  for (const [label, type] of [
    ["soccer", "soccer"], ["American football", "football"], ["american_football", "football"],
    ["rugby", "rugby"], ["basketball", "basketball"], ["baseball", "baseball"], ["softball", "softball"],
    ["volleyball", "volleyball"], ["lacrosse", "lacrosse"], ["tennis", "tennis"], ["pickleball", "pickleball"],
    ["golf", "golf"], ["ultimate", "ultimate"], ["boxing", "martial-arts"], ["mixedMartialArts", "martial-arts"],
    ["ice_hockey", "ice-hockey"], ["field_hockey", "field-hockey"],
  ]) assert.deepEqual(deviceSport(label), { sport: "sports", sportType: type }, label)
  for (const label of ["ice", "field", "match", "Other"]) {
    assert.equal(deviceSport(label).sport, null, label)
  }
  assert.deepEqual(deviceSport("running", "street"), { sport: "run" })
  assert.deepEqual(deviceSport("training", "strengthTraining"), { sport: "strength" })
  assert.deepEqual(deviceSport("cycling", "road"), { sport: "cycling" })
  assert.deepEqual(deviceSport("swimming", "openWater"), { sport: "swimming" })
})

test("existing run, bike, swim, strength, elliptical and stair labels keep their original activity", () => {
  for (const [sport, labels] of Object.entries({
    run: ["run", "running", "trailRun", "trailRunning", "trackRun", "treadmill", "treadmill_running",
      "indoorRun", "indoorRunning", "virtualRun", "roadRunning", "roadRun", "outdoorRun", "trackRunning"],
    cycling: ["cycling", "biking", "bicycling", "bike", "ride", "spin", "indoorCycling", "roadCycling",
      "mountainBiking", "virtualRide", "indoorBike", "indoorRide", "bikeRide", "gravelCycling", "spinning"],
    swimming: ["swim", "swimming", "lap_swimming", "poolSwimming", "openWaterSwimming", "poolSwim", "openWaterSwim"],
    strength: ["weight training", "weightlifting", "strength", "strength_training"],
    elliptical: ["elliptical", "ellipticalTrainer"],
    stairmaster: ["stairClimbing", "stairClimber", "stairMaster", "stairStepper"],
  })) {
    for (const label of labels) assert.deepEqual(deviceSport(label), { sport }, label)
  }
})

test("FIT parent and sub-sport pairs select the corresponding cross-training type", async () => {
  const cases = [
    ["rowing", "generic", "rowing"],
    ["rowing", "indoorRowing", "rowing", "indoor-row"],
    ["crossCountrySkiing", "generic", "skiing", "cross-country-ski"],
    ["crossCountrySkiing", "skateSkiing", "skiing", "cross-country-ski"],
    ["alpineSkiing", "backcountry", "skiing", "downhill-ski"],
    ["snowboarding", "backcountry", "skiing", "snowboard"],
    ["training", "indoorSkiing", "skiing", "ski-erg"],
    ["hiking", "generic", "hiking", "hike"],
    ["hiking", "rucking", "hiking", "ruck"],
    ...["generic", "indoorWalking", "casualWalking", "speedWalking"].map(sub => ["walking", sub, "hiking", "walk"]),
    ["training", "yoga", "mobility", "yoga"],
    ["training", "pilates", "mobility", "pilates"],
    ["training", "flexibilityTraining", "mobility", "stretching"],
    ["mobility", "generic", "mobility", "mobility"],
    ...["generic", "amrap", "emom", "tabata"].map(sub => ["hiit", sub, "conditioning", "hiit"]),
  ]
  const encoder = new Encoder()
  const start = Utils.convertDateToDateTime(new Date(run.startTime))
  for (const [i, [sport, subSport]] of cases.entries()) {
    encoder.writeMesg({ mesgNum: Profile.MesgNum.SESSION, sport, subSport, startTime: start + i * 600,
      totalTimerTime: 480, totalDistance: 2000 })
  }
  const sessions = await readDeviceFile(file(encoder.close(), "cross-training.fit"))
  const rows = await reviewSessions("garmin", sessions, [])
  assert.equal(rows.length, cases.length)
  for (const [i, row] of rows.entries()) {
    const [sport, subSport, expected, detail] = cases[i]
    assert.deepEqual([row.sport, row.activityDetail], [expected, detail], sport + "/" + subSport)
    assert.equal(row.selected, true)
    assert.equal(canImport(row), true)
    const { body } = logEntry("garmin", row)
    assert.equal(body.activityType, expected)
    assert.equal(body.activityDetail, detail)
    assert.equal(body.carriedWeightLbs, undefined)
    if (expected === "conditioning" || expected === "mobility") assert.equal(body.distanceMiles, null)
    else if (expected === "rowing" || detail === "ski-erg") assert.equal(body.distanceMiles, 1.24274)
    else assert.equal(body.distanceMiles, 1.24)
  }
})

test("plain names from TCX and COROS map without a parent or a required type", async () => {
  for (const [label, sport, activityDetail] of [
    ["Indoor Rowing", "rowing", "indoor-row"], ["On-water row", "rowing", "water-row"],
    ["Cross-country skiing", "skiing", "cross-country-ski"], ["Alpine Skiing", "skiing", "downhill-ski"],
    ["Snowboarding", "skiing", "snowboard"], ["SkiErg", "skiing", "ski-erg"],
    ["Hiking", "hiking", "hike"], ["Rucking", "hiking", "ruck"], ["Walking", "hiking", "walk"],
    ["Yoga", "mobility", "yoga"], ["Pilates", "mobility", "pilates"], ["Stretching", "mobility", "stretching"],
    ["Mobility", "mobility", "mobility"], ["CrossFit", "conditioning", "crossfit"], ["Hyrox", "conditioning", "hyrox"],
    ["Circuit", "conditioning", "circuit"], ["HIIT", "conditioning", "hiit"],
  ]) assert.deepEqual(deviceSport(label), { sport, activityDetail }, label)
  const tcx = '<TrainingCenterDatabase><Activities><Activity Sport="Indoor Rowing"><Lap StartTime="' + run.startTime +
    '"><TotalTimeSeconds>480</TotalTimeSeconds><DistanceMeters>2000</DistanceMeters></Lap></Activity></Activities></TrainingCenterDatabase>'
  const [row] = await reviewSessions("coros", await readDeviceFile(file(tcx, "row.tcx")), [])
  assert.equal(row.activityDetail, "indoor-row")
  assert.equal(storedMiles(row), 1.24274)
  assert.equal(storedMiles({ ...row, sport: "skiing", activityDetail: "ski-erg" }), 1.24274)
  assert.equal(storedMiles({ ...row, sport: "skiing", activityDetail: null }), 1.24)
  assert.equal(canImport({ ...row, activityDetail: null }), true)
  assert.equal(logEntry("coros", { ...row, activityDetail: null }).body.activityDetail, undefined)
})

test("FIT hockey, racket and team sports keep the parent and block unclassified imports", async () => {
  const encoder = new Encoder()
  const start = Utils.convertDateToDateTime(new Date(run.startTime))
  const cases = [
    ["hockey", "ice", "ice-hockey"], ["hockey", "field", "field-hockey"], ["racket", "pickleball", "pickleball"],
    ["teamSport", "ultimate", "ultimate"], ["soccer", "match", "soccer"],
    ["hockey", "generic"], ["racket", "padel"], ["teamSport", "match"],
  ]
  for (const [i, [sport, subSport]] of cases.entries()) {
    encoder.writeMesg({ mesgNum: Profile.MesgNum.SESSION, sport, subSport, startTime: start + i * 600, totalTimerTime: 600 })
  }
  const sessions = await readDeviceFile(file(encoder.close(), "sports.fit"))
  const rows = await reviewSessions("coros", sessions, [])
  assert.equal(rows.length, cases.length)
  for (const [i, row] of rows.entries()) {
    const expected = cases[i][2]
    assert.equal(row.sport, "sports")
    assert.equal(row.sportType, expected)
    assert.equal(row.selected, !!expected)
    assert.equal(canImport(row), !!expected)
    if (expected) {
      const { body } = logEntry("coros", row)
      assert.equal(body.activityType, "sports")
      assert.equal(body.sportType, expected)
      assert.equal(body.sportSession, null)
      assert.ok(!body.competition)
    } else {
      assert.throws(() => logEntry("coros", row), /valid activity/)
      const chosen = { ...row, sportType: "other", sportName: "  Spikeball  ", sportSession: "game" }
      assert.equal(canImport(chosen), true)
      const { body } = logEntry("coros", chosen)
      assert.equal(body.sportName, "Spikeball")
      assert.equal(body.sportSession, "game")
      assert.ok(!body.competition)
    }
  }
  const [repeated] = await reviewSessions("coros", [rows[0]], [logEntry("coros", rows[0]).body])
  assert.equal(canImport({ ...repeated, sportType: "rugby" }), false)
})
