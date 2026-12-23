import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatPace(paceMinsPerMile: number | null | undefined): string {
  if (!paceMinsPerMile) return "-- /mi"
  const totalSeconds = Math.round(paceMinsPerMile * 60)
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${mins}:${secs.toString().padStart(2, '0')} /mi`
}

export function formatDuration(durationSeconds: number | null | undefined): string {
  if (!durationSeconds) return "--"
  const h = Math.floor(durationSeconds / 3600)
  const m = Math.floor((durationSeconds % 3600) / 60)
  const s = durationSeconds % 60

  if (h > 0) {
    return `${h}h ${m.toString().padStart(2, '0')}m`
  }
  return `${m}m ${s.toString().padStart(2, '0')}s`
}

export function formatTonnage(tonnage: number | null | undefined): string {
  if (!tonnage) return "0 lbs"
  return `${tonnage.toLocaleString()} lbs`
}

export function formatDistance(miles: number | null | undefined): string {
  if (miles == null) return "0.00"
  return miles.toFixed(2)
}
