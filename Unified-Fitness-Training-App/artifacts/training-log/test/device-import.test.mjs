import assert from "node:assert/strict"
import { test } from "node:test"
import { Encoder, Profile, Utils } from "@garmin/fitsdk"
import { DOMParser } from "@xmldom/xmldom"
import { deviceSport, readDeviceFile } from "../src/lib/device-import.ts"
import { canImport, logEntry, possibleMatch, reviewSessions } from "../src/lib/device-review.ts"

globalThis.DOMParser = DOMParser
const file = (content, name) => new File([content], name)
const run = {
  date: "2026-12-14", startTime: "2026-12-15T00:25:00Z", sport: "run", sportLabel: "running",
  durationSeconds: 1800, distanceMeters: 4828.032,
}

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
  assert.equal(deviceSport("strength_training").sport, "strength")
  assert.equal(deviceSport("lap_swimming").sport, "swimming")
  assert.equal(deviceSport("stairClimbing").sport, "stairmaster")
  assert.equal(deviceSport("cycling").sport, "cycling")
  assert.equal(deviceSport("walking").sport, null)
  assert.equal(deviceSport("sauna").sport, null)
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
  for (const label of ["ice", "field", "match", "Other", "rowing", "hiking", "yoga", "CrossFit"]) {
    assert.equal(deviceSport(label).sport, null, label)
  }
  assert.deepEqual(deviceSport("running", "street"), { sport: "run" })
  assert.deepEqual(deviceSport("training", "strengthTraining"), { sport: "strength" })
  assert.deepEqual(deviceSport("cycling", "road"), { sport: "cycling" })
  assert.deepEqual(deviceSport("swimming", "openWater"), { sport: "swimming" })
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
