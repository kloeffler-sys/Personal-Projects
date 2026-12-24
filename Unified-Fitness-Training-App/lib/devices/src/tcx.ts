import { deviceSport } from "./sessions.ts"
import { normalizeRecording, type RecordingLap, type Sample, type WorkoutRecording } from "./recording.ts"

// Structural type so the shared package can be consumed without browser DOM
// libraries. Only direct children count as totals, regardless of namespace.
type XmlNode = {
  readonly localName: string
  readonly textContent: string | null
  readonly children: ArrayLike<XmlNode>
  getAttribute(name: string): string | null
}

const children = (node: XmlNode, name: string) => Array.from(node.children).filter(child => child.localName === name)
const text = (node: XmlNode, name: string) => children(node, name)[0]?.textContent?.trim()
function numeric(node: XmlNode, name: string) {
  const value = text(node, name)
  return value && Number.isFinite(Number(value)) ? Number(value) : undefined
}

export function tcxRecording(activity: XmlNode): WorkoutRecording | null {
  const sections = children(activity, "Lap")
  const start = Date.parse(sections[0]?.getAttribute("StartTime") || text(activity, "Id") || "")
  if (!Number.isFinite(start)) return null
  const seconds = (stamp: string) => (Date.parse(stamp) - start) / 1000
  const samples: Sample[] = [], laps: RecordingLap[] = []
  let durationSeconds = 0, distanceMeters = 0, weighted = 0, hrDuration = 0, maxHeartRate = 0
  for (const lap of sections) {
    const duration = numeric(lap, "TotalTimeSeconds")
    const distance = numeric(lap, "DistanceMeters")
    const average = numeric(lap, "AverageHeartRateBpm")
    const maximum = numeric(lap, "MaximumHeartRateBpm")
    if (duration && duration > 0) {
      const time = seconds(lap.getAttribute("StartTime") || "")
      laps.push({ start: Number.isFinite(time) ? time : durationSeconds, duration, distance,
        averageHeartRate: average, maxHeartRate: maximum, averageCadence: numeric(lap, "Cadence") })
      durationSeconds += duration
      distanceMeters += distance ?? 0
      if (average && average >= 25 && average <= 250) {
        weighted += average * duration
        hrDuration += duration
      }
      if (maximum && maximum <= 250) maxHeartRate = Math.max(maxHeartRate, maximum)
    }
    for (const [index, track] of children(lap, "Track").entries()) {
      let breakBefore = index > 0
      for (const point of children(track, "Trackpoint")) {
        const time = seconds(text(point, "Time") || "")
        if (!Number.isFinite(time)) continue
        const extensions = children(point, "Extensions")[0]
        const extra = extensions && children(extensions, "TPX")[0]
        samples.push({
          time, breakBefore, distance: numeric(point, "DistanceMeters"), heartRate: numeric(point, "HeartRateBpm"),
          cadence: numeric(point, "Cadence") ?? (extra && numeric(extra, "RunCadence")),
          elevation: numeric(point, "AltitudeMeters"), speed: extra && numeric(extra, "Speed"),
          power: extra && numeric(extra, "Watts"),
        })
        breakBefore = false
      }
    }
  }
  return normalizeRecording({
    sport: deviceSport(activity.getAttribute("Sport") ?? "").sport, samples, laps,
    stats: { durationSeconds, distanceMeters: distanceMeters || undefined, maxHeartRate,
      averageHeartRate: hrDuration ? weighted / hrDuration : undefined },
  })
}
