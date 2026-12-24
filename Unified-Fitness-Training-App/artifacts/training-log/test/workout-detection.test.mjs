import { test } from "node:test"
import assert from "node:assert/strict"
import {
  detectWorkout,
  detectionSchema,
  highestSustainedHeartRate,
  normalizeRecording,
  transientDetection,
} from "@workspace/devices"

// Seeded data, including gradual HR response to changing intensity.
// Each stage is [seconds, speed in m/s, heart-rate target, optional watts].
function recording(stages, step = 1, adjust = () => ({})) {
  let seed = 351,
    t = 0,
    distance = 0,
    hr = stages[0][2]
  const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
  const readings = {
    time: [],
    heartRate: [],
    speed: [],
    distance: [],
    power: [],
    elevation: [],
    cadence: [],
    breaks: [],
  }
  for (const [length, speed, target, power] of stages) {
    for (let i = 0; i < length; i++, t++) {
      hr += (target - hr) * (1 - Math.exp(-1 / 30))
      const row = {
        time: t,
        speed: speed && speed + 0.05 * Math.sin(t / 27) + 0.04 * noise(),
        distance,
        heartRate: Math.round(hr + 1.8 * noise()),
        cadence: 160,
        power: power ?? null,
        elevation: 20,
        ...adjust(t, hr),
      }
      distance += row.speed
      if (t % step === 0) for (const [key, value] of Object.entries(row)) readings[key].push(value)
    }
  }
  return { version: 1, stats: { durationSeconds: t, distanceMeters: distance }, laps: [], splitType: "laps", readings }
}
const run = (r, max = 200, history = []) => detectionSchema.parse(detectWorkout(r, "run", false, max, history))
const easy = [600, 2.8, 140],
  cool = [400, 2.6, 137]
const intervals = (lengths, work = [4.4, 199], rest = [2.6, 139], pause = 120) => [
  easy,
  ...lengths.flatMap((d) => [
    [d, ...work],
    [pause, ...rest],
  ]),
  cool,
]

for (const step of [1, 5]) {
  for (const [n, d] of [
    [6, 180],
    [10, 90],
    [16, 42],
    [3, 600],
    [4, 366],
  ]) {
    test(step + "s sampling, " + n + " repeats of " + d + "s", () => {
      const r = recording(intervals(Array(n).fill(d), [4.4, 199], d === 366 ? [1.3, 137] : [2.6, 139]), step)
      const result = run(r)
      assert.equal(result.pattern, "Intervals")
      assert.equal(result.suggestedType, "Interval")
      assert.equal(result.repeats.length, n)
      result.repeats.forEach((b, i) => {
        const expected = 600 + i * (d + 120)
        assert.ok(Math.abs(b.start - expected) <= 15)
        assert.ok(Math.abs(b.start + b.duration - expected - d) <= 15)
      })
    })
  }
  test(step + "s sampling, HR-only hill repeats, walks and fartlek", () => {
    const hills = run(recording(intervals(Array(8).fill(120), [2.8, 192], [2.8, 131]), step))
    assert.equal(hills.method, "heartRate")
    assert.equal(hills.repeats.length, 8)
    assert.equal(hills.pattern, "Intervals")
    // A running warmup and cooldown at work pace constitute two more
    // stretches. For a precise count, bracket the nine runs with walking.
    const continuous = run(recording(intervals(Array(9).fill(240), [2.9, 149], [1.2, 120], 60), step))
    assert.equal(continuous.pattern, "Repeats")
    assert.equal(continuous.suggestedType, null)
    const walks = run(
      recording(
        [
          [300, 1.2, 120],
          ...Array(9)
            .fill([
              [240, 2.9, 149],
              [60, 1.2, 120],
            ])
            .flat(),
        ],
        step,
      ),
    )
    assert.equal(walks.pattern, "Repeats")
    assert.equal(walks.repeats.length, 9)
    assert.equal(walks.suggestedType, null)
    const varied = run(recording(intervals([40, 280, 85, 320, 50, 430, 130, 90]), step))
    assert.equal(varied.pattern, "Varied pace")
    assert.equal(varied.drift, undefined)
    assert.equal(varied.suggestedType, null)
  })
  test(step + "s sampling, easy, stops, strides, rolling terrain, long and no max", () => {
    const flat = recording([[3600, 3, 139]], step)
    assert.equal(run(flat).pattern, "Easy")
    assert.ok(Math.abs(run(flat).drift.percent) <= 0.3)
    assert.equal(run(flat, null).pattern, "Not clear")
    assert.ok(run(flat, null).drift)
    assert.ok(run(flat, null).reasons.includes("noMax"))
    assert.equal(run(flat, 200, [3, 3, 3, 3, 3]).pattern, "Easy")
    assert.equal(run(flat, 200, [3, 3, 3, 3, 3, 8]).pattern, "Long Run")
    assert.equal(run(recording([[3600, 3, 139]], step, (t) => ({ elevation: 5 * Math.sin(t / 40) }))).pattern, "Easy")
    assert.equal(
      run(
        recording(
          [
            ...Array(4)
              .fill([easy, [45, 0, 123]])
              .flat(),
            cool,
          ],
          step,
        ),
      ).pattern,
      "Easy",
    )
    assert.notEqual(run(recording([easy, ...intervals(Array(5).fill(20))], step)).pattern, "Intervals")
  })
  test(step + "s sampling, tempo, multiple blocks and unclear efforts", () => {
    const tempo = [1500, 3.7, 180]
    assert.equal(run(recording([easy, tempo, cool], step)).pattern, "Tempo")
    const double = run(recording([easy, [900, 3.7, 180], [200, 2.5, 130], [900, 3.7, 180], cool], step))
    assert.equal(double.pattern, "Tempo")
    assert.equal(double.blocks.length, 2)
    assert.equal(run(recording([[2500, 3.2, 165]], step)).pattern, "Not clear")
    assert.equal(run(recording([[1200, 4.167, 196]], step)).pattern, "Not clear")
    const progression = run(
      recording([[3000, 3, 146]], step, (t) => ({ heartRate: 140 + t / 55, speed: 2.5 + t / 1600 })),
    )
    assert.equal(progression.pattern, "Not clear")
    assert.equal(progression.drift, undefined)
  })
  test(step + "s sampling, reliability and max do not move repeats", () => {
    const r = recording(intervals(Array(6).fill(180)), step)
    for (const max of [null, 192, 200, 208]) assert.equal(run(r, max).repeats.length, 6)
    assert.equal(run(r, null).suggestedType, null)
    assert.equal(run(r).drift, undefined)
    r.readings.cadence = r.readings.heartRate.slice()
    assert.equal(run(r).suggestedType, null)
    assert.equal(run(r).reliable, false)
    assert.equal(run(r).drift, undefined)
    assert.equal(run(r).repeats.length, 6)
    assert.equal(highestSustainedHeartRate(r, "run"), null)
    r.readings.heartRate.fill(null)
    assert.ok(run(r).reasons.includes("missing"))
  })
}

test("drift formula, hills, gaps, power for cycling and indoor rowing", () => {
  const r = recording([[3000, 3, 135]], 1, (t) => ({ heartRate: t < 1800 ? 135 : 150, speed: 3 }))
  assert.equal(run(r).drift.percent, 10)
  assert.equal(run(recording([[1799, 3, 140]])).drift, undefined)
  assert.equal(detectWorkout(r, "cycling", false, 200).drift, undefined)
  r.readings.power.fill(200)
  assert.equal(detectWorkout(r, "cycling", false, 200).drift.percent, 10)
  assert.equal(detectWorkout(r, "rowing", false, 200).drift.percent, 10)
  r.readings.elevation = r.readings.time.map((t) => t * 0.08)
  assert.ok(run(r).reasons.includes("hills"))
  assert.equal(run(r).drift, undefined)
  assert.equal(detectWorkout(r, "run", true, 200).drift.percent, 10)
  const spike = recording([[1200, 3, 140]], 1, (t) => ({ heartRate: t >= 5 && t < 15 ? 200 : 140 }))
  assert.equal(highestSustainedHeartRate(spike, "run"), 200)
  spike.readings.breaks = [9]
  assert.equal(highestSustainedHeartRate(spike, "run"), 140)
})

test("watch efforts have priority while automatic and unlabeled laps fall through", () => {
  const r = recording(intervals(Array(6).fill(180)))
  r.laps = [
    { start: 600, duration: 120, intensity: "active" },
    { start: 720, duration: 60, intensity: "recovery" },
    { start: 780, duration: 120, intensity: "interval" },
  ]
  assert.equal(run(r).method, "laps")
  assert.deepEqual(
    run(r).repeats.map((v) => v.start),
    [600, 780],
  )
  r.laps.forEach((l) => delete l.intensity)
  assert.equal(run(r).method, "speed")
  r.splitType = "splits"
  assert.equal(run(r).method, "speed")
})

test("full-resolution analysis is usable before storage without exposing the transient readings", () => {
  const r = recording(intervals(Array(6).fill(180)))
  const samples = r.readings.time.map((time, i) => ({
    time,
    speed: r.readings.speed[i],
    heartRate: r.readings.heartRate[i],
  }))
  const data = normalizeRecording({ sport: "run", stats: r.stats, samples, laps: [] })
  assert.ok(data.readings.time.length <= 2000)
  assert.equal(transientDetection(data)(200).pattern, "Intervals")
  assert.equal(transientDetection(JSON.parse(JSON.stringify(data))), undefined)
})

test("four hours at 1 Hz finish in under one second", () => {
  const r = recording([[14400, 3, 142]])
  const start = performance.now()
  assert.equal(run(r).pattern, "Easy")
  assert.ok(performance.now() - start < 1000)
})

test("standing still isn't work, and sparse pace data cannot prove tempo", () => {
  const stops = recording([[600, 2, 140]], 1, (t) => {
    const phase = t % 200
    return {
      speed: phase < 50 ? 2 : phase < 80 ? 4 : phase < 175 ? 0 : 2,
      heartRate: phase < 60 ? 140 : phase < 85 ? 185 : 135,
    }
  })
  assert.notEqual(run(stops).pattern, "Intervals")
  for (const absent of [null, 0]) {
    const sparse = recording([[1500, 3, 180]], 1, (t) => ({ speed: t < 60 ? 3 : absent }))
    assert.notEqual(run(sparse).pattern, "Tempo")
  }
})

test("structured laps retain their watch boundaries through a gap", () => {
  const r = recording([[1200, 3, 140]])
  for (const series of Object.values(r.readings)) series.splice(180, 31)
  r.laps = [
    { start: 150.2, duration: 100.2, distance: 350, intensity: "active" },
    { start: 250.4, duration: 90, intensity: "rest" },
    { start: 340.4, duration: 100.2, distance: 350, intensity: "interval" },
  ]
  const [a, b] = run(r).repeats
  assert.equal(a.start, 150.2)
  assert.equal(a.duration, 100.2)
  assert.equal(a.distance, 350)
  assert.ok(Math.abs(a.recovery - 90) < 0.001)
  assert.equal(b.start, 340.4)
})

test("drift can use a single 20 minute tempo after its own first five minutes", () => {
  const r = recording([[1200, 3.6, 180]])
  assert.ok(run(r).drift)
  assert.equal(run(recording([[1199, 3.6, 180]])).drift, undefined)
})
