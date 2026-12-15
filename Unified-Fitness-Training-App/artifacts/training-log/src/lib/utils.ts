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

export function getRunTypeColor(type: string): string {
  switch (type.toLowerCase()) {
    case 'easy': return 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
    case 'tempo': return 'bg-amber-500/10 text-amber-500 border-amber-500/20'
    case 'interval': return 'bg-red-500/10 text-red-500 border-red-500/20'
    case 'long run': return 'bg-blue-500/10 text-blue-500 border-blue-500/20'
    case 'race': return 'bg-purple-500/10 text-purple-500 border-purple-500/20'
    case 'trail': return 'bg-teal-500/10 text-teal-500 border-teal-500/20'
    default: return 'bg-gray-500/10 text-gray-500 border-gray-500/20'
  }
}
